/**
 * Zeigt die Spiele eines Wochenendes live aus der API.
 * npm run weekend                → letztes Wochenende
 * npm run weekend -- 2026-11-15  → Wochenende, das diesen Tag enthält bzw. davor liegt
 */
import { DateTime } from "luxon";
import { CLUB_ID, ZONE, teamConfig } from "../src/config.js";
import { seasonFor } from "../src/dates.js";
import { SwissUnihockeyClient } from "../src/swissunihockey.js";
import { lastWeekend, selectWeekendGames } from "../src/weekend.js";

const now = () => DateTime.now().setZone(ZONE);
const ref = process.argv[2] ? DateTime.fromISO(process.argv[2], { zone: ZONE }).set({ hour: 21 }) : now();
const client = new SwissUnihockeyClient();
const season = seasonFor(ref);

const games = await client.clubGames(CLUB_ID, season, now);
const weekend = lastWeekend(ref);
const sel = selectWeekendGames(games, weekend);
console.log(`Saison ${season}, Wochenende ${weekend.saturday} / ${weekend.sunday}: ${sel.games.length} Spiele mit Schlussresultat`);
if (sel.pending.length) console.log(`  ohne Schlussresultat: ${sel.pending.map((g) => g.id).join(", ")}`);
if (sel.unknownDate.length) console.log(`  unbekanntes Datum: ${sel.unknownDate.map((g) => `${g.id} (${JSON.stringify(g.date)})`).join(", ")}`);

for (const g of sel.games) {
  const d = await client.gameDetail(g.id, now);
  const own = [d.home, d.away].find((t) => t.teamId !== null && teamConfig(t.teamId));
  const label = own?.teamId ? teamConfig(own.teamId)?.label : "?";
  const s = await client.gameSummary(g.id);
  const score = d.result.score ? `${d.result.score.home}:${d.result.score.away}` : "-";
  console.log(`  ${g.id}  ${label?.padEnd(14)} ${d.home.name} ${score} ${d.away.name}${d.result.decision ? ` ${d.result.decision}` : ""}  Tore: ${s.goals.length}`);
}
