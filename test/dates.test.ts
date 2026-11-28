import { describe, expect, it } from "vitest";
import { parseApiDate, seasonFor } from "../src/dates.js";
import { zurich } from "./helpers.js";

describe("parseApiDate", () => {
  const sundayEvening = zurich("2026-11-29T20:00");

  it("liest absolute Daten", () => {
    expect(parseApiDate("08.11.2026", sundayEvening)).toEqual({ kind: "date", date: "2026-11-08" });
  });

  it("löst relative Angaben gegen den Abrufzeitpunkt auf", () => {
    expect(parseApiDate("heute", sundayEvening)).toEqual({ kind: "date", date: "2026-11-29" });
    expect(parseApiDate("gestern", sundayEvening)).toEqual({ kind: "date", date: "2026-11-28" });
    expect(parseApiDate("Morgen", sundayEvening)).toEqual({ kind: "date", date: "2026-11-30" });
  });

  it("rechnet relative Angaben in Europe/Zurich, auch wenn der Zeitpunkt in UTC kommt", () => {
    // 23:30 UTC am Samstag ist in Zürich schon Sonntag
    const utc = zurich("2026-11-29T00:30").toUTC();
    expect(parseApiDate("heute", utc)).toEqual({ kind: "date", date: "2026-11-29" });
  });

  it("erkennt abgesagte und unbekannte Angaben", () => {
    expect(parseApiDate("Abgesagt", sundayEvening)).toEqual({ kind: "cancelled" });
    expect(parseApiDate("Samstag", sundayEvening)).toEqual({ kind: "unknown", text: "Samstag" });
    expect(parseApiDate(undefined, sundayEvening)).toEqual({ kind: "unknown", text: "" });
  });
});

describe("seasonFor", () => {
  it("wechselt die Saison am 1. Mai", () => {
    expect(seasonFor(zurich("2026-11-28T12:00"))).toBe(2026);
    expect(seasonFor(zurich("2027-04-30T12:00"))).toBe(2026);
    expect(seasonFor(zurich("2027-05-01T12:00"))).toBe(2027);
  });
});
