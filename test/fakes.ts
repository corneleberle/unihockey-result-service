import { DateTime } from "luxon";
import { ZONE } from "../src/config.js";
import type { JobDeps } from "../src/job.js";
import { ConsoleNotifier, MemoryImageStorage, MemoryStore } from "../src/ports.js";
import { MemorySponsorRepo } from "../src/sponsor-repo.js";
import { SwissUnihockeyClient } from "../src/swissunihockey.js";
import { FETCHED_AT, fixture } from "./helpers.js";

/** Swiss-Unihockey-Client, der aus fixtures/ antwortet (wie die echte API am 28.11.2026). */
export function fixtureClient(calls: string[] = []): SwissUnihockeyClient {
  const pages = fixture("games-club-35311-2026-all-pages.json") as unknown[];
  return new SwissUnihockeyClient(async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (u.pathname === "/games" && u.searchParams.get("mode") === "club") return pages[Number(u.searchParams.get("page")) - 1];
    let m = /^\/games\/(\d+)\/summary$/.exec(u.pathname);
    if (m) return fixture(`game-${m[1]}-summary.json`);
    m = /^\/games\/(\d+)$/.exec(u.pathname);
    if (m) return fixture(`game-${m[1]}.json`);
    if (u.pathname === "/rankings") return fixture(`rankings-team-${u.searchParams.get("team_id")}-2026.json`);
    throw new Error(`Kein Fixture für ${url}`);
  });
}

export interface FakeInstagram {
  posts: { imageUrls: string[]; caption: string; token: string }[];
  stories: { imageUrl: string; token: string }[];
  failWith?: Error;
}

/** Sonntag 08.11.2026, 20:15 Zürich: Job für das Wochenende 07./08.11. */
export const SUNDAY_EVENING = DateTime.fromISO("2026-11-08T20:15", { zone: ZONE });

export function fakeDeps(overrides: Partial<JobDeps> = {}) {
  const store = new MemoryStore();
  store.token = { accessToken: "IG-TOKEN", expiresAt: "2027-01-01T00:00:00Z" };
  const storage = new MemoryImageStorage("https://img.example/");
  const notifier = new ConsoleNotifier(() => {});
  const instagram: FakeInstagram = { posts: [], stories: [] };
  let ids = 0;
  const deps: JobDeps = {
    swiss: fixtureClient(),
    store,
    sponsors: MemorySponsorRepo.seeded(),
    storage,
    notifier,
    render: async (slide) => new TextEncoder().encode(`jpeg:${slide.kind}`),
    loadLogo: async () => null,
    instagram: (token) => ({
      publishImages: async (imageUrls, caption) => {
        if (instagram.failWith) throw instagram.failWith;
        instagram.posts.push({ imageUrls, caption, token });
        return `media-${instagram.posts.length}`;
      },
      publishStory: async (imageUrl) => {
        if (instagram.failWith) throw instagram.failWith;
        instagram.stories.push({ imageUrl, token });
        return `story-${instagram.stories.length}`;
      },
    }),
    refreshToken: async (_t, now) => ({ accessToken: "IG-TOKEN-NEU", expiresAt: new Date(now.getTime() + 60 * 86_400_000).toISOString() }),
    now: () => SUNDAY_EVENING,
    fetchedAt: () => FETCHED_AT,
    newId: () => `run${++ids}`,
    // Bestehende Job-Tests prüfen den ausführlichen Ablauf; einfacher Modus siehe test/weekend-posts.test.ts
    config: { baseUrl: "https://job.example", requireApproval: true, mode: "detailed" },
    ...overrides,
  };
  return { deps, store, storage, notifier, instagram };
}
