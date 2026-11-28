import { describe, expect, it } from "vitest";
import { finalScoreSlide, formatDate, formatWeekend, goalsSlide, juniorsSlides, shortName, type GameData } from "../src/slides.js";
import { mapGameDetail, mapGameListPage, mapGameSummary } from "../src/swissunihockey.js";
import { FETCHED_AT, fixture } from "./helpers.js";

const list = (fixture("games-club-35311-2026-all-pages.json") as unknown[]).flatMap((p) => mapGameListPage(p, FETCHED_AT).games);

function game(id: number): GameData {
  return {
    listItem: list.find((g) => g.id === id)!,
    detail: mapGameDetail(id, fixture(`game-${id}.json`), FETCHED_AT),
    summary: mapGameSummary(id, fixture(`game-${id}-summary.json`)),
    ownLogo: "own",
    opponentLogo: "opp",
  };
}

describe("shortName", () => {
  it.each([
    ["UHC Löwen Bürglen", "BÜRGLEN"],
    ["UHC Naters-Brig", "NATERS-BRIG"],
    ["UHC Jonschwil Vipers", "VIPERS"],
    ["WASA St. Gallen II", "ST. GALLEN"],
    ["UHCevi Gossau II", "GOSSAU"],
    ["unihockey erlen I", "ERLEN"],
    ["Traktor Buchberg-Rüdl.", "BUCHBERG-RÜDLINGEN"],
  ])("%s → %s", (name, expected) => {
    expect(shortName(name)).toBe(expected);
  });
});

describe("formatDate / formatWeekend", () => {
  it("formatiert mit Wochentag", () => {
    expect(formatDate("2026-11-08")).toBe("SO 08.11.2026");
    expect(formatDate("2026-10-10")).toBe("SA 10.10.2026");
  });
  it("kürzt den Monat, wenn Sa und So im gleichen Monat liegen", () => {
    expect(formatWeekend("2026-11-14", "2026-11-15")).toBe("14./15.11.2026");
    expect(formatWeekend("2026-10-31", "2026-11-01")).toBe("31.10./01.11.2026");
  });
});

describe("finalScoreSlide", () => {
  it("stellt die Penguins zuerst, auch auswärts (Referenz 7–6 gegen Bürglen)", () => {
    const s = finalScoreSlide(game(1104022));
    expect(s).toMatchObject({
      league: "HERREN 1. LIGA",
      own: { name: "PENGUINS", logo: "own" },
      opponent: { name: "BÜRGLEN", logo: "opp" },
      ownScore: 7,
      opponentScore: 6,
      date: "SO 08.11.2026",
      time: "12:40",
      venue: "AL arena",
      city: "Gossau ZH",
      home: false,
      decision: null,
    });
  });

  it("entfernt den leeren dritten Abschnitt bei Kleinfeld und dreht die Drittel", () => {
    expect(finalScoreSlide(game(1104022)).periods).toEqual([
      [3, 1],
      [4, 5],
    ]);
  });

  it("behält echte Abschnitte und Verlängerung im Cup", () => {
    const s = finalScoreSlide(game(1096189));
    expect(s.league).toBe("MOBILIAR LIGACUP");
    expect(s).toMatchObject({ ownScore: 9, opponentScore: 10, decision: "n.V." });
    expect(s.periods).toHaveLength(4);
  });

  it("erkennt das zweite Herrenteam", () => {
    expect(finalScoreSlide(game(1106012))).toMatchObject({ league: "HERREN 4. LIGA", home: true, ownScore: 4, opponentScore: 2 });
  });
});

describe("goalsSlide", () => {
  it("rechnet Zwischenstände aus Penguins-Sicht und markiert eigene Tore", () => {
    const s = goalsSlide(game(1104022))!;
    expect(s.goals[0]).toEqual({ minute: 9, ownScore: 1, opponentScore: 0, scorer: "Y. Thaddey", assist: null, own: true });
    expect(s.goals[1]).toMatchObject({ ownScore: 1, opponentScore: 1, own: false });
    expect(s.goals.filter((g) => g.own)).toHaveLength(7);
  });

  it("liefert null ohne Torschützen", () => {
    expect(goalsSlide({ ...game(1104022), summary: { id: 1, goals: [], penalties: null } })).toBeNull();
  });
});

describe("juniorsSlides", () => {
  const junior = (n: number): GameData[] =>
    Array.from({ length: n }, (_, i) => {
      const g = game(1104022);
      return { ...g, detail: { ...g.detail, id: i, away: { ...g.detail.away, teamId: 432151 } } };
    });

  it("verteilt mehr als 8 Spiele gleichmässig auf zwei Slides", () => {
    const slides = juniorsSlides(junior(9), { saturday: "2026-11-14", sunday: "2026-11-15" });
    expect(slides.map((s) => s.results.length)).toEqual([5, 4]);
    expect(slides[0]).toMatchObject({ page: 1, pages: 2, weekend: "14./15.11.2026" });
    expect(slides[0]!.results[0]).toMatchObject({ category: "JUNIOREN D", opponent: "BÜRGLEN", ownScore: 7, opponentScore: 6 });
  });

  it("enthält keine Spielernamen", () => {
    const [slide] = juniorsSlides(junior(1), { saturday: "2026-11-14", sunday: "2026-11-15" });
    expect(JSON.stringify(slide)).not.toMatch(/Thaddey|Peterer|Signer/);
  });

  it("liefert keine Slide ohne Spiele", () => {
    expect(juniorsSlides([], { saturday: "2026-11-14", sunday: "2026-11-15" })).toEqual([]);
  });
});
