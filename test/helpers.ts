import { readFileSync } from "node:fs";
import { DateTime } from "luxon";
import { ZONE } from "../src/config.js";

export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));
}

/** Die Fixtures wurden am Samstag, 28.11.2026 nachmittags abgerufen („heute“ = 28.11.2026). */
export const FETCHED_AT = DateTime.fromISO("2026-11-28T16:20", { zone: ZONE });

export const zurich = (iso: string) => DateTime.fromISO(iso, { zone: ZONE });
