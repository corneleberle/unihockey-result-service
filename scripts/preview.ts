/**
 * Rendert Slides nach out/.
 * npm run preview                     → Beispiel-Slides aus fixtures/ (Logos werden geladen und in out/.cache gecacht)
 * npm run preview -- --live           → ganzes Karussell für das letzte Wochenende aus der Live-API
 * npm run preview -- --live 2026-11-15 → ganzes Karussell für das Wochenende dieses Datums
 * npm run preview -- --simple [yyyy-MM-dd] → Weekend-Vorschau + Resultate (einfacher Modus) eines Wochenendes, Live-API
 * Option --png rendert PNG statt JPEG (schneller beim Iterieren).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import { TEAMS, ZONE } from "../src/config.js";
import { collectCarousel, type LogoLoader } from "../src/collect.js";
import { renderJpeg, renderPng } from "../src/render.js";
import { slideElement, slideSize, type AnySlide } from "../src/templates/index.js";
import { collectWeekendGames, previewSlides, resultsSlides } from "../src/weekend-posts.js";
import { sponsorAt } from "../src/sponsors.js";
import { lastWeekend } from "../src/weekend.js";
import {
  finalScoreSlide,
  goalsSlide,
  juniorsSlides,
  tableSlide,
  type GameData,
  type Slide,
} from "../src/slides.js";
import { mapGameDetail, mapGameListPage, mapGameSummary, mapRanking, SwissUnihockeyClient } from "../src/swissunihockey.js";
import { ASSETS, toDataUri } from "../src/assets.js";

const args = process.argv.slice(2);
const png = args.includes("--png");
const live = args.includes("--live");
const simple = args.includes("--simple");
const dateArg = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));

const outDir = new URL("../out/", import.meta.url);
const cacheDir = new URL("../out/.cache/", import.meta.url);
mkdirSync(cacheDir, { recursive: true });

/** Logos laden, auf Platte cachen. */
const loadLogo: LogoLoader = async (url) => {
  if (!url) return null;
  const file = new URL(createHash("sha1").update(url).digest("hex") + ".png", cacheDir);
  if (!existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) return null;
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return toDataUri(readFileSync(file), "image/png");
};

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));
const teamIdFor = (league: string) => TEAMS.find((t) => league.startsWith(t.label))?.teamId ?? null;
const FETCHED_AT = DateTime.fromISO("2026-11-28T16:20", { zone: ZONE });

async function fixtureSlides(): Promise<Slide[]> {
  const list = (fixture("games-club-35311-2026-all-pages.json") as unknown[]).flatMap((p) => mapGameListPage(p, FETCHED_AT).games);
  const game = async (id: number, withSummary: boolean): Promise<GameData> => {
    const detail = mapGameDetail(id, fixture(`game-${id}.json`), FETCHED_AT);
    const listItem = list.find((g) => g.id === id)!;
    const ownHome = detail.home.teamId === 429450 || detail.home.teamId === 2127 || listItem.clubSide === "home";
    return {
      listItem,
      detail,
      summary: withSummary ? mapGameSummary(id, fixture(`game-${id}-summary.json`)) : undefined,
      ownLogo: ASSETS.penguinsLogo(),
      opponentLogo: await loadLogo(ownHome ? detail.away.logoUrl : detail.home.logoUrl),
    };
  };
  const ref = await game(1104022, true);
  const cup = await game(1096189, true);
  const fourth = await game(1106012, true);
  const junior = await game(1119181, true);
  const ranking = mapRanking(fixture("rankings-team-429450-2026.json"));
  const logos = new Map(await Promise.all(ranking.rows.map(async (r) => [r.teamId, await loadLogo(r.logoUrl)] as const)));
  // Junioren-Slide mit Beispieldaten vom 14./15.11. (nur ein Detail-Fixture vorhanden, Rest aus der Liste)
  const juniorGames: GameData[] = list
    .filter((g) => g.date.kind === "date" && ["2026-11-14", "2026-11-15"].includes(g.date.date) && !/Herren/.test(g.league))
    .map((g) => ({
      listItem: g,
      detail: {
        ...junior.detail,
        id: g.id,
        home: { teamId: g.clubSide === "home" ? teamIdFor(g.league) : null, name: g.home, logoUrl: null },
        away: { teamId: g.clubSide === "away" ? teamIdFor(g.league) : null, name: g.away, logoUrl: null },
        result: g.result,
      },
      ownLogo: null,
      opponentLogo: null,
    }));
  return [
    finalScoreSlide(ref),
    goalsSlide(ref)!,
    finalScoreSlide(cup),
    goalsSlide(cup)!,
    finalScoreSlide(fourth),
    goalsSlide(fourth)!,
    tableSlide(ranking, 429450, "HERREN 1. LIGA", "Gruppe 2", logos),
    ...juniorsSlides(juniorGames, { saturday: "2026-11-14", sunday: "2026-11-15" }),
  ];
}

async function liveSlides(): Promise<Slide[]> {
  const ref = dateArg ? DateTime.fromISO(dateArg, { zone: ZONE }).set({ hour: 21 }) : DateTime.now().setZone(ZONE);
  const plan = await collectCarousel(new SwissUnihockeyClient(), ref, loadLogo);
  for (const w of plan.warnings) console.warn(`Warnung: ${w}`);
  for (const d of plan.dropped) console.warn(`Weggelassen (Limit 10): ${d}`);
  return plan.slides;
}

/** Einfacher Modus: Vorschau (alle Spiele) und Resultate (nur Schlussresultate) desselben Wochenendes. */
async function simpleSlides(): Promise<AnySlide[]> {
  const ref = dateArg ? DateTime.fromISO(dateArg, { zone: ZONE }).set({ hour: 21 }) : DateTime.now().setZone(ZONE);
  const weekend = lastWeekend(ref);
  const client = new SwissUnihockeyClient();
  const fetchedAt = () => DateTime.now().setZone(ZONE);
  const all = await collectWeekendGames(client, weekend, { onlyFinal: false, fetchedAt });
  const finals = await collectWeekendGames(client, weekend, { onlyFinal: true, fetchedAt });
  for (const w of finals.warnings) console.warn(`Warnung: ${w}`);
  return [...previewSlides(all.games, weekend), ...resultsSlides(finals.games, weekend, sponsorAt(0))];
}

const slides: AnySlide[] = simple ? await simpleSlides() : live ? await liveSlides() : await fixtureSlides();
for (const f of readdirSync(outDir)) if (/^\d{2}-/.test(f)) rmSync(new URL(f, outDir));
let i = 0;
for (const slide of slides) {
  i++;
  const name = `${String(i).padStart(2, "0")}-${slide.kind}${"gameId" in slide ? `-${slide.gameId}` : ""}.${png ? "png" : "jpg"}`;
  const t = performance.now();
  const bytes = png ? await renderPng(slideElement(slide), slideSize(slide)) : await renderJpeg(slideElement(slide), slideSize(slide));
  writeFileSync(new URL(name, outDir), bytes);
  console.log(`out/${name}  ${(bytes.length / 1024).toFixed(0)} KB  ${(performance.now() - t).toFixed(0)} ms`);
}
if (slides.length === 0) console.log("Keine Spiele mit Schlussresultat an diesem Wochenende.");
