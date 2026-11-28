import { DateTime } from "luxon";
import { ZONE } from "./config.js";

/**
 * Datumsangabe aus der API. Swiss Unihockey liefert teils relative Angaben („heute“),
 * die relativ zum Abrufzeitpunkt in Europe/Zurich aufgelöst werden müssen.
 */
export type ParsedDate =
  | { kind: "date"; date: string } // ISO yyyy-MM-dd
  | { kind: "cancelled" }
  | { kind: "unknown"; text: string };

const RELATIVE_DAYS: Record<string, number> = {
  vorgestern: -2,
  gestern: -1,
  heute: 0,
  morgen: 1,
  übermorgen: 2,
};

const CANCELLED = new Set(["abgesagt", "verschoben", "forfait"]);

/** @param fetchedAt Zeitpunkt des API-Abrufs; relative Angaben beziehen sich darauf. */
export function parseApiDate(text: string | undefined, fetchedAt: DateTime): ParsedDate {
  const raw = (text ?? "").trim();
  const lower = raw.toLowerCase();

  const absolute = DateTime.fromFormat(raw, "dd.MM.yyyy", { zone: ZONE });
  if (absolute.isValid) return { kind: "date", date: absolute.toISODate()! };

  const offset = RELATIVE_DAYS[lower];
  if (offset !== undefined) {
    return { kind: "date", date: fetchedAt.setZone(ZONE).plus({ days: offset }).toISODate()! };
  }

  if (CANCELLED.has(lower)) return { kind: "cancelled" };
  return { kind: "unknown", text: raw };
}

/** Saison-Nummer der API: 2026 = Saison 2026/27. Neue Saison ab 1. Mai. */
export function seasonFor(now: DateTime): number {
  const local = now.setZone(ZONE);
  return local.month >= 5 ? local.year : local.year - 1;
}
