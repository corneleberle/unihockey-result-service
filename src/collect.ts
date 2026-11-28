import { DateTime } from "luxon";
import { ASSETS } from "./assets.js";
import { planCarousel, type CarouselPlan, type HerrenGame, type HerrenTable } from "./carousel.js";
import { CLUB_ID, ZONE } from "./config.js";
import { seasonFor } from "./dates.js";
import {
  finalScoreSlide,
  goalsSlide,
  juniorsSlides,
  leagueLabel,
  ownSide,
  ownTeam,
  tableSlide,
  type GameData,
} from "./slides.js";
import type { SwissUnihockeyClient } from "./swissunihockey.js";
import { lastWeekend, selectWeekendGames, type Weekend } from "./weekend.js";

/** Lädt ein Logo und gibt es als Data-URI zurück (null, wenn nicht verfügbar). */
export type LogoLoader = (url: string | null) => Promise<string | null>;

export interface CollectedCarousel extends CarouselPlan {
  weekend: Weekend;
  gameIds: number[];
  /** Auffälligkeiten für die Freigabe-Vorschau (laufende Spiele, unbekannte Daten, unvollständige Tore). */
  warnings: string[];
}

/**
 * Lädt alle Daten für das Wochenende von `ref` und plant das Karussell.
 * Keine Spiele → leeres Karussell (der Job beendet sich dann ohne Post).
 */
export interface CollectOptions {
  /** Abrufzeitpunkt für relative Daten („heute“). Default: jetzt. In Tests fix setzen. */
  fetchedAt?: () => DateTime;
  /** Welche dieser Spiele wurden schon gepostet? (Idempotenz: werden nicht nochmals aufgenommen) */
  isPosted?: (gameIds: number[]) => Promise<Set<number>>;
}

export async function collectCarousel(
  client: SwissUnihockeyClient,
  ref: DateTime,
  loadLogo: LogoLoader,
  options: CollectOptions = {},
): Promise<CollectedCarousel> {
  // Relative Daten („heute“) beziehen sich auf den tatsächlichen Abrufzeitpunkt, nicht auf `ref`.
  const fetchedAt = options.fetchedAt ?? (() => DateTime.now().setZone(ZONE));
  const season = seasonFor(ref);
  const weekend = lastWeekend(ref);
  const warnings: string[] = [];

  const list = await client.clubGames(CLUB_ID, season, fetchedAt);
  const sel = selectWeekendGames(list, weekend);
  for (const g of sel.pending) warnings.push(`Spiel ${g.id} (${g.league}, ${g.home} – ${g.away}) ohne Schlussresultat`);
  for (const g of sel.unknownDate) warnings.push(`Spiel ${g.id}: unbekannte Datumsangabe ${JSON.stringify(g.date)}`);

  const ownLogo = ASSETS.penguinsLogo();
  const herren: HerrenGame[] = [];
  const juniors: GameData[] = [];
  const tableTeams = new Map<number, { order: number; league: string; group: string | null }>();

  const exclude = options.isPosted ? await options.isPosted(sel.games.map((g) => g.id)) : new Set<number>();
  const skipped = sel.games.filter((g) => exclude.has(g.id));
  if (skipped.length) warnings.push(`Bereits gepostet, übersprungen: ${skipped.map((g) => g.id).join(", ")}`);

  for (const listItem of sel.games.filter((g) => !exclude.has(g.id))) {
    const detail = await client.gameDetail(listItem.id, fetchedAt);
    if (!detail.result.final) {
      warnings.push(`Spiel ${detail.id}: Liste zeigt Schlussresultat, Detail nicht – übersprungen`);
      continue;
    }
    const side = ownSide(detail, listItem);
    const team = ownTeam(detail, side);
    if (!team) {
      warnings.push(`Spiel ${detail.id}: Team ${detail[side].teamId} nicht in config.ts – übersprungen`);
      continue;
    }
    const opponent = side === "home" ? detail.away : detail.home;

    if (team.category === "junioren") {
      juniors.push({ listItem, detail, ownLogo, opponentLogo: null });
      continue;
    }

    const summary = await client.gameSummary(detail.id);
    const data: GameData = { listItem, detail, summary, ownLogo, opponentLogo: await loadLogo(opponent.logoUrl) };
    const goals = goalsSlide(data);
    if (!goals && summary.goals.length > 0) {
      const score = detail.result.score!;
      warnings.push(
        `Spiel ${detail.id}: Torliste unvollständig (${summary.goals.length} Tore, Resultat ${score.home}:${score.away}) – Tore-Slide weggelassen`,
      );
    }
    herren.push({ teamOrder: team.order, final: finalScoreSlide(data), goals });
    // Cup-Spiele haben keine Tabelle
    if (!/cup/i.test(listItem.league)) {
      tableTeams.set(team.teamId, { order: team.order, league: leagueLabel(team, listItem.league), group: listItem.group });
    }
  }

  const tables: HerrenTable[] = [];
  for (const [teamId, info] of tableTeams) {
    const ranking = await client.ranking(teamId, season);
    const logos = new Map(await Promise.all(ranking.rows.map(async (r) => [r.teamId, await loadLogo(r.logoUrl)] as const)));
    // eigenes Team mit Vereinslogo aus den Assets
    logos.set(teamId, ownLogo);
    tables.push({ teamOrder: info.order, table: tableSlide(ranking, teamId, info.league, info.group, logos) });
  }

  const plan = planCarousel(herren, tables, juniorsSlides(juniors, weekend));
  return {
    ...plan,
    weekend,
    gameIds: [...herren.map((h) => h.final.gameId), ...juniors.map((j) => j.detail.id)],
    warnings,
  };
}
