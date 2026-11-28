import { describe, expect, it } from "vitest";
import { InstagramClient, needsRefresh, refreshToken, type HttpFetch } from "../src/instagram.js";

interface Call {
  method: string;
  path: string;
  params: Record<string, string>;
}

/** Simuliert graph.instagram.com: vergibt Container-IDs, Status zuerst IN_PROGRESS, dann FINISHED. */
function fakeGraph(opts: { statusSequence?: string[]; failOn?: string } = {}) {
  const calls: Call[] = [];
  let next = 100;
  const polls = new Map<string, number>();
  const fetch: HttpFetch = async (url, init) => {
    const u = new URL(url);
    const method = init?.method ?? "GET";
    const params = Object.fromEntries(method === "GET" ? u.searchParams : new URLSearchParams(String(init?.body)));
    const path = u.pathname.replace(/^\/v[\d.]+/, "");
    calls.push({ method, path, params });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (opts.failOn && path.endsWith(opts.failOn)) return json({ error: { message: "Invalid parameter" } }, 400);
    if (method === "POST" && path.endsWith("/media")) return json({ id: `c${next++}` });
    if (method === "POST" && path.endsWith("/media_publish")) return json({ id: "media-1" });
    if (method === "GET" && params["fields"] === "status_code") {
      const n = polls.get(path) ?? 0;
      polls.set(path, n + 1);
      const seq = opts.statusSequence ?? ["IN_PROGRESS", "FINISHED"];
      return json({ status_code: seq[Math.min(n, seq.length - 1)] });
    }
    return json({ error: { message: "unbekannt" } }, 404);
  };
  return { fetch, calls };
}

const client = (fetch: HttpFetch) => new InstagramClient({ userId: "17841", accessToken: "SECRET", fetch, sleep: async () => {} });

describe("InstagramClient.publishImages", () => {
  it("erstellt Karussell: Kinder-Container, Karussell-Container, Statusprüfung, Publish", async () => {
    const g = fakeGraph();
    const id = await client(g.fetch).publishImages(["https://img/1.jpg", "https://img/2.jpg", "https://img/3.jpg"], "Caption");
    expect(id).toBe("media-1");
    const posts = g.calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.path)).toEqual(["/17841/media", "/17841/media", "/17841/media", "/17841/media", "/17841/media_publish"]);
    expect(posts[0]!.params).toMatchObject({ image_url: "https://img/1.jpg", is_carousel_item: "true", access_token: "SECRET" });
    expect(posts[3]!.params).toMatchObject({ media_type: "CAROUSEL", children: "c100,c101,c102", caption: "Caption" });
    expect(posts[4]!.params).toMatchObject({ creation_id: "c103" });
    // jeder Container wurde bis FINISHED abgefragt
    expect(g.calls.filter((c) => c.params["fields"] === "status_code")).toHaveLength(8);
  });

  it("veröffentlicht ein einzelnes Bild als normalen Bild-Post", async () => {
    const g = fakeGraph({ statusSequence: ["FINISHED"] });
    await client(g.fetch).publishImages(["https://img/1.jpg"], "Caption");
    const first = g.calls.find((c) => c.method === "POST")!;
    expect(first.params).toMatchObject({ image_url: "https://img/1.jpg", caption: "Caption" });
    expect(first.params["is_carousel_item"]).toBeUndefined();
  });

  it("bricht ab, wenn ein Container ERROR meldet, und veröffentlicht nichts", async () => {
    const g = fakeGraph({ statusSequence: ["ERROR"] });
    await expect(client(g.fetch).publishImages(["https://img/1.jpg", "https://img/2.jpg"], "C")).rejects.toThrow(/Status ERROR/);
    expect(g.calls.some((c) => c.path.endsWith("/media_publish"))).toBe(false);
  });

  it("übernimmt die Fehlermeldung von Instagram, aber nie das Token", async () => {
    const g = fakeGraph({ failOn: "/media" });
    const err = await client(g.fetch).publishImages(["https://img/1.jpg", "https://img/2.jpg"], "C").catch((e: Error) => e);
    expect(String(err)).toContain("400 Invalid parameter");
    expect(String(err)).not.toContain("SECRET");
  });

  it("prüft Grenzen vor dem ersten Call", async () => {
    const g = fakeGraph();
    const c = client(g.fetch);
    await expect(c.publishImages([], "C")).rejects.toThrow(/Keine Bilder/);
    await expect(c.publishImages(Array(11).fill("https://img/x.jpg"), "C")).rejects.toThrow(/Zu viele/);
    await expect(c.publishImages(["https://img/1.jpg"], "x".repeat(2201))).rejects.toThrow(/Caption zu lang/);
    expect(g.calls).toEqual([]);
  });
});

describe("InstagramClient.publishStory", () => {
  it("erstellt einen STORIES-Container ohne Caption und veröffentlicht ihn", async () => {
    const g = fakeGraph({ statusSequence: ["FINISHED"] });
    expect(await client(g.fetch).publishStory("https://img/story.jpg")).toBe("media-1");
    const posts = g.calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.path)).toEqual(["/17841/media", "/17841/media_publish"]);
    expect(posts[0]!.params).toMatchObject({ image_url: "https://img/story.jpg", media_type: "STORIES" });
    expect(posts[0]!.params["caption"]).toBeUndefined();
  });
});

describe("Token", () => {
  it("erneuert ab 14 Tagen vor Ablauf", () => {
    const now = new Date("2026-11-08T19:00:00Z");
    expect(needsRefresh("2026-11-30T00:00:00Z", now)).toBe(false);
    expect(needsRefresh("2026-11-20T00:00:00Z", now)).toBe(true);
  });

  it("ruft refresh_access_token auf und berechnet den Ablauf", async () => {
    const urls: string[] = [];
    const fetch: HttpFetch = async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({ access_token: "NEU", token_type: "bearer", expires_in: 5184000 }));
    };
    const now = new Date("2026-11-08T19:00:00Z");
    expect(await refreshToken("ALT", now, fetch)).toEqual({ accessToken: "NEU", expiresAt: "2027-01-07T19:00:00.000Z" });
    expect(urls[0]).toBe("https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=ALT");
  });
});
