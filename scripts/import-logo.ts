/**
 * Sponsorenlogo als Startdaten importieren: Rand (weiss oder transparent) wegschneiden, Transparenz behalten,
 * auf max. 1200 px Breite begrenzen, als PNG nach assets/sponsors/<id>.png schreiben.
 * npm run import-logo -- <datei.png|jpg> <id> [schwelle]
 * schwelle (0–255, Default 235): Pixel heller als das gelten als Rand. Bei grauem Rand tiefer setzen, z. B. 200.
 *
 * Im Betrieb werden Sponsoren über /admin gepflegt (gleiche Aufbereitung, src/logo.ts). Dieses Script ist nur für
 * die Startdaten (config.ts SPONSORS) und lokale Vorschauen nötig.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { prepareLogo } from "../src/logo.js";

const [input, id, thresholdArg] = process.argv.slice(2);
if (!input || !id || !/^[a-z0-9-]+$/.test(id)) throw new Error("Aufruf: npm run import-logo -- <datei> <id-in-kleinbuchstaben>");
const logo = await prepareLogo(readFileSync(input), Number(thresholdArg ?? 235));
writeFileSync(new URL(`../assets/sponsors/${id}.png`, import.meta.url), logo.png);
console.log(`${id}: ${logo.width}x${logo.height}, Verhältnis ${(logo.width / logo.height).toFixed(2)}`);
