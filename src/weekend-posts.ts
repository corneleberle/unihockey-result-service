import { DateTime } from "luxon";
import { CLUB_ID, ZONE, type TeamConfig } from "./config.js";
import { seasonFor } from "./dates.js";
import { displayName, formatWeekend, ownSide, ownTeam } from "./slides.js";
import { allSponsors, type Sponsor } from "./sponsors.js";
import type { Decision, GameDetail, GameListItem, Side, SwissUnihockeyClient } from "./swissunihockey.js";
import { selectWeekendGames, type Weekend } from "./weekend.js";

/**
 * Einfache Beiträge (POST_MODE „simple“): Weekend-Vorschau (Samstag 08:00) und Resultate (Sonntag 20:00),
 * je eine Übersicht aller Spiele in Zeilen auf einer Slide, 4:5.
 */

/** Resultate: Feed-Beitrag 4:5 */
export const PORTRAIT = { width: 1080, height: 1350 } as const;
/** Weekend-Vorschau: Story 9:16 (Entscheid 28.11.2026) */
export const STORY = { width: 1080, height: 1920 } as const;
/**
 * Alle Spiele auf eine Slide (Entscheid 28.11.2026); Layout wird ab 7 Spielen kompakt.
 * Saison 2026/27: max. 11 Spiele an einem Wochenende. Erst ab 13 Spielen gibt es als Notlösung eine zweite Slide.
 */
export const ROWS_PER_SLIDE = 12;

export interface PreviewRow {
  /** z. B. „HERREN 1. LIGA“ */
  category: string;
  opponent: string;
  home: boolean;
  venue: string | null;
  city: string | null;
  /** „SA“ / „SO“ */
  day: string;
  time: string | null;
}

export interface ResultRow {
  category: string;
  opponent: string;
  home: boolean;
  ownScore: number;
  opponentScore: number;
  decision: Decision;
}

export interface WeekendPreviewSlide {
  kind: "weekend-preview";
  /** „28./29.11.2026“ */
  weekend: string;
  rows: PreviewRow[];
  page: number;
  pages: number;
  /** Alle Sponsoren gleichzeitig im Band unten (Entscheid 28.11.2026) */
  sponsors: Sponsor[];
}

export interface ResultsSlide {
  kind: "results";
  weekend: string;
  rows: ResultRow[];
  page: number;
  pages: number;
  /** Fehlt, wenn kein Teamsponsor aktiv ist → kein Sponsorband */
  sponsor?: Sponsor;
}

/** Ein Spiel des Wochenendes mit Detaildaten und eigenem Team. */
export interface WeekendGame {
  listItem: GameListItem;
  detail: GameDetail;
  team: TeamConfig;
  side: Side;
  /** ISO-Datum */
  date: string;
}

export interface CollectedWeekend {
  games: WeekendGame[];
  warnings: string[];
}

/**
 * Spiele des Wochenendes laden. `onlyFinal`: nur Spiele mit Schlussresultat (Resultate),
 * sonst alle angesetzten Spiele (Vorschau). Abgesagte Spiele fallen weg.
 */
export async function collectWeekendGames(
  client: SwissUnihockeyClient,
  weekend: Weekend,
  opts: { onlyFinal: boolean; fetchedAt: () => DateTime; isPosted?: (ids: number[]) => Promise<Set<number>> },
): Promise<CollectedWeekend> {
  const warnings: string[] = [];
  const season = seasonFor(DateTime.fromISO(weekend.saturday, { zone: ZONE }));
  const list = await client.clubGames(CLUB_ID, season, opts.fetchedAt);
  const sel = selectWeekendGames(list, weekend);
  for (const g of sel.unknownDate) warnings.push(`Spiel ${g.id}: unbekannte Datumsangabe ${JSON.stringify(g.date)}`);

  let candidates = opts.onlyFinal ? sel.games : [...sel.games, ...sel.pending];
  if (opts.onlyFinal) {
    for (const g of sel.pending) warnings.push(`Spiel ${g.id} (${g.league}, ${g.home} – ${g.away}) ohne Schlussresultat`);
  }
  if (opts.isPosted) {
    const posted = await opts.isPosted(candidates.map((g) => g.id));
    if (posted.size) warnings.push(`Bereits gepostet, übersprungen: ${[...posted].join(", ")}`);
    candidates = candidates.filter((g) => !posted.has(g.id));
  }

  const games: WeekendGame[] = [];
  for (const listItem of candidates) {
    const detail = await client.gameDetail(listItem.id, opts.fetchedAt);
    if (opts.onlyFinal && !detail.result.final) {
      warnings.push(`Spiel ${detail.id}: Liste zeigt Schlussresultat, Detail nicht – übersprungen`);
      continue;
    }
    const side = ownSide(detail, listItem);
    const team = ownTeam(detail, side);
    if (!team) {
      warnings.push(`Spiel ${detail.id}: Team ${detail[side].teamId} nicht in config.ts – übersprungen`);
      continue;
    }
    const date = listItem.date.kind === "date" ? listItem.date.date : weekend.saturday;
    games.push({ listItem, detail, team, side, date });
  }
  games.sort((a, b) => a.team.order - b.team.order || `${a.date} ${a.listItem.time}`.localeCompare(`${b.date} ${b.listItem.time}`));
  return { games, warnings };
}

const opponentOf = (g: WeekendGame) => displayName(g.side === "home" ? g.detail.away.name : g.detail.home.name);
const dayLabel = (iso: string) => (DateTime.fromISO(iso, { zone: ZONE }).weekday === 6 ? "SA" : "SO");

/** Zeilen gleichmässig auf Slides verteilen (z. B. 7 → 4 + 3 statt 6 + 1). */
export function paginate<T>(rows: T[], perSlide = ROWS_PER_SLIDE): T[][] {
  if (rows.length === 0) return [];
  const pages = Math.ceil(rows.length / perSlide);
  const size = Math.ceil(rows.length / pages);
  return Array.from({ length: pages }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

export function previewSlides(games: WeekendGame[], weekend: Weekend, sponsors: Sponsor[] = allSponsors()): WeekendPreviewSlide[] {
  const rows: PreviewRow[] = games.map((g) => ({
    category: g.team.label.toUpperCase(),
    opponent: opponentOf(g),
    home: g.side === "home",
    venue: g.listItem.venue,
    city: g.listItem.city,
    day: dayLabel(g.date),
    time: g.listItem.time,
  }));
  const pages = paginate(rows);
  return pages.map((r, i) => ({
    kind: "weekend-preview",
    weekend: formatWeekend(weekend.saturday, weekend.sunday),
    rows: r,
    page: i + 1,
    pages: pages.length,
    sponsors,
  }));
}

export function resultRows(games: WeekendGame[]): ResultRow[] {
  return games.map((g) => {
    const score = g.detail.result.score;
    if (!score) throw new Error(`Spiel ${g.detail.id}: kein Resultat`);
    const home = g.side === "home";
    return {
      category: g.team.label.toUpperCase(),
      opponent: opponentOf(g),
      home,
      ownScore: home ? score.home : score.away,
      opponentScore: home ? score.away : score.home,
      decision: g.detail.result.decision,
    };
  });
}

export function resultsSlides(games: WeekendGame[], weekend: Weekend, sponsor: Sponsor | undefined): ResultsSlide[] {
  const pages = paginate(resultRows(games));
  return pages.map((r, i) => ({
    kind: "results",
    weekend: formatWeekend(weekend.saturday, weekend.sunday),
    rows: r,
    page: i + 1,
    pages: pages.length,
    ...(sponsor ? { sponsor } : {}),
  }));
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

const HASHTAGS = "#unihockey #floorball #flyingpenguins #niederwil #swissunihockey";

function grouped<T extends { category: string }>(rows: T[], line: (r: T) => string): string[] {
  const blocks = new Map<string, string[]>();
  for (const r of rows) blocks.set(r.category, [...(blocks.get(r.category) ?? []), line(r)]);
  return [...blocks].map(([title, lines]) => `🏒 ${title}\n${lines.join("\n")}`);
}

export function previewCaption(slides: WeekendPreviewSlide[]): string {
  const rows = slides.flatMap((s) => s.rows);
  const place = (r: PreviewRow) => [r.venue, r.city].filter(Boolean).join(", ");
  return [
    `Weekend-Vorschau ${slides[0]?.weekend ?? ""} 🐧`,
    ...grouped(rows, (r) => `${r.day} ${r.time ?? ""} ${r.home ? "vs" : "@"} ${r.opponent}${place(r) ? ` (${place(r)})` : ""}`.replace(/\s+/g, " ")),
    "Hopp Penguins! 💪",
    HASHTAGS,
  ].join("\n\n");
}

export function resultsCaption(slides: ResultsSlide[]): string {
  const rows = slides.flatMap((s) => s.rows);
  const icon = (r: ResultRow) => (r.ownScore > r.opponentScore ? "✅" : r.ownScore < r.opponentScore ? "❌" : "➖");
  const sponsor = slides[0]?.sponsor;
  return [
    `Resultate vom Wochenende ${slides[0]?.weekend ?? ""} 🐧`,
    ...grouped(rows, (r) => `${icon(r)} ${r.ownScore}:${r.opponentScore}${r.decision ? ` ${r.decision}` : ""} gegen ${r.opponent}`),
    ...(sponsor ? [`Präsentiert von ${sponsor.name}`] : []),
    HASHTAGS,
  ].join("\n\n");
}
