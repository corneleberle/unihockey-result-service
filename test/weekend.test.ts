import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { mapGameListPage } from "../src/swissunihockey.js";
import { isPublishHour, lastWeekend, scheduledPost, selectWeekendGames, upcomingWeekend } from "../src/weekend.js";
import { FETCHED_AT, fixture, zurich } from "./helpers.js";

const allGames = (fixture("games-club-35311-2026-all-pages.json") as unknown[]).flatMap(
  (page) => mapGameListPage(page, FETCHED_AT).games,
);

describe("lastWeekend", () => {
  it("nimmt am Sonntag das laufende Wochenende", () => {
    expect(lastWeekend(zurich("2026-11-15T20:00"))).toEqual({ saturday: "2026-11-14", sunday: "2026-11-15" });
  });

  it("nimmt unter der Woche und am Samstag das letzte vollständige Wochenende", () => {
    expect(lastWeekend(zurich("2026-11-18T09:00"))).toEqual({ saturday: "2026-11-14", sunday: "2026-11-15" });
    expect(lastWeekend(zurich("2026-11-21T22:00"))).toEqual({ saturday: "2026-11-14", sunday: "2026-11-15" });
  });

  it("rechnet in Europe/Zurich, nicht in UTC", () => {
    // Sonntag 00:30 in Zürich = Samstag 23:30 UTC
    expect(lastWeekend(zurich("2026-11-22T00:30").toUTC())).toEqual({ saturday: "2026-11-21", sunday: "2026-11-22" });
  });
});

describe("selectWeekendGames", () => {
  it("findet alle 9 Spiele vom 14./15.11.2026", () => {
    const sel = selectWeekendGames(allGames, { saturday: "2026-11-14", sunday: "2026-11-15" });
    expect(sel.games.map((g) => g.id)).toEqual([
      1116214, 1116216, 1118217, 1107747, 1119181, 1107749, 1106012, 1119184, 1106015,
    ]);
    expect(sel.pending).toEqual([]);
  });

  it("nimmt nur Spiele mit Schlussresultat, laufende und künftige kommen in pending", () => {
    const sel = selectWeekendGames(allGames, { saturday: "2026-11-28", sunday: "2026-11-29" });
    // „heute“ (28.11.) beendet 4:8, „heute“ 17:15 noch ohne Resultat, Sonntag noch nicht gespielt
    expect(sel.games.map((g) => g.id)).toEqual([1119196]);
    expect(sel.pending.map((g) => g.id)).toEqual([1119199, 1104028, 1107756, 1107758, 1104031]);
  });

  it("liefert ein leeres Ergebnis an spielfreien Wochenenden", () => {
    const sel = selectWeekendGames(allGames, { saturday: "2026-12-26", sunday: "2026-12-27" });
    expect(sel.games).toEqual([]);
  });

  it("findet keine Spiele mit unbekanntem Datum in den Fixtures", () => {
    expect(selectWeekendGames(allGames, { saturday: "2026-11-14", sunday: "2026-11-15" }).unknownDate).toEqual([]);
  });
});

describe("isPublishHour", () => {
  const utc = (iso: string) => DateTime.fromISO(iso, { zone: "UTC" });

  it("trifft Sonntag 20 Uhr Zürich im Winter (19 UTC) und im Sommer (18 UTC)", () => {
    expect(isPublishHour(utc("2026-11-29T19:05"))).toBe(true);
    expect(isPublishHour(utc("2026-11-29T18:05"))).toBe(false);
    // 28.03.2027: Tag der Zeitumstellung, ab dann CEST
    expect(isPublishHour(utc("2027-03-28T18:05"))).toBe(true);
    expect(isPublishHour(utc("2027-03-28T19:05"))).toBe(false);
  });

  it("feuert nur am Sonntag", () => {
    expect(isPublishHour(zurich("2026-11-28T20:00"))).toBe(false);
  });
});

describe("upcomingWeekend", () => {
  it("nimmt am Samstag und Sonntag das laufende Wochenende", () => {
    expect(upcomingWeekend(zurich("2026-11-28T08:00"))).toEqual({ saturday: "2026-11-28", sunday: "2026-11-29" });
    expect(upcomingWeekend(zurich("2026-11-29T08:00"))).toEqual({ saturday: "2026-11-28", sunday: "2026-11-29" });
  });
  it("nimmt unter der Woche das nächste Wochenende", () => {
    expect(upcomingWeekend(zurich("2026-11-30T10:00"))).toEqual({ saturday: "2026-12-05", sunday: "2026-12-06" });
    expect(upcomingWeekend(zurich("2026-12-04T23:00"))).toEqual({ saturday: "2026-12-05", sunday: "2026-12-06" });
  });
});

describe("scheduledPost", () => {
  const utc = (iso: string) => DateTime.fromISO(iso, { zone: "UTC" });
  it("Samstag 08:00 Zürich → Vorschau (Winter 07 UTC, Sommer 06 UTC)", () => {
    expect(scheduledPost(utc("2026-11-28T07:05"))).toBe("preview");
    expect(scheduledPost(utc("2026-11-28T06:05"))).toBeNull();
    expect(scheduledPost(utc("2027-04-03T06:05"))).toBe("preview");
  });
  it("Sonntag 20:00 Zürich → Resultate", () => {
    expect(scheduledPost(utc("2026-11-29T19:05"))).toBe("results");
    expect(scheduledPost(utc("2026-11-29T18:05"))).toBeNull();
  });
  it("sonst nichts", () => {
    expect(scheduledPost(zurich("2026-11-25T08:00"))).toBeNull();
  });
});
