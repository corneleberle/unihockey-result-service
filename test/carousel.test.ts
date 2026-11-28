import { describe, expect, it } from "vitest";
import { planCarousel, type HerrenGame, type HerrenTable } from "../src/carousel.js";
import type { FinalScoreSlide, GoalsSlide, JuniorsSlide, TableSlide } from "../src/slides.js";

const final = (id: number, league: string) => ({ kind: "final", gameId: id, league, opponent: { name: `G${id}` } }) as FinalScoreSlide;
const goals = (id: number) => ({ kind: "goals", gameId: id }) as GoalsSlide;
const table = (league: string) => ({ kind: "table", league }) as TableSlide;
const juniors = (page: number) => ({ kind: "juniors", page }) as JuniorsSlide;

const herren = (order: number, ids: number[], league: string, withGoals = true): HerrenGame[] =>
  ids.map((id) => ({ teamOrder: order, final: final(id, league), goals: withGoals ? goals(id) : null }));

const label = (s: { kind: string; gameId?: number; league?: string; page?: number }) =>
  s.kind === "table" ? `table:${s.league}` : s.kind === "juniors" ? `juniors:${s.page}` : `${s.kind}:${s.gameId}`;

describe("planCarousel", () => {
  const tables: HerrenTable[] = [
    { teamOrder: 2, table: table("4L") },
    { teamOrder: 1, table: table("1L") },
  ];

  it("setzt die Tabelle direkt hinter die Spiele des jeweiligen Teams, Junioren am Schluss", () => {
    const plan = planCarousel([...herren(2, [3], "4L"), ...herren(1, [1, 2], "1L")], tables, [juniors(1)]);
    expect(plan.slides.map(label)).toEqual([
      "final:1", "goals:1", "final:2", "goals:2", "table:1L", "final:3", "goals:3", "table:4L", "juniors:1",
    ]);
    expect(plan.dropped).toEqual([]);
  });

  it("lässt bei vollem Wochenende zuerst Tore und Tabelle der 4. Liga weg", () => {
    // 4 Herrenspiele mit Toren (8) + 2 Junioren + 2 Tabellen = 12
    const plan = planCarousel([...herren(1, [1, 2], "1L"), ...herren(2, [3, 4], "4L")], tables, [juniors(1), juniors(2)]);
    expect(plan.slides).toHaveLength(10);
    expect(plan.slides.map(label)).toEqual([
      "final:1", "goals:1", "final:2", "goals:2", "table:1L", "final:3", "final:4", "table:4L", "juniors:1", "juniors:2",
    ]);
    expect(plan.dropped).toEqual(["Tore 4L vs G3", "Tore 4L vs G4"]);
  });

  it("geht bis zu Toren und Tabelle der 1. Liga, Final Scores und Junioren bleiben", () => {
    const plan = planCarousel([...herren(1, [1, 2, 5], "1L"), ...herren(2, [3, 4], "4L")], tables, [juniors(1), juniors(2)]);
    expect(plan.slides.filter((s) => s.kind === "final")).toHaveLength(5);
    expect(plan.slides.filter((s) => s.kind === "juniors")).toHaveLength(2);
    expect(plan.slides.length).toBeLessThanOrEqual(10);
    expect(plan.dropped).toContain("Tabelle 4L");
  });

  it("bricht ab, wenn es auch ohne Tore und Tabellen nicht passt", () => {
    expect(() => planCarousel(herren(1, [1, 2, 3, 4, 5, 6, 7, 8, 9], "1L"), [], [juniors(1), juniors(2)])).toThrow(/mehr als 10/);
  });

  it("liefert ein leeres Karussell ohne Spiele", () => {
    expect(planCarousel([], [], []).slides).toEqual([]);
  });
});
