import type { FinalScoreSlide, GoalsSlide, JuniorsSlide, Slide, TableSlide } from "./slides.js";

export const MAX_SLIDES = 10;

export interface HerrenGame {
  /** Reihenfolge des Teams (config.ts), 1 = Herren 1. Liga */
  teamOrder: number;
  final: FinalScoreSlide;
  goals: GoalsSlide | null;
}

export interface HerrenTable {
  teamOrder: number;
  table: TableSlide;
}

export interface CarouselPlan {
  slides: Slide[];
  /** Was wegen des Limits weggelassen wurde, für die Freigabe-Vorschau. */
  dropped: string[];
}

/**
 * Reihenfolge (CLAUDE.md, Karussell-Struktur): Herren-Spiele nach Team (je Final Score + Tore),
 * dann Junioren-Slides, dann Tabellen. Bei mehr als 10 Bildern wird pro Team, beginnend beim
 * hintersten, zuerst die Tore-Slides und dann die Tabelle weggelassen.
 * Final-Score-Slides und Junioren-Slides fallen nie weg.
 */
export function planCarousel(games: HerrenGame[], tables: HerrenTable[], juniors: JuniorsSlide[]): CarouselPlan {
  const teamOrders = [...new Set([...games.map((g) => g.teamOrder), ...tables.map((t) => t.teamOrder)])].sort((a, b) => a - b);
  const withoutGoals = new Set<number>();
  const withoutTable = new Set<number>();
  const dropped: string[] = [];

  const build = (): Slide[] => {
    const sortedGames = [...games].sort((a, b) => a.teamOrder - b.teamOrder);
    const slides: Slide[] = [];
    for (const g of sortedGames) {
      slides.push(g.final);
      if (g.goals && !withoutGoals.has(g.teamOrder)) slides.push(g.goals);
    }
    slides.push(...juniors);
    for (const t of [...tables].sort((a, b) => a.teamOrder - b.teamOrder)) {
      if (!withoutTable.has(t.teamOrder)) slides.push(t.table);
    }
    return slides;
  };

  let slides = build();
  for (const order of [...teamOrders].reverse()) {
    if (slides.length <= MAX_SLIDES) break;
    const goalSlides = games.filter((g) => g.teamOrder === order && g.goals);
    if (goalSlides.length) {
      withoutGoals.add(order);
      dropped.push(...goalSlides.map((g) => `Tore ${g.final.league} vs ${g.final.opponent.name}`));
      slides = build();
    }
    if (slides.length <= MAX_SLIDES) break;
    const table = tables.find((t) => t.teamOrder === order);
    if (table) {
      withoutTable.add(order);
      dropped.push(`Tabelle ${table.table.league}`);
      slides = build();
    }
  }
  if (slides.length > MAX_SLIDES) {
    throw new Error(`Karussell hat ${slides.length} Bilder, auch ohne Tore und Tabellen mehr als ${MAX_SLIDES}`);
  }
  return { slides, dropped };
}
