import { randomBytes, timingSafeEqual } from "node:crypto";
import type { DateTime } from "luxon";
import { buildCaption } from "./caption.js";
import { collectCarousel, type LogoLoader } from "./collect.js";
import type { PostMode } from "./config.js";
import { needsRefresh, type InstagramClient } from "./instagram.js";
import { POST_KIND_LABEL, type ImageStorage, type Notifier, type PostKind, type Run, type Store } from "./ports.js";
import { formatWeekend } from "./slides.js";
import type { SponsorRepo } from "./sponsor-repo.js";
import { activeSponsors, rotationPick, toSponsor } from "./sponsors.js";
import type { SwissUnihockeyClient } from "./swissunihockey.js";
import type { AnySlide } from "./templates/index.js";
import { lastWeekend, scheduledPost, upcomingWeekend, type Weekend } from "./weekend.js";
import { collectWeekendGames, previewSlides, resultsCaption, resultsSlides } from "./weekend-posts.js";

export interface JobConfig {
  /** Öffentliche Basis-URL der Function, für den Freigabe-Link, z. B. „https://….neon.tech“ */
  baseUrl: string;
  /** Anfangsphase: true → Vorschau + Freigabe-Link statt direkt posten (CLAUDE.md, Regeln) */
  requireApproval: boolean;
  /** "simple": Sa Vorschau + So Resultate; "detailed": So ausführliches Karussell (config.ts POST_MODE) */
  mode: PostMode;
}

export interface JobDeps {
  swiss: SwissUnihockeyClient;
  store: Store;
  /** Sponsoren und ihre Listen (gepflegt in /admin) */
  sponsors: SponsorRepo;
  storage: ImageStorage;
  notifier: Notifier;
  render: (slide: AnySlide) => Promise<Uint8Array>;
  loadLogo: LogoLoader;
  /** Instagram-Client für ein Access-Token */
  instagram: (accessToken: string) => Pick<InstagramClient, "publishImages" | "publishStory">;
  refreshToken: (accessToken: string, now: Date) => Promise<{ accessToken: string; expiresAt: string }>;
  /**
   * Fest konfiguriertes Token (System-User-Token, Ablauf „nie“, aus den Secrets). Wenn gesetzt, wird weder der
   * Store gelesen noch erneuert. Sonst: Long-lived Instagram-Token aus Postgres mit automatischer Erneuerung.
   */
  staticInstagramToken?: string;
  now: () => DateTime;
  /** Abrufzeitpunkt für relative Daten der API (Default: now) */
  fetchedAt?: () => DateTime;
  newId?: () => string;
  config: JobConfig;
}

/** Zähler für die Sponsoren-Rotation auf der Resultat-Slide */
export const SPONSOR_COUNTER = "sponsor";

export type ScheduledResult =
  | { status: "not-publish-hour" }
  | { status: "already-handled"; run: Run }
  | { status: "no-games"; warnings: string[] }
  | { status: "pending"; run: Run }
  | { status: "published"; run: Run }
  | { status: "failed"; error: string };

export type PublishResult =
  | { status: "published"; run: Run }
  | { status: "already-published"; run: Run }
  | { status: "in-progress" }
  | { status: "invalid"; reason: string }
  | { status: "failed"; error: string };

const defaultId = () => randomBytes(8).toString("hex");
const newToken = () => randomBytes(24).toString("base64url");
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Fehler- und Erfolgsmeldungen dürfen das Ergebnis nie ändern (z. B. Post ist live, Mail scheitert):
 * Versandfehler nur loggen.
 */
async function notifySafely(send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (e) {
    console.error(`Benachrichtigung fehlgeschlagen: ${errorText(e)}`);
  }
}

export function approveUrl(config: JobConfig, run: Run): string {
  const url = new URL(`/runs/${run.id}`, config.baseUrl);
  url.searchParams.set("token", run.approvalToken);
  return url.toString();
}

interface Plan {
  slides: AnySlide[];
  gameIds: number[];
  warnings: string[];
  dropped: string[];
  caption: string;
  sponsorIndex?: number;
}

/** Welche Beitragsart ist jetzt fällig? Explizite Art (Admin/Test) geht vor, `force` ohne Art = Sonntagsbeitrag. */
export function dueKind(now: DateTime, mode: PostMode, opts: { force?: boolean; kind?: PostKind } = {}): PostKind | null {
  if (opts.kind) return opts.kind;
  const scheduled = opts.force ? "results" : scheduledPost(now);
  if (!scheduled) return null;
  if (mode === "detailed") return scheduled === "results" ? "detailed" : null;
  return scheduled;
}

export function weekendFor(kind: PostKind, now: DateTime): Weekend {
  return kind === "preview" ? upcomingWeekend(now) : lastWeekend(now);
}

async function buildPlan(deps: JobDeps, kind: PostKind, now: DateTime, weekend: Weekend): Promise<Plan> {
  const fetchedAt = deps.fetchedAt ?? deps.now;
  const isPosted = (ids: number[]) => deps.store.postedGameIds(ids);
  if (kind === "detailed") {
    const c = await collectCarousel(deps.swiss, now, deps.loadLogo, { fetchedAt, isPosted });
    return { ...c, caption: buildCaption(c.slides, formatWeekend(weekend.saturday, weekend.sunday)) };
  }
  if (kind === "preview") {
    const c = await collectWeekendGames(deps.swiss, weekend, { onlyFinal: false, fetchedAt });
    const slides = previewSlides(c.games, weekend, (await activeSponsors(deps.sponsors, "main")).map(toSponsor));
    // Story: keine Caption möglich
    return { slides, gameIds: c.games.map((g) => g.detail.id), warnings: c.warnings, dropped: [], caption: "" };
  }
  const c = await collectWeekendGames(deps.swiss, weekend, { onlyFinal: true, fetchedAt, isPosted });
  const sponsorIndex = await deps.store.getCounter(SPONSOR_COUNTER);
  const sponsor = rotationPick(await activeSponsors(deps.sponsors, "team"), sponsorIndex);
  const warnings = sponsor ? c.warnings : [...c.warnings, "Kein aktiver Teamsponsor: Resultat-Slide ohne Sponsorband (in /admin pflegen)"];
  const slides = resultsSlides(c.games, weekend, sponsor && toSponsor(sponsor));
  return { slides, gameIds: c.games.map((g) => g.detail.id), warnings, dropped: [], caption: resultsCaption(slides), sponsorIndex };
}

/**
 * Geplanter Job (Neon-Trigger Sa 06/07 und So 18/19 UTC, siehe CLAUDE.md Zeitsteuerung):
 * fällige Beitragsart bestimmen → Daten laden → rendern → ablegen → Vorschau-Mail bzw. direkt posten.
 * Pro Wochenende und Beitragsart höchstens ein aktiver Run; Resultate posten jedes Spiel nur einmal.
 */
export async function runScheduled(deps: JobDeps, opts: { force?: boolean; kind?: PostKind } = {}): Promise<ScheduledResult> {
  const now = deps.now();
  const kind = dueKind(now, deps.config.mode, opts);
  if (!kind) return { status: "not-publish-hour" };

  const weekend = weekendFor(kind, now);
  const label = `${POST_KIND_LABEL[kind]} ${weekend.saturday}`;
  const existing = await deps.store.activeRunForWeekend(weekend.saturday, kind);
  if (existing) return { status: "already-handled", run: existing };

  let plan: Plan;
  try {
    plan = await buildPlan(deps, kind, now, weekend);
  } catch (e) {
    // z. B. Swiss Unihockey hat Endpunkte gesperrt oder das Format geändert: nichts posten, Mensch informieren
    await notifySafely(() => deps.notifier.error(`${label}: Daten konnten nicht geladen werden`, e));
    return { status: "failed", error: errorText(e) };
  }

  if (plan.slides.length === 0) {
    if (plan.warnings.length) {
      await notifySafely(() => deps.notifier.error(`${label}: keine Spiele, aber Auffälligkeiten`, plan.warnings));
    }
    return { status: "no-games", warnings: plan.warnings };
  }

  const id = (deps.newId ?? defaultId)();
  let imageUrls: string[];
  try {
    imageUrls = [];
    let i = 0;
    for (const slide of plan.slides) {
      i++;
      const bytes = await deps.render(slide);
      const key = `${weekend.saturday}/${id}/${String(i).padStart(2, "0")}-${slide.kind}.jpg`;
      imageUrls.push(await deps.storage.put(key, bytes, "image/jpeg"));
    }
  } catch (e) {
    await notifySafely(() => deps.notifier.error(`${label}: Rendern/Ablegen fehlgeschlagen`, e));
    return { status: "failed", error: errorText(e) };
  }

  const run: Run = {
    id,
    kind,
    weekend: weekend.saturday,
    gameIds: plan.gameIds,
    imageUrls,
    caption: plan.caption,
    warnings: plan.warnings,
    dropped: plan.dropped,
    status: "pending",
    approvalToken: newToken(),
    createdAt: now.toUTC().toISO()!,
    ...(plan.sponsorIndex !== undefined ? { sponsorIndex: plan.sponsorIndex } : {}),
  };
  await deps.store.saveRun(run);

  if (deps.config.requireApproval) {
    try {
      await deps.notifier.preview(run, approveUrl(deps.config, run));
    } catch (e) {
      // Ohne Vorschau kann niemand freigeben: Run als fehlgeschlagen markieren, damit ein neuer Lauf möglich ist
      await deps.store.transitionRun(run.id, "pending", { status: "failed", error: `Vorschau nicht versendet: ${errorText(e)}` });
      return { status: "failed", error: `Vorschau nicht versendet: ${errorText(e)}` };
    }
    return { status: "pending", run };
  }
  const result = await publishRun(deps, run.id, run.approvalToken);
  if (result.status === "published") return { status: "published", run: result.run };
  return { status: "failed", error: result.status === "failed" ? result.error : result.status };
}

export function tokenMatches(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Gültiges Instagram-Token holen, bei Bedarf erneuern (Long-lived Token läuft nach 60 Tagen ab). */
export async function ensureInstagramToken(
  deps: Pick<JobDeps, "store" | "refreshToken" | "now" | "staticInstagramToken">,
): Promise<string> {
  if (deps.staticInstagramToken) return deps.staticInstagramToken;
  const token = await deps.store.getInstagramToken();
  if (!token) throw new Error("Kein Instagram-Token gespeichert");
  const now = deps.now().toJSDate();
  if (new Date(token.expiresAt) <= now) throw new Error(`Instagram-Token am ${token.expiresAt} abgelaufen, neu einrichten`);
  if (!needsRefresh(token.expiresAt, now)) return token.accessToken;
  const refreshed = await deps.refreshToken(token.accessToken, now);
  await deps.store.saveInstagramToken(refreshed);
  return refreshed.accessToken;
}

/**
 * Freigegebenen Run veröffentlichen (Klick auf „Veröffentlichen“ bzw. Vollautomatik).
 * Sicher gegen Doppelklick: Statuswechsel pending → publishing ist atomar.
 */
export async function publishRun(deps: JobDeps, runId: string, token: string): Promise<PublishResult> {
  const run = await deps.store.getRun(runId);
  if (!run || !tokenMatches(run.approvalToken, token)) return { status: "invalid", reason: "Unbekannter Run oder falscher Token" };
  if (run.status === "published") return { status: "already-published", run };
  if (run.status === "publishing") return { status: "in-progress" };
  if (run.status !== "pending") return { status: "invalid", reason: `Run ist im Status ${run.status}` };

  if (!(await deps.store.transitionRun(run.id, "pending", { status: "publishing" }))) return { status: "in-progress" };

  const fail = async (message: string, cause?: unknown) => {
    await deps.store.transitionRun(run.id, "publishing", { status: "failed", error: message });
    await notifySafely(() => deps.notifier.error(`${POST_KIND_LABEL[run.kind]} ${run.weekend}: Veröffentlichen fehlgeschlagen – ${message}`, cause));
    return { status: "failed" as const, error: message };
  };

  // Resultate: ein anderer Run könnte die Spiele inzwischen gepostet haben (die Vorschau „verbraucht“ keine Spiele)
  const postsGames = run.kind !== "preview";
  if (postsGames) {
    const alreadyPosted = await deps.store.postedGameIds(run.gameIds);
    if (alreadyPosted.size > 0) return fail(`Spiele bereits gepostet: ${[...alreadyPosted].join(", ")}`);
  }

  let mediaId: string;
  try {
    const accessToken = await ensureInstagramToken(deps);
    const ig = deps.instagram(accessToken);
    if (run.kind === "preview") {
      // Weekend-Vorschau als Story (Entscheid 28.11.2026): pro Bild eine Story, ohne Caption
      const ids: string[] = [];
      for (const url of run.imageUrls) ids.push(await ig.publishStory(url));
      mediaId = ids.join(",");
    } else {
      mediaId = await ig.publishImages(run.imageUrls, run.caption);
    }
  } catch (e) {
    return fail(errorText(e), e);
  }

  // Ab hier ist der Post live. Zuerst den Run als veröffentlicht speichern (blockiert weitere Runs fürs Wochenende),
  // dann die Spiele markieren.
  const publishedAt = deps.now().toUTC().toISO()!;
  await deps.store.transitionRun(run.id, "publishing", { status: "published", mediaId, publishedAt });
  if (postsGames) await deps.store.markPosted(run.gameIds, run.id, mediaId);
  // Nächster Resultatbeitrag bekommt den nächsten Sponsor (verworfene/fehlgeschlagene zählen nicht)
  if (run.kind === "results" && run.sponsorIndex !== undefined) await deps.store.setCounter(SPONSOR_COUNTER, run.sponsorIndex + 1);
  const published = { ...run, status: "published" as const, mediaId, publishedAt };
  await notifySafely(() => deps.notifier.published(published));
  return { status: "published", run: published };
}

/** Vorschau verwerfen (z. B. Fehler entdeckt). Danach kann der Job für das Wochenende neu laufen. */
export async function rejectRun(deps: Pick<JobDeps, "store">, runId: string, token: string): Promise<boolean> {
  const run = await deps.store.getRun(runId);
  if (!run || !tokenMatches(run.approvalToken, token)) return false;
  return deps.store.transitionRun(run.id, "pending", { status: "rejected" });
}
