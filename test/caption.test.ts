import { describe, expect, it } from "vitest";
import { buildCaption } from "../src/caption.js";
import type { FinalScoreSlide, JuniorsSlide } from "../src/slides.js";

describe("buildCaption", () => {
  it("fasst die Resultate pro Team aus Penguins-Sicht zusammen", () => {
    const final = (ownScore: number, opponentScore: number, opponent: string, decision: "n.V." | null = null) =>
      ({ kind: "final", league: "HERREN 1. LIGA", ownScore, opponentScore, opponent: { name: opponent }, decision }) as FinalScoreSlide;
    const juniors = {
      kind: "juniors",
      sections: [
        {
          category: "JUNIOREN E",
          games: [
            { home: "UHC F.P. Niederwil", away: "Red Lions Frauenfeld III", homeScore: 1, awayScore: 9, decision: null, ownSide: "home" },
            { home: "UHC Mettlen United", away: "UHC F.P. Niederwil", homeScore: 4, awayScore: 4, decision: null, ownSide: "away" },
          ],
        },
      ],
    } as JuniorsSlide;
    expect(buildCaption([final(7, 6, "UHC Löwen Bürglen"), final(9, 10, "UHC Naters-Brig", "n.V."), juniors], "07./08.11.2026")).toBe(
      [
        "Resultate vom Wochenende 07./08.11.2026 🐧",
        "🏒 HERREN 1. LIGA\n✅ 7:6 gegen UHC Löwen Bürglen\n❌ 9:10 n.V. gegen UHC Naters-Brig",
        "🏒 JUNIOREN E\n❌ 1:9 gegen Red Lions Frauenfeld III\n➖ 4:4 gegen UHC Mettlen United",
        "#unihockey #floorball #flyingpenguins #niederwil #swissunihockey",
      ].join("\n\n"),
    );
  });
});
