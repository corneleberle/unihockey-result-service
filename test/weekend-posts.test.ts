import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { ZONE } from "../src/config.js";
import { publishRun, rejectRun, runScheduled, SPONSOR_COUNTER } from "../src/job.js";
import { allSponsors, sponsorAt, sponsorIds } from "../src/sponsors.js";
import { PREVIEW_SPONSORS, RESULTS_SPONSOR_ROTATION, SPONSORS } from "../src/config.js";
import {
  collectWeekendGames,
  paginate,
  previewCaption,
  previewSlides,
  resultRows,
  resultsCaption,
  resultsSlides,
} from "../src/weekend-posts.js";
import { fakeDeps, fixtureClient } from "./fakes.js";
import { FETCHED_AT } from "./helpers.js";

const WEEKEND = { saturday: "2026-11-07", sunday: "2026-11-08" };
const SATURDAY_MORNING = DateTime.fromISO("2026-11-07T08:05", { zone: ZONE });
const SUNDAY_EVENING = DateTime.fromISO("2026-11-08T20:05", { zone: ZONE });
const collect = (onlyFinal: boolean) => collectWeekendGames(fixtureClient(), WEEKEND, { onlyFinal, fetchedAt: () => FETCHED_AT });

describe("collectWeekendGames", () => {
  it("lädt alle Spiele des Wochenendes, sortiert nach Team und Zeit", async () => {
    const { games } = await collect(false);
    expect(games.map((g) => g.detail.id)).toEqual([1104022, 1104025, 1115208, 1115210, 1115212]);
    expect(games.map((g) => g.team.label)).toEqual(["Herren 1. Liga", "Herren 1. Liga", "Junioren E", "Junioren E", "Junioren E"]);
  });
});

describe("Weekend-Vorschau", () => {
  it("zeigt Team, Gegner, Halle, Tag und Zeit", async () => {
    const [slide] = previewSlides((await collect(false)).games, WEEKEND);
    expect(slide).toMatchObject({ kind: "weekend-preview", weekend: "07./08.11.2026", page: 1, pages: 1 });
    expect(slide!.rows[0]).toEqual({
      category: "HERREN 1. LIGA",
      opponent: "UHC Löwen Bürglen",
      home: false,
      venue: "AL arena",
      city: "Gossau ZH",
      day: "SO",
      time: "12:40",
    });
    expect(slide!.rows[2]).toMatchObject({ category: "JUNIOREN E", day: "SA", home: true });
  });

  it("hat eine Caption mit allen Spielen", async () => {
    const caption = previewCaption(previewSlides((await collect(false)).games, WEEKEND));
    expect(caption).toContain("Weekend-Vorschau 07./08.11.2026");
    expect(caption).toContain("SO 12:40 @ UHC Löwen Bürglen (AL arena, Gossau ZH)");
    expect(caption).toContain("🏒 JUNIOREN E");
  });
});

describe("Resultate", () => {
  it("rechnet aus Penguins-Sicht", async () => {
    const rows = resultRows((await collect(true)).games);
    expect(rows[0]).toEqual({ category: "HERREN 1. LIGA", opponent: "UHC Löwen Bürglen", home: false, ownScore: 7, opponentScore: 6, decision: null });
    expect(rows[1]).toMatchObject({ opponent: "UHC Elgg", ownScore: 6, opponentScore: 12 });
  });

  it("nennt den Sponsor in Slide und Caption", async () => {
    const slides = resultsSlides((await collect(true)).games, WEEKEND, sponsorAt(0));
    expect(slides[0]!.sponsor!.id).toBe("raiffeisen");
    expect(resultsCaption(slides)).toContain("Präsentiert von Raiffeisenbank Regio Uzwil");
    expect(resultsCaption(slides)).toContain("✅ 7:6 gegen UHC Löwen Bürglen");
  });
});

describe("paginate", () => {
  it("alle Spiele auf eine Slide bis 12, erst darüber gleichmässig verteilt", () => {
    const n = (k: number) => paginate(Array.from({ length: k }, (_, i) => i)).map((p) => p.length);
    expect(n(0)).toEqual([]);
    expect(n(6)).toEqual([6]);
    expect(n(11)).toEqual([11]);
    expect(n(12)).toEqual([12]);
    expect(n(13)).toEqual([7, 6]);
  });
});

describe("Sponsoren", () => {
  it("rotiert auf der Resultat-Slide in der festgelegten Reihenfolge", () => {
    expect([0, 1, 2, 10, 11].map((i) => sponsorAt(i).id)).toEqual(["raiffeisen", "hilpertshauser", "hermann-jost", "heinz-kaiser", "raiffeisen"]);
    expect(sponsorAt(5).name).toBe("Fobus Sicherheitstechnik AG");
  });

  it("hat für jeden Sponsor in den Listen ein Logo und einen Namen", () => {
    const files = new Set(sponsorIds());
    for (const id of [...RESULTS_SPONSOR_ROTATION, ...PREVIEW_SPONSORS]) {
      expect(files.has(id), `Logo assets/sponsors/${id}.png`).toBe(true);
      expect(SPONSORS[id], `Name für ${id}`).toBeTruthy();
    }
  });

  it("zeigt in der Vorschau die vier Sponsoren des Bands", () => {
    expect(allSponsors().map((s) => s.id)).toEqual(["heinz-kaiser", "hilpertshauser", "raiffeisen", "zueger"]);
  });
});

describe("Job im einfachen Modus", () => {
  const simple = (now: DateTime) => {
    const ctx = fakeDeps({ now: () => now });
    ctx.deps.config = { ...ctx.deps.config, mode: "simple" };
    return ctx;
  };

  it("erstellt Samstag 08:00 die Weekend-Vorschau", async () => {
    const { deps } = simple(SATURDAY_MORNING);
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    expect(r.run).toMatchObject({ kind: "preview", weekend: "2026-11-07" });
    expect(r.run.imageUrls).toEqual(["https://img.example/2026-11-07/run1/01-weekend-preview.jpg"]);
    expect(r.run.caption).toBe("");
  });

  it("erstellt Sonntag 20:00 die Resultate mit dem aktuellen Sponsor", async () => {
    const { deps, store } = simple(SUNDAY_EVENING);
    await store.setCounter(SPONSOR_COUNTER, 0);
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    expect(r.run).toMatchObject({ kind: "results", weekend: "2026-11-07", sponsorIndex: 0 });
    expect(r.run.imageUrls).toEqual(["https://img.example/2026-11-07/run1/01-results.jpg"]);
    expect(r.run.caption).toContain("Präsentiert von Raiffeisenbank Regio Uzwil");
  });

  it("läuft zu anderen Zeiten nicht", async () => {
    const { deps } = simple(DateTime.fromISO("2026-11-07T12:00", { zone: ZONE }));
    expect((await runScheduled(deps)).status).toBe("not-publish-hour");
  });

  it("Vorschau und Resultate desselben Wochenendes sind unabhängig", async () => {
    const { deps } = simple(SATURDAY_MORNING);
    expect((await runScheduled(deps)).status).toBe("pending");
    deps.now = () => SUNDAY_EVENING;
    expect((await runScheduled(deps)).status).toBe("pending");
    expect((await runScheduled(deps)).status).toBe("already-handled");
  });

  it("rückt den Sponsor erst nach dem Veröffentlichen weiter, nicht beim Verwerfen", async () => {
    const { deps, store } = simple(SUNDAY_EVENING);
    const first = await runScheduled(deps);
    if (first.status !== "pending") throw new Error(first.status);
    await rejectRun(deps, first.run.id, first.run.approvalToken);
    expect(await store.getCounter(SPONSOR_COUNTER)).toBe(0);

    const second = await runScheduled(deps);
    if (second.status !== "pending") throw new Error(second.status);
    expect(second.run.sponsorIndex).toBe(0);
    await publishRun(deps, second.run.id, second.run.approvalToken);
    expect(await store.getCounter(SPONSOR_COUNTER)).toBe(1);
    expect(store.posted.size).toBe(5);
  });

  it("veröffentlicht die Vorschau als Story und markiert keine Spiele als gepostet", async () => {
    const { deps, store, instagram } = simple(SATURDAY_MORNING);
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    const published = await publishRun(deps, r.run.id, r.run.approvalToken);
    expect(published.status).toBe("published");
    expect(instagram.stories.map((s) => s.imageUrl)).toEqual(r.run.imageUrls);
    expect(instagram.posts).toEqual([]);
    if (published.status === "published") expect(published.run.mediaId).toBe("story-1");
    expect(store.posted.size).toBe(0);
    expect(await store.getCounter(SPONSOR_COUNTER)).toBe(0);
  });
});
