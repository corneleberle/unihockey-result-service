import { DateTime } from "luxon";
import { teamConfig, ZONE, type TeamConfig } from "./config.js";
import type { Decision, GameDetail, GameListItem, GameSummary, Ranking, Score, Side } from "./swissunihockey.js";

/**
 * View-Modelle für die Templates. Alles aus Sicht der Penguins: eigenes Team immer zuerst
 * (wie im Referenzbild „7–6 PENGUINS BÜRGLEN“, obwohl auswärts 6:7).
 */

export const OWN_SHORT_NAME = "PENGUINS";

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

export interface JuniorResultView {
  category: string;
  opponent: string;
  ownScore: number;
  opponentScore: number;
  decision: Decision;
  home: boolean;
}

export interface JuniorsSlide {
  kind: "juniors";
  /** z. B. „14./15.11.2026“ */
  weekend: string;
  results: JuniorResultView[];
  page: number;
  pages: number;
}

export type Slide = FinalScoreSlide | GoalsSlide | TableSlide | JuniorsSlide;

// ---------------------------------------------------------------------------

const ROMAN_SUFFIX = /\s+(I|II|III|IV|V|VI)$/;
const NAME_OVERRIDES: Record<string, string> = {
  // Gegnernamen, die mit der Heuristik unschön werden, hier von Hand kürzen.
  "Traktor Buchberg-Rüdl.": "BUCHBERG-RÜDLINGEN",
  "I. M. Davos-Klosters": "DAVOS-KLOSTERS",
};

/** Kurzname für Gegner: letztes Wort ohne römische Ziffer, z. B. „UHC Löwen Bürglen“ → „BÜRGLEN“. */
export function shortName(name: string): string {
  const override = NAME_OVERRIDES[name];
  if (override) return override;
  const words = name.replace(ROMAN_SUFFIX, "").trim().split(/\s+/);
  const last = words.at(-1) ?? name;
  // „St. Gallen“, „St. Moritz“: Abkürzung davor mitnehmen
  const prev = words.at(-2);
  const result = prev && words.length > 1 && /^(St\.|Ste\.)$/i.test(prev) ? `${prev} ${last}` : last;
  return result.toUpperCase();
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

/** Platzhalter-Abschnitte („0:0“ am Ende bei Kleinfeld) entfernen, wenn der Rest das Resultat schon ergibt. */
function trimPeriods(periods: Score[], total: Score): Score[] {
  const out = [...periods];
  const sum = (ps: Score[]) => ps.reduce((a, p) => ({ home: a.home + p.home, away: a.away + p.away }), { home: 0, away: 0 });
  while (out.length > 1) {
    const last = out.at(-1)!;
    const rest = sum(out.slice(0, -1));
    if (last.home === 0 && last.away === 0 && rest.home === total.home && rest.away === total.away) out.pop();
    else break;
  }
  return out;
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
    own: { name: OWN_SHORT_NAME, logo: g.ownLogo },
    opponent: { name: shortName(opp.name), logo: g.opponentLogo },
    ownScore,
    opponentScore,
    periods: trimPeriods(detail.result.periods, detail.result.score).map((p) => flip(p, side)),
    decision: detail.result.decision,
    date: formatDate(requireDate(detail, listItem)),
    time: detail.time,
    venue: listItem.venue,
    city: listItem.city,
    home: side === "home",
  };
}

/** null, wenn keine Torschützen vorhanden sind (Fallback: keine Tore-Slide). */
export function goalsSlide(g: GameData): GoalsSlide | null {
  const goals = g.summary?.goals ?? [];
  if (goals.length === 0 || goals.every((x) => x.scorer === null)) return null;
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

export const JUNIORS_PER_SLIDE = 8;

export function juniorsSlides(games: GameData[], weekend: { saturday: string; sunday: string }): JuniorsSlide[] {
  const results = games
    .map((g) => {
      const side = ownSide(g.detail, g.listItem);
      const team = ownTeam(g.detail, side);
      const final = finalScoreSlide(g);
      return {
        order: team?.order ?? 99,
        view: {
          category: (team?.label ?? g.listItem.league).toUpperCase(),
          opponent: shortName(side === "home" ? g.detail.away.name : g.detail.home.name),
          ownScore: final.ownScore,
          opponentScore: final.opponentScore,
          decision: final.decision,
          home: side === "home",
        } satisfies JuniorResultView,
      };
    })
    .sort((a, b) => a.order - b.order)
    .map((x) => x.view);
  if (results.length === 0) return [];
  const pages = Math.ceil(results.length / JUNIORS_PER_SLIDE);
  // gleichmässig verteilen statt 8 + 1
  const perPage = Math.ceil(results.length / pages);
  return Array.from({ length: pages }, (_, i) => ({
    kind: "juniors" as const,
    weekend: formatWeekend(weekend.saturday, weekend.sunday),
    results: results.slice(i * perPage, (i + 1) * perPage),
    page: i + 1,
    pages,
  }));
}
