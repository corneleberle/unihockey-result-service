import { randomBytes, timingSafeEqual } from "node:crypto";
import type { DateTime } from "luxon";
import { buildCaption } from "./caption.js";
import { collectCarousel, type LogoLoader } from "./collect.js";
import { needsRefresh, type InstagramClient } from "./instagram.js";
import type { ImageStorage, Notifier, Run, Store } from "./ports.js";
import { formatWeekend, type Slide } from "./slides.js";
import type { SwissUnihockeyClient } from "./swissunihockey.js";
import { isPublishHour, lastWeekend } from "./weekend.js";

export interface JobConfig {
  /** Öffentliche Basis-URL der Function, für den Freigabe-Link, z. B. „https://….neon.tech“ */
  baseUrl: string;
  /** Anfangsphase: true → Vorschau + Freigabe-Link statt direkt posten (CLAUDE.md, Regeln) */
  requireApproval: boolean;
  /** Stunde in Europe/Zurich, zu der der Sonntagsjob läuft */
  publishHour: number;
}

export interface JobDeps {
  swiss: SwissUnihockeyClient;
  store: Store;
  storage: ImageStorage;
  notifier: Notifier;
  render: (slide: Slide) => Promise<Uint8Array>;
  loadLogo: LogoLoader;
  /** Instagram-Client für ein Access-Token */
  instagram: (accessToken: string) => Pick<InstagramClient, "publishImages">;
  refreshToken: (accessToken: string, now: Date) => Promise<{ accessToken: string; expiresAt: string }>;
  now: () => DateTime;
  /** Abrufzeitpunkt für relative Daten der API (Default: now) */
  fetchedAt?: () => DateTime;
  newId?: () => string;
  config: JobConfig;
}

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

/**
 * Sonntagsjob (Trigger stündlich, siehe CLAUDE.md Zeitsteuerung):
 * Wochenende bestimmen → Daten laden → rendern → ablegen → Vorschau senden bzw. direkt posten.
 * Pro Wochenende höchstens ein aktiver Run, gepostete Spiele werden nie erneut aufgenommen.
 */
export async function runScheduled(deps: JobDeps, { force = false } = {}): Promise<ScheduledResult> {
  const now = deps.now();
  if (!force && !isPublishHour(now, deps.config.publishHour)) return { status: "not-publish-hour" };

  const weekend = lastWeekend(now);
  const existing = await deps.store.activeRunForWeekend(weekend.saturday);
  if (existing) return { status: "already-handled", run: existing };

  let plan;
  try {
    plan = await collectCarousel(deps.swiss, now, deps.loadLogo, {
      fetchedAt: deps.fetchedAt ?? deps.now,
      isPosted: (ids) => deps.store.postedGameIds(ids),
    });
  } catch (e) {
    // z. B. Swiss Unihockey hat Endpunkte gesperrt oder das Format geändert: nichts posten, Mensch informieren
    await notifySafely(() => deps.notifier.error(`Wochenende ${weekend.saturday}: Daten konnten nicht geladen werden`, e));
    return { status: "failed", error: errorText(e) };
  }

  if (plan.slides.length === 0) {
    if (plan.warnings.length) {
      await notifySafely(() => deps.notifier.error(`Wochenende ${weekend.saturday}: keine Slides, aber Auffälligkeiten`, plan.warnings));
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
    await notifySafely(() => deps.notifier.error(`Wochenende ${weekend.saturday}: Rendern/Ablegen fehlgeschlagen`, e));
    return { status: "failed", error: errorText(e) };
  }

  const run: Run = {
    id,
    weekend: weekend.saturday,
    gameIds: plan.gameIds,
    imageUrls,
    caption: buildCaption(plan.slides, formatWeekend(weekend.saturday, weekend.sunday)),
    warnings: plan.warnings,
    dropped: plan.dropped,
    status: "pending",
    approvalToken: newToken(),
    createdAt: now.toUTC().toISO()!,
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
export async function ensureInstagramToken(deps: Pick<JobDeps, "store" | "refreshToken" | "now">): Promise<string> {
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
    await notifySafely(() => deps.notifier.error(`Wochenende ${run.weekend}: Veröffentlichen fehlgeschlagen – ${message}`, cause));
    return { status: "failed" as const, error: message };
  };

  // Ein anderer Run könnte die Spiele inzwischen gepostet haben
  const alreadyPosted = await deps.store.postedGameIds(run.gameIds);
  if (alreadyPosted.size > 0) return fail(`Spiele bereits gepostet: ${[...alreadyPosted].join(", ")}`);

  let mediaId: string;
  try {
    const accessToken = await ensureInstagramToken(deps);
    mediaId = await deps.instagram(accessToken).publishImages(run.imageUrls, run.caption);
  } catch (e) {
    return fail(errorText(e), e);
  }

  // Ab hier ist der Post live. Zuerst den Run als veröffentlicht speichern (blockiert weitere Runs fürs Wochenende),
  // dann die Spiele markieren.
  const publishedAt = deps.now().toUTC().toISO()!;
  await deps.store.transitionRun(run.id, "publishing", { status: "published", mediaId, publishedAt });
  await deps.store.markPosted(run.gameIds, run.id, mediaId);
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
