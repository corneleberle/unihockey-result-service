import { DateTime } from "luxon";
import { teamConfig, ZONE, type TeamConfig } from "./config.js";
import type { Decision, GameDetail, GameListItem, GameSummary, Ranking, Score, Side } from "./swissunihockey.js";

/**
 * View-Modelle für die Templates. Alles aus Sicht der Penguins: eigenes Team immer zuerst
 * (wie im Referenzbild „7–6 Penguins Bürglen“, obwohl auswärts 6:7). Teamnamen vollständig.
 */

export interface TeamView {
  name: string;
  logo: string | null;
}

export interface FinalScoreSlide {
  kind: "final";
  gameId: number;
  league: string;
  own: TeamView;
  opponent: TeamView;
  ownScore: number;
  opponentScore: number;
  /** Drittel/Halbzeiten aus Penguins-Sicht, leere Platzhalter-Abschnitte entfernt. */
  periods: [number, number][];
  decision: Decision;
  /** z. B. „SO 08.11.2026“ */
  date: string;
  time: string | null;
  venue: string | null;
  city: string | null;
  home: boolean;
}

export interface GoalView {
  minute: number;
  ownScore: number;
  opponentScore: number;
  scorer: string | null;
  assist: string | null;
  own: boolean;
}

export interface GoalsSlide {
  kind: "goals";
  gameId: number;
  league: string;
  ownName: string;
  opponentName: string;
  ownScore: number;
  opponentScore: number;
  decision: Decision;
  goals: GoalView[];
}

export interface TableRowView {
  rank: number | null;
  name: string;
  logo: string | null;
  games: number;
  goalDiff: number;
  points: number;
  own: boolean;
}

export interface TableSlide {
  kind: "table";
  league: string;
  group: string | null;
  rows: TableRowView[];
}

/** Ein Junioren-Spiel, wie es stattgefunden hat: Heim zuerst, Resultat Heim:Gast. */
export interface JuniorGameView {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  decision: Decision;
  /** Seite der Penguins, für Hervorhebung und Sieg/Niederlage */
  ownSide: Side;
}

/** Ein Junioren-Team mit seinen Spielen des Wochenendes. */
export interface JuniorSection {
  /** z. B. „JUNIOREN E“ */
  category: string;
  games: JuniorGameView[];
}

export interface JuniorsSlide {
  kind: "juniors";
  /** z. B. „14./15.11.2026“ */
  weekend: string;
  sections: JuniorSection[];
  page: number;
  pages: number;
}

export type Slide = FinalScoreSlide | GoalsSlide | TableSlide | JuniorsSlide;

// ---------------------------------------------------------------------------

/** Vollständiger Teamname wie von der API, Leerzeichen normalisiert, z. B. „UHC Löwen Bürglen“. */
export function displayName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

const WEEKDAYS = ["MO", "DI", "MI", "DO", "FR", "SA", "SO"];

export function formatDate(isoDate: string): string {
  const d = DateTime.fromISO(isoDate, { zone: ZONE });
  return `${WEEKDAYS[d.weekday - 1]} ${d.toFormat("dd.MM.yyyy")}`;
}

export function formatWeekend(saturday: string, sunday: string): string {
  const sa = DateTime.fromISO(saturday, { zone: ZONE });
  const so = DateTime.fromISO(sunday, { zone: ZONE });
  return sa.month === so.month ? `${sa.toFormat("dd.")}/${so.toFormat("dd.MM.yyyy")}` : `${sa.toFormat("dd.MM.")}/${so.toFormat("dd.MM.yyyy")}`;
}

/** Seite der Penguins im Spiel. Bevorzugt über team_id, sonst über die Markierung der Spielliste. */
export function ownSide(detail: GameDetail, listItem?: GameListItem): Side {
  if (detail.home.teamId !== null && teamConfig(detail.home.teamId)) return "home";
  if (detail.away.teamId !== null && teamConfig(detail.away.teamId)) return "away";
  if (listItem?.clubSide) return listItem.clubSide;
  throw new Error(`Spiel ${detail.id}: Penguins-Team nicht gefunden`);
}

export function ownTeam(detail: GameDetail, side: Side): TeamConfig | undefined {
  const id = detail[side].teamId;
  return id === null ? undefined : teamConfig(id);
}

const flip = (s: Score, side: Side): [number, number] => (side === "home" ? [s.home, s.away] : [s.away, s.home]);

/** Liga-Bezeichnung für den dunklen Balken. Meisterschaft: Team-Label, sonst z. B. Cup. */
export function leagueLabel(team: TeamConfig | undefined, listLeague: string | undefined): string {
  if (listLeague && /cup/i.test(listLeague)) return listLeague.replace(/\s+(Männer|Frauen)$/i, "").toUpperCase();
  return (team?.label ?? listLeague ?? "").toUpperCase();
}

const sumScores = (ps: Score[]) => ps.reduce((a, p) => ({ home: a.home + p.home, away: a.away + p.away }), { home: 0, away: 0 });

/**
 * Passt ein Zwischenstand zum Schlussresultat? Bei Penaltyschiessen zählt der Sieger ein Tor mehr,
 * das in Abschnitten und Torliste fehlen kann.
 */
function matchesFinal(s: Score, total: Score, decision: Decision): boolean {
  if (s.home === total.home && s.away === total.away) return true;
  if (decision !== "n.P.") return false;
  return (total.home > total.away && s.home === total.home - 1 && s.away === total.away) ||
    (total.away > total.home && s.away === total.away - 1 && s.home === total.home);
}

/**
 * Drittel/Halbzeiten fürs Bild: Platzhalter-Abschnitte („0:0“ am Ende bei Kleinfeld) entfernen.
 * Ergeben die Abschnitte nicht das Resultat (unvollständige Daten), gar nichts anzeigen.
 */
function displayPeriods(periods: Score[], total: Score, decision: Decision): Score[] {
  const out = [...periods];
  while (out.length > 1 && out.at(-1)!.home === 0 && out.at(-1)!.away === 0 && matchesFinal(sumScores(out.slice(0, -1)), total, decision)) {
    out.pop();
  }
  return matchesFinal(sumScores(out), total, decision) ? out : [];
}

/** Torliste vollständig, wenn der letzte Zwischenstand dem Resultat entspricht und keine Tore fehlen. */
export function goalsComplete(goals: { score: Score }[], total: Score, decision: Decision): boolean {
  const last = goals.at(-1);
  if (!last || !matchesFinal(last.score, total, decision)) return false;
  return goals.length === last.score.home + last.score.away;
}

export interface GameData {
  listItem: GameListItem;
  detail: GameDetail;
  summary?: GameSummary;
  /** Data-URIs der Logos (vorgeladen). Eigenes Logo kommt aus den Assets. */
  opponentLogo: string | null;
  ownLogo: string | null;
}

function requireDate(detail: GameDetail, listItem: GameListItem): string {
  if (detail.date.kind === "date") return detail.date.date;
  if (listItem.date.kind === "date") return listItem.date.date;
  throw new Error(`Spiel ${detail.id}: kein Datum`);
}

export function finalScoreSlide(g: GameData): FinalScoreSlide {
  const { detail, listItem } = g;
  const side = ownSide(detail, listItem);
  const opp = side === "home" ? detail.away : detail.home;
  if (!detail.result.final || !detail.result.score) throw new Error(`Spiel ${detail.id}: kein Schlussresultat`);
  const [ownScore, opponentScore] = flip(detail.result.score, side);
  return {
    kind: "final",
    gameId: detail.id,
    league: leagueLabel(ownTeam(detail, side), listItem.league),
    own: { name: displayName(detail[side].name), logo: g.ownLogo },
    opponent: { name: displayName(opp.name), logo: g.opponentLogo },
    ownScore,
    opponentScore,
    periods: displayPeriods(detail.result.periods, detail.result.score, detail.result.decision).map((p) => flip(p, side)),
    decision: detail.result.decision,
    date: formatDate(requireDate(detail, listItem)),
    time: detail.time,
    venue: listItem.venue,
    city: listItem.city,
    home: side === "home",
  };
}

/**
 * null, wenn keine Torschützen vorhanden sind oder die Torliste unvollständig ist
 * (eine halbe Torliste wirkt wie ein Fehler). Dann keine Tore-Slide.
 */
export function goalsSlide(g: GameData): GoalsSlide | null {
  const goals = g.summary?.goals ?? [];
  if (goals.length === 0 || goals.every((x) => x.scorer === null)) return null;
  const score = g.detail.result.score;
  if (!score || !goalsComplete(goals, score, g.detail.result.decision)) return null;
  const final = finalScoreSlide(g);
  const side = ownSide(g.detail, g.listItem);
  return {
    kind: "goals",
    gameId: final.gameId,
    league: final.league,
    ownName: final.own.name,
    opponentName: final.opponent.name,
    ownScore: final.ownScore,
    opponentScore: final.opponentScore,
    decision: final.decision,
    goals: goals.map((x) => {
      const [ownScore, opponentScore] = flip(x.score, side);
      return { minute: x.minute, ownScore, opponentScore, scorer: x.scorer, assist: x.assist, own: x.side === side };
    }),
  };
}

export function tableSlide(
  ranking: Ranking,
  ownTeamId: number,
  league: string,
  group: string | null,
  logos: Map<number, string | null>,
): TableSlide {
  return {
    kind: "table",
    league,
    group,
    rows: ranking.rows.map((r) => ({
      rank: r.rank,
      name: r.name,
      logo: logos.get(r.teamId) ?? null,
      games: r.games,
      goalDiff: r.goalsFor - r.goalsAgainst,
      points: r.points,
      own: r.teamId === ownTeamId,
    })),
  };
}

/** Platzbudget pro Slide in „Zeilen“: ein Spiel = 1, ein Section-Titel = 0.6. */
export const JUNIORS_SLIDE_UNITS = 9;
const SECTION_TITLE_UNITS = 0.6;

const sectionUnits = (games: number) => SECTION_TITLE_UNITS + games;

/**
 * Junioren-Slides: pro Team eine Section (Reihenfolge aus config.ts), darin die Spiele chronologisch.
 * Sections werden nicht getrennt, solange sie auf eine Slide passen; sonst auf mehrere Slides verteilt
 * (Titel wird wiederholt).
 */
export function juniorsSlides(games: GameData[], weekend: { saturday: string; sunday: string }): JuniorsSlide[] {
  const byTeam = new Map<string, { order: number; games: JuniorGameView[] }>();
  for (const g of games) {
    const side = ownSide(g.detail, g.listItem);
    const team = ownTeam(g.detail, side);
    const score = g.detail.result.score;
    if (!score) throw new Error(`Spiel ${g.detail.id}: kein Resultat`);
    const category = (team?.label ?? g.listItem.league).toUpperCase();
    const entry = byTeam.get(category) ?? { order: team?.order ?? 99, games: [] };
    entry.games.push({
      home: displayName(g.detail.home.name),
      away: displayName(g.detail.away.name),
      homeScore: score.home,
      awayScore: score.away,
      decision: g.detail.result.decision,
      ownSide: side,
    });
    byTeam.set(category, entry);
  }
  const sections: JuniorSection[] = [...byTeam.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([category, e]) => ({ category, games: e.games }));
  if (sections.length === 0) return [];

  // Sections auf Slides verteilen
  const pagesContent: JuniorSection[][] = [[]];
  let used = 0;
  for (const section of sections) {
    let remaining = section.games;
    while (remaining.length > 0) {
      const free = JUNIORS_SLIDE_UNITS - used;
      if (sectionUnits(remaining.length) <= free) {
        pagesContent.at(-1)!.push({ category: section.category, games: remaining });
        used += sectionUnits(remaining.length);
        remaining = [];
      } else if (used === 0 || sectionUnits(remaining.length) > JUNIORS_SLIDE_UNITS) {
        // passt auch auf eine leere Slide nicht: so viele wie möglich hier, Rest auf die nächste
        const fit = Math.floor(free - SECTION_TITLE_UNITS);
        if (fit >= 1) {
          pagesContent.at(-1)!.push({ category: section.category, games: remaining.slice(0, fit) });
          remaining = remaining.slice(fit);
        }
        pagesContent.push([]);
        used = 0;
      } else {
        pagesContent.push([]);
        used = 0;
      }
    }
  }
  const pages = pagesContent.filter((p) => p.length > 0);
  return pages.map((content, i) => ({
    kind: "juniors" as const,
    weekend: formatWeekend(weekend.saturday, weekend.sunday),
    sections: content,
    page: i + 1,
    pages: pages.length,
  }));
}
