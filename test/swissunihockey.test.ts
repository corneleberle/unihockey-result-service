import { describe, expect, it } from "vitest";
import {
  mapClubTeams,
  mapGameDetail,
  mapGameListPage,
  mapGameSummary,
  mapRanking,
  parseGoals,
  parseResult,
  SwissUnihockeyClient,
} from "../src/swissunihockey.js";
import { FETCHED_AT, fixture } from "./helpers.js";

describe("parseResult", () => {
  it("liest Schlussresultat mit Dritteln", () => {
    expect(parseResult(["6:7", "(1:3, 5:4, 0:0)"])).toEqual({
      final: true,
      score: { home: 6, away: 7 },
      periods: [
        { home: 1, away: 3 },
        { home: 5, away: 4 },
        { home: 0, away: 0 },
      ],
      decision: null,
    });
  });

  it("erkennt Verlängerung und Penaltyschiessen", () => {
    expect(parseResult(["10:9", "(1:2, 2:3, 4:3, 3:1)", "n.V."]).decision).toBe("n.V.");
    expect(parseResult(["10:9", "n.V."]).decision).toBe("n.V.");
    expect(parseResult(["5:4", "n.P."]).decision).toBe("n.P.");
  });

  it("behandelt laufende, offene und abgesagte Spiele als nicht final", () => {
    expect(parseResult(["0:0*", "(6:1, 0:0, 0:0)"]).final).toBe(false);
    expect(parseResult([""]).final).toBe(false);
    expect(parseResult(["-:-"]).final).toBe(false);
    expect(parseResult([]).final).toBe(false);
  });
});

describe("mapClubTeams", () => {
  it("liest alle 8 Teams", () => {
    const teams = mapClubTeams(fixture("teams-club-35311-2026.json"));
    expect(teams).toHaveLength(8);
    expect(teams[0]).toEqual({ teamId: 429450, name: "Herren KF 1. Liga" });
  });
});

describe("mapGameListPage", () => {
  const pages = fixture("games-club-35311-2026-all-pages.json") as unknown[];
  const games = pages.flatMap((p) => mapGameListPage(p, FETCHED_AT).games);

  it("liest alle Seiten ohne Fehler", () => {
    expect(games.length).toBeGreaterThan(130);
    expect(new Set(games.map((g) => g.id)).size).toBe(games.length);
  });

  it("mappt das Referenzspiel", () => {
    expect(games.find((g) => g.id === 1104022)).toEqual({
      id: 1104022,
      date: { kind: "date", date: "2026-11-08" },
      time: "12:40",
      venue: "AL arena",
      city: "Gossau ZH",
      league: "Herren Aktive KF 1. Liga",
      group: "Gruppe 2",
      home: "UHC Löwen Bürglen",
      away: "UHC F.P. Niederwil",
      clubSide: "away",
      result: { final: true, score: { home: 6, away: 7 }, periods: [], decision: null },
    });
  });

  it("normalisiert doppelte Leerzeichen in Liganamen", () => {
    expect(games.find((g) => g.id === 1107747)?.league).toBe("Junioren B Regional");
  });

  it("erkennt relative Daten, Abgesagt und n.V.", () => {
    expect(games.find((g) => g.id === 1119196)?.date).toEqual({ kind: "date", date: "2026-11-28" });
    expect(games.find((g) => g.id === 1118211)?.date).toEqual({ kind: "cancelled" });
    expect(games.find((g) => g.id === 1096189)?.result.decision).toBe("n.V.");
  });

  it("markiert in jedem Spiel die Club-Seite", () => {
    expect(games.every((g) => g.clubSide !== null)).toBe(true);
  });

  it("liefert die nächste Seite bzw. null auf der letzten", () => {
    expect(mapGameListPage(pages[0], FETCHED_AT).nextPage).toBe(2);
    expect(mapGameListPage(pages.at(-1), FETCHED_AT).nextPage).toBeNull();
  });
});

describe("mapGameDetail", () => {
  it("mappt das Referenzspiel inkl. Logos und Team-IDs", () => {
    const d = mapGameDetail(1104022, fixture("game-1104022.json"), FETCHED_AT);
    expect(d.home).toEqual({
      teamId: 428635,
      name: "UHC Löwen Bürglen",
      logoUrl: expect.stringMatching(/^https:\/\/swissunihockeysa\.blob\.core\.windows\.net\/clublogos\/.+\.png$/),
    });
    expect(d.away.teamId).toBe(429450);
    expect(d.date).toEqual({ kind: "date", date: "2026-11-08" });
    expect(d.time).toBe("12:40");
    expect(d.location).toBe("AL arena Gossau ZH");
    expect(d.subtitle).toBe("Herren KF 1. Liga Gruppe 2 Runde 3 2026/27");
    expect(d.result.score).toEqual({ home: 6, away: 7 });
    expect(d.result.periods).toHaveLength(3);
  });

  it("mappt Cup-Spiel mit Verlängerung", () => {
    const d = mapGameDetail(1096189, fixture("game-1096189.json"), FETCHED_AT);
    expect(d.result).toMatchObject({ final: true, score: { home: 10, away: 9 }, decision: "n.V." });
    expect(d.result.periods).toHaveLength(4);
  });

  it("erkennt laufende Spiele („0:0*“) als nicht final", () => {
    const d = mapGameDetail(1119199, fixture("game-1119199-live.json"), FETCHED_AT);
    expect(d.result.final).toBe(false);
    expect(d.date).toEqual({ kind: "date", date: "2026-11-28" });
  });

  it("verkraftet fehlende Logos (Zelle null)", () => {
    const json = structuredClone(fixture("game-1104022.json")) as {
      data: { regions: { rows: { cells: unknown[] }[] }[] };
    };
    json.data.regions[0]!.rows[0]!.cells[0] = null;
    expect(mapGameDetail(1104022, json, FETCHED_AT).home.logoUrl).toBeNull();
  });

  it("findet das zweite Herrenteam über die Team-ID", () => {
    expect(mapGameDetail(1106012, fixture("game-1106012.json"), FETCHED_AT).home.teamId).toBe(2127);
  });
});

describe("parseGoals / mapGameSummary", () => {
  it("liest alle 13 Tore des Referenzspiels mit Assists und Seite", () => {
    const { goals } = mapGameSummary(1104022, fixture("game-1104022-summary.json"));
    expect(goals).toHaveLength(13);
    expect(goals[0]).toEqual({ minute: 9, scorer: "Y. Thaddey", assist: null, score: { home: 0, away: 1 }, side: "away" });
    expect(goals[3]).toEqual({
      minute: 20,
      scorer: "G. Peterer",
      assist: "N. Signer",
      score: { home: 1, away: 3 },
      side: "away",
    });
    expect(goals[1]?.side).toBe("home");
    expect(goals.at(-1)).toMatchObject({ minute: 40, scorer: "S. Signer", score: { home: 6, away: 7 } });
  });

  it("setzt unbekannte Schützen auf null und liest Strafen", () => {
    const s = mapGameSummary(1106012, fixture("game-1106012-summary.json"));
    expect(s.goals).toHaveLength(6);
    expect(s.goals[1]).toMatchObject({ minute: 15, scorer: null, side: "away" });
    expect(s.penalties).toBe("Strafen: 1mal 2 Minuten gegen UHC Jonschwil Vipers.");
  });

  it("liefert leere Liste ohne Torschützen (Junioren D)", () => {
    expect(mapGameSummary(1119181, fixture("game-1119181-summary.json")).goals).toEqual([]);
  });

  it("liest Tore in der Verlängerung", () => {
    const { goals } = mapGameSummary(1096189, fixture("game-1096189-summary.json"));
    expect(goals).toHaveLength(19);
    expect(goals.at(-1)).toMatchObject({ minute: 63, scorer: "F. Biffiger", assist: "D. Gorsatt", side: "home" });
  });

  it("verkraftet Namen mit Bindestrich und Umlauten", () => {
    expect(parseGoals("Tore: 3. A. Müller-Lüthi (B. von Känel) 1:0.")[0]).toMatchObject({
      scorer: "A. Müller-Lüthi",
      assist: "B. von Känel",
    });
  });
});

describe("mapRanking", () => {
  it("liest die Tabelle der Herren 1. Liga", () => {
    const r = mapRanking(fixture("rankings-team-429450-2026.json"));
    expect(r.title).toBe("Tabelle Herren KF 1. Liga Gruppe 2 2026/27 per 28.11.2026");
    expect(r.rows).toHaveLength(10);
    expect(r.rows.find((x) => x.teamId === 429450)).toEqual({
      rank: 6,
      teamId: 429450,
      name: "UHC F.P. Niederwil",
      logoUrl: expect.stringContaining("clublogos"),
      games: 6,
      wins: 2,
      overtimeWins: 0,
      draws: 1,
      losses: 3,
      goalsFor: 37,
      goalsAgainst: 48,
      points: 5,
    });
  });

  it("bricht bei unerwarteten Spalten ab statt falsche Zahlen zu liefern", () => {
    const json = structuredClone(fixture("rankings-team-429450-2026.json")) as {
      data: { headers: { text: string }[] };
    };
    json.data.headers[3]!.text = "Spiele";
    expect(() => mapRanking(json)).toThrow(/Unerwartete Tabellenspalten/);
  });
});

describe("SwissUnihockeyClient", () => {
  it("lädt alle Seiten ab Seite 1 bis zur letzten", async () => {
    const pages = fixture("games-club-35311-2026-all-pages.json") as unknown[];
    const urls: string[] = [];
    const client = new SwissUnihockeyClient(async (url) => {
      urls.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      return pages[page - 1];
    });
    const games = await client.clubGames(35311, 2026, () => FETCHED_AT);
    expect(urls).toHaveLength(pages.length);
    expect(urls[0]).toBe("https://wc.swissunihockey.ch/games?mode=club&club_id=35311&season=2026&page=1");
    expect(games.length).toBeGreaterThan(130);
  });

  it("bricht bei unerwarteter Antwort mit Zod-Fehler ab", async () => {
    const client = new SwissUnihockeyClient(async () => ({ error: "Endpoint nicht erlaubt" }));
    await expect(client.ranking(429450, 2026)).rejects.toThrow();
  });
});
