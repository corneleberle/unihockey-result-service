import { z } from "zod";
import type { DateTime } from "luxon";
import { API_BASE } from "./config.js";
import { parseApiDate, type ParsedDate } from "./dates.js";

// ---------------------------------------------------------------------------
// Rohschemas: nur die Teile der „table“-/„dropdown“-Antworten, die wir brauchen.
// Unbekannte Felder werden ignoriert, fehlende Pflichtfelder führen zu einem Fehler.
// ---------------------------------------------------------------------------

const LinkSchema = z.object({
  type: z.string(),
  ids: z.array(z.number()).optional(),
});

const CellSchema = z.object({
  text: z.array(z.string()).optional(),
  image: z.object({ url: z.string(), alt: z.string().optional() }).optional(),
  link: LinkSchema.optional(),
  highlight: z.boolean().optional(),
});
type Cell = z.infer<typeof CellSchema>;

const RowSchema = z.object({
  link: LinkSchema.optional(),
  highlight: z.boolean().optional(),
  // Logos fehlen teils komplett: dann ist die Zelle null.
  cells: z.array(CellSchema.nullable()),
  data: z.unknown().optional(),
});

const TableSchema = z.object({
  type: z.literal("table"),
  data: z.object({
    title: z.string().nullable().optional(),
    subtitle: z.string().nullable().optional(),
    headers: z.array(z.object({ text: z.string(), key: z.string().optional() })),
    regions: z.array(z.object({ text: z.string().nullable().optional(), rows: z.array(RowSchema) })),
    slider: z
      .object({ next: z.object({ set_in_context: z.object({ page: z.number() }) }).nullable().optional() })
      .nullable()
      .optional(),
  }),
});
export type RawTable = z.infer<typeof TableSchema>;

const DropdownSchema = z.object({
  type: z.literal("dropdown"),
  entries: z.array(z.object({ text: z.string(), set_in_context: z.record(z.string(), z.unknown()) })),
});

const RankingRowDataSchema = z.object({
  rank: z.number().nullable().optional(),
  team: z.object({ id: z.number(), name: z.string() }),
});

// ---------------------------------------------------------------------------
// Eigene Typen
// ---------------------------------------------------------------------------

export interface Score {
  home: number;
  away: number;
}

export type Side = "home" | "away";

/** Verlängerung bzw. Penaltyschiessen. */
export type Decision = "n.V." | "n.P." | null;

export interface GameResult {
  /** true nur bei Schlussresultat (kein „*“, nicht leer, nicht abgesagt). */
  final: boolean;
  score: Score | null;
  periods: Score[];
  decision: Decision;
}

export interface GameListItem {
  id: number;
  date: ParsedDate;
  time: string | null;
  venue: string | null;
  city: string | null;
  league: string;
  group: string | null;
  home: string;
  away: string;
  /** Laut API-Markierung („highlight“) die Seite des eigenen Clubs. */
  clubSide: Side | null;
  result: GameResult;
}

export interface TeamRef {
  teamId: number | null;
  name: string;
  logoUrl: string | null;
}

export interface GameDetail {
  id: number;
  home: TeamRef;
  away: TeamRef;
  date: ParsedDate;
  time: string | null;
  /** Halle und Ort in einem String, z. B. „AL arena Gossau ZH“. Getrennt nur in der Spielliste. */
  location: string | null;
  /** z. B. „Herren KF 1. Liga Gruppe 2 Runde 3 2026/27“ */
  subtitle: string | null;
  result: GameResult;
}

export interface Goal {
  minute: number;
  /** null, wenn die API den Schützen nicht kennt („???“). */
  scorer: string | null;
  assist: string | null;
  score: Score;
  /** Aus der Veränderung des Zwischenstands abgeleitet. */
  side: Side | null;
}

export interface GameSummary {
  id: number;
  goals: Goal[];
  penalties: string | null;
}

export interface RankingRow {
  rank: number | null;
  teamId: number;
  name: string;
  logoUrl: string | null;
  games: number;
  wins: number;
  overtimeWins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface Ranking {
  title: string | null;
  rows: RankingRow[];
}

export interface ClubTeam {
  teamId: number;
  name: string;
}

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

function texts(cell: Cell | null | undefined): string[] {
  return (cell?.text ?? []).map(normalize);
}

function firstText(cell: Cell | null | undefined): string | null {
  const t = texts(cell)[0];
  return t ? t : null;
}

function int(value: string | undefined, field: string): number {
  const n = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(n)) throw new Error(`Feld ${field}: keine Zahl: ${JSON.stringify(value)}`);
  return n;
}

function parseScore(text: string): Score | null {
  const m = /^(\d+):(\d+)$/.exec(text.trim());
  return m ? { home: Number(m[1]), away: Number(m[2]) } : null;
}

/** Resultat-Zelle: ["6:7"], ["6:7", "(1:3, 5:4, 0:0)"], ["10:9", "(…)", "n.V."], ["0:0*", …], [""], ["-:-"]. */
export function parseResult(parts: string[]): GameResult {
  const [main = "", ...rest] = parts.map(normalize);
  const score = parseScore(main);
  const periodsText = rest.find((p) => p.startsWith("("));
  const periods = periodsText
    ? periodsText
        .replace(/[()]/g, "")
        .split(",")
        .map((p) => parseScore(p))
        .filter((s): s is Score => s !== null)
    : [];
  const decisionText = rest.find((p) => p === "n.V." || p === "n.P.");
  return {
    final: score !== null,
    score,
    periods,
    decision: (decisionText as Decision) ?? null,
  };
}

function cellById(headers: RawTable["data"]["headers"], cells: (Cell | null)[], key: string): Cell | null {
  const i = headers.findIndex((h) => h.key === key);
  if (i < 0) throw new Error(`Spalte ${key} fehlt in der API-Antwort`);
  return cells[i] ?? null;
}

// ---------------------------------------------------------------------------
// Mapper (reine Funktionen, testbar mit Fixtures)
// ---------------------------------------------------------------------------

export function mapClubTeams(json: unknown): ClubTeam[] {
  const d = DropdownSchema.parse(json);
  return d.entries.map((e) => ({
    teamId: z.number().parse(e.set_in_context["team_id"]),
    name: normalize(e.text),
  }));
}

/** Eine Seite von /games?mode=club. */
export function mapGameListPage(json: unknown, fetchedAt: DateTime): { games: GameListItem[]; nextPage: number | null } {
  const t = TableSchema.parse(json);
  const games = t.data.regions.flatMap((region) =>
    region.rows.map((row): GameListItem => {
      const id = row.link?.ids?.[0];
      if (id === undefined) throw new Error("Spielzeile ohne Spiel-ID");
      const [dateCell, placeCell, leagueCell, homeCell, awayCell, resultCell] = row.cells;
      const [dateText, time] = texts(dateCell);
      const [venue, city] = texts(placeCell);
      const [league, group] = texts(leagueCell);
      return {
        id,
        date: parseApiDate(dateText, fetchedAt),
        time: time ?? null,
        venue: venue ?? null,
        city: city ?? null,
        league: league ?? "",
        group: group ?? null,
        home: firstText(homeCell) ?? "",
        away: firstText(awayCell) ?? "",
        clubSide: homeCell?.highlight ? "home" : awayCell?.highlight ? "away" : null,
        result: parseResult(texts(resultCell)),
      };
    }),
  );
  return { games, nextPage: t.data.slider?.next?.set_in_context.page ?? null };
}

export function mapGameDetail(id: number, json: unknown, fetchedAt: DateTime): GameDetail {
  const t = TableSchema.parse(json);
  const row = t.data.regions[0]?.rows[0];
  if (!row) throw new Error(`Spiel ${id}: keine Daten`);
  const h = t.data.headers;
  const c = row.cells;
  const team = (logoKey: string, nameKey: string): TeamRef => {
    const nameCell = cellById(h, c, nameKey);
    return {
      teamId: nameCell?.link?.ids?.[0] ?? null,
      name: firstText(nameCell) ?? "",
      logoUrl: cellById(h, c, logoKey)?.image?.url ?? null,
    };
  };
  return {
    id,
    home: team("home_logo", "home_name"),
    away: team("away_logo", "away_name"),
    date: parseApiDate(firstText(cellById(h, c, "date")) ?? "", fetchedAt),
    time: firstText(cellById(h, c, "time")),
    location: firstText(cellById(h, c, "location")),
    subtitle: t.data.subtitle ? normalize(t.data.subtitle) : null,
    result: parseResult(texts(cellById(h, c, "result"))),
  };
}

const GOAL_RE = /(\d+)\.\s+(.+?)(?:\s+\(([^)]+)\))?\s+(\d+):(\d+)(?:\.|$)/g;

/** „Tore: 9. Y. Thaddey 0:1. 20. G. Peterer (N. Signer) 1:3. 15. ??? 0:2.“ */
export function parseGoals(text: string): Goal[] {
  const body = normalize(text).replace(/^Tore:\s*/, "");
  const goals: Goal[] = [];
  let prev: Score = { home: 0, away: 0 };
  for (const m of body.matchAll(GOAL_RE)) {
    const score = { home: Number(m[4]), away: Number(m[5]) };
    const side: Side | null =
      score.home === prev.home + 1 && score.away === prev.away
        ? "home"
        : score.away === prev.away + 1 && score.home === prev.home
          ? "away"
          : null;
    const name = (s: string | undefined) => (s && !s.includes("???") ? s.trim() : null);
    goals.push({ minute: Number(m[1]), scorer: name(m[2]), assist: name(m[3]), score, side });
    prev = score;
  }
  return goals;
}

export function mapGameSummary(id: number, json: unknown): GameSummary {
  const t = TableSchema.parse(json);
  const row = t.data.regions[0]?.rows[0];
  if (!row) throw new Error(`Summary ${id}: keine Daten`);
  const textCell = cellById(t.data.headers, row.cells, "text");
  const parts = texts(textCell);
  const goalsText = parts.find((p) => p.startsWith("Tore:"));
  return {
    id,
    goals: goalsText ? parseGoals(goalsText) : [],
    penalties: parts.find((p) => p.startsWith("Strafen:")) ?? null,
  };
}

const RANKING_COLUMNS = ["Rg.", "", "Team", "Sp", "SoW", "S", "U", "N", "T", "TD", "PQ", "P"];

export function mapRanking(json: unknown): Ranking {
  const t = TableSchema.parse(json);
  const headers = t.data.headers.map((x) => x.text);
  if (headers.join("|") !== RANKING_COLUMNS.join("|")) {
    throw new Error(`Unerwartete Tabellenspalten: ${headers.join(", ")}`);
  }
  const rows = t.data.regions.flatMap((region) =>
    region.rows.map((row): RankingRow => {
      const data = RankingRowDataSchema.parse(row.data);
      const c = row.cells;
      const [goalsFor, goalsAgainst] = (firstText(c[8]) ?? "").split(":");
      return {
        rank: data.rank ?? null,
        teamId: data.team.id,
        name: normalize(data.team.name),
        logoUrl: c[1]?.image?.url ?? null,
        games: int(firstText(c[3]) ?? undefined, "Sp"),
        overtimeWins: int(firstText(c[4]) ?? undefined, "SoW"),
        wins: int(firstText(c[5]) ?? undefined, "S"),
        draws: int(firstText(c[6]) ?? undefined, "U"),
        losses: int(firstText(c[7]) ?? undefined, "N"),
        goalsFor: int(goalsFor, "T"),
        goalsAgainst: int(goalsAgainst, "T"),
        points: int(firstText(c[11]) ?? undefined, "P"),
      };
    }),
  );
  return { title: t.data.title ?? null, rows };
}

// ---------------------------------------------------------------------------
// Abruf
// ---------------------------------------------------------------------------

export type Fetcher = (url: string) => Promise<unknown>;

export const httpFetcher: Fetcher = async (url) => {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Swiss Unihockey ${res.status} für ${url}: ${await res.text()}`);
  return res.json();
};

export class SwissUnihockeyClient {
  constructor(
    private readonly fetcher: Fetcher = httpFetcher,
    private readonly base = API_BASE,
  ) {}

  private get(path: string, params: Record<string, string | number> = {}): Promise<unknown> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    return this.fetcher(`${this.base}${path}${qs.size ? `?${qs}` : ""}`);
  }

  async clubTeams(clubId: number, season: number): Promise<ClubTeam[]> {
    return mapClubTeams(await this.get("/teams", { mode: "by_club", club_id: clubId, season }));
  }

  /** Alle Spiele der Saison (alle Seiten, ab Seite 1). */
  async clubGames(clubId: number, season: number, now: () => DateTime): Promise<GameListItem[]> {
    const all: GameListItem[] = [];
    for (let page: number | null = 1; page !== null; ) {
      if (page > 100) throw new Error("Zu viele Seiten in /games, Abbruch");
      const json = await this.get("/games", { mode: "club", club_id: clubId, season, page });
      const { games, nextPage } = mapGameListPage(json, now());
      all.push(...games);
      page = games.length > 0 ? nextPage : null;
    }
    return all;
  }

  async gameDetail(id: number, now: () => DateTime): Promise<GameDetail> {
    return mapGameDetail(id, await this.get(`/games/${id}`), now());
  }

  async gameSummary(id: number): Promise<GameSummary> {
    return mapGameSummary(id, await this.get(`/games/${id}/summary`));
  }

  async ranking(teamId: number, season: number): Promise<Ranking> {
    return mapRanking(await this.get("/rankings", { season, team_id: teamId }));
  }
}
