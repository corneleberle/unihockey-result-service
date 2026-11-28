import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { ZONE } from "../src/config.js";
import { ensureInstagramToken, publishRun, rejectRun, runScheduled } from "../src/job.js";
import { fakeDeps, SUNDAY_EVENING } from "./fakes.js";

describe("runScheduled", () => {
  it("läuft nur zur Publikationsstunde (Sonntag 20 Uhr Zürich)", async () => {
    const { deps } = fakeDeps({ now: () => SUNDAY_EVENING.set({ hour: 19 }) });
    expect(await runScheduled(deps)).toEqual({ status: "not-publish-hour" });
  });

  it("bereitet das Karussell für 07./08.11. vor und schickt eine Vorschau statt zu posten", async () => {
    const { deps, store, storage, notifier, instagram } = fakeDeps();
    const result = await runScheduled(deps);
    expect(result.status).toBe("pending");
    if (result.status !== "pending") return;

    const run = result.run;
    expect(run.weekend).toBe("2026-11-07");
    // Bürglen: Final + Tore, Elgg: Final (Torliste unvollständig), Tabelle, Junioren
    expect(run.imageUrls).toEqual([
      "https://img.example/2026-11-07/run1/01-final.jpg",
      "https://img.example/2026-11-07/run1/02-goals.jpg",
      "https://img.example/2026-11-07/run1/03-final.jpg",
      "https://img.example/2026-11-07/run1/04-table.jpg",
      "https://img.example/2026-11-07/run1/05-juniors.jpg",
    ]);
    expect(storage.files.size).toBe(5);
    expect(run.gameIds.sort()).toEqual([1104022, 1104025, 1115208, 1115210, 1115212]);
    expect(run.warnings).toContain("Spiel 1104025: Torliste unvollständig (16 Tore, Resultat 12:6) – Tore-Slide weggelassen");
    expect(run.caption).toContain("✅ 7:6 gegen UHC Löwen Bürglen");
    expect(run.caption).toContain("❌ 6:12 gegen UHC Elgg");

    expect(instagram.posts).toEqual([]);
    expect(store.posted.size).toBe(0);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]!.text).toContain(`https://job.example/runs/run1?token=${run.approvalToken}`);
  });

  it("legt pro Wochenende nur einen Run an", async () => {
    const { deps } = fakeDeps();
    const first = await runScheduled(deps);
    const second = await runScheduled(deps, { force: true });
    expect(second.status).toBe("already-handled");
    if (first.status === "pending" && second.status === "already-handled") expect(second.run.id).toBe(first.run.id);
  });

  it("nimmt bereits gepostete Spiele nicht nochmals auf", async () => {
    const { deps, store } = fakeDeps();
    await store.markPosted([1104022], "alt", "media-alt");
    const result = await runScheduled(deps);
    if (result.status !== "pending") throw new Error(result.status);
    expect(result.run.gameIds).not.toContain(1104022);
    expect(result.run.warnings).toContain("Bereits gepostet, übersprungen: 1104022");
  });

  it("beendet sich sauber an spielfreien Wochenenden", async () => {
    const { deps, notifier } = fakeDeps({ now: () => DateTime.fromISO("2026-12-27T20:10", { zone: ZONE }) });
    expect(await runScheduled(deps)).toEqual({ status: "no-games", warnings: [] });
    expect(notifier.sent).toEqual([]);
  });

  it("meldet einen Fehler und postet nichts, wenn die API nicht antwortet", async () => {
    const { deps, notifier, instagram } = fakeDeps();
    deps.swiss = new (await import("../src/swissunihockey.js")).SwissUnihockeyClient(async () => ({ error: "Endpoint nicht erlaubt" }));
    const result = await runScheduled(deps);
    expect(result.status).toBe("failed");
    expect(notifier.sent[0]!.type).toBe("error");
    expect(instagram.posts).toEqual([]);
  });

  it("markiert den Run als fehlgeschlagen, wenn die Vorschau-Mail nicht rausgeht (neuer Lauf möglich)", async () => {
    const { deps, store } = fakeDeps();
    deps.notifier.preview = async () => {
      throw new Error("Mailversand fehlgeschlagen: 403");
    };
    const result = await runScheduled(deps);
    expect(result).toEqual({ status: "failed", error: "Vorschau nicht versendet: Mailversand fehlgeschlagen: 403" });
    expect(await store.activeRunForWeekend("2026-11-07", "detailed")).toBeUndefined();
  });

  it("postet direkt, wenn die Freigabe abgeschaltet ist (Vollautomatik)", async () => {
    const { deps, instagram, store } = fakeDeps();
    deps.config = { ...deps.config, requireApproval: false };
    const result = await runScheduled(deps);
    expect(result.status).toBe("published");
    expect(instagram.posts).toHaveLength(1);
    expect(store.posted.size).toBe(5);
  });
});

describe("publishRun", () => {
  async function pending() {
    const ctx = fakeDeps();
    const result = await runScheduled(ctx.deps);
    if (result.status !== "pending") throw new Error(result.status);
    return { ...ctx, run: result.run };
  }

  it("veröffentlicht mit gültigem Token und markiert die Spiele", async () => {
    const { deps, run, instagram, store, notifier } = await pending();
    const result = await publishRun(deps, run.id, run.approvalToken);
    expect(result.status).toBe("published");
    expect(instagram.posts).toEqual([{ imageUrls: run.imageUrls, caption: run.caption, token: "IG-TOKEN" }]);
    expect([...store.posted.keys()].sort()).toEqual([...run.gameIds].sort());
    expect((await store.getRun(run.id))?.status).toBe("published");
    expect(notifier.sent.at(-1)?.type).toBe("published");
  });

  it("weist falsche Tokens ab", async () => {
    const { deps, run, instagram } = await pending();
    expect((await publishRun(deps, run.id, "falsch")).status).toBe("invalid");
    expect(instagram.posts).toEqual([]);
  });

  it("postet bei Doppelklick nur einmal", async () => {
    const { deps, run, instagram } = await pending();
    const [a, b] = await Promise.all([publishRun(deps, run.id, run.approvalToken), publishRun(deps, run.id, run.approvalToken)]);
    expect([a.status, b.status].sort()).toEqual(["in-progress", "published"]);
    expect(instagram.posts).toHaveLength(1);
    expect((await publishRun(deps, run.id, run.approvalToken)).status).toBe("already-published");
  });

  it("markiert den Run als fehlgeschlagen und meldet den Fehler, wenn Instagram ablehnt", async () => {
    const { deps, run, instagram, store, notifier } = await pending();
    instagram.failWith = new Error("Instagram POST /media: 400 Invalid image");
    const result = await publishRun(deps, run.id, run.approvalToken);
    expect(result).toEqual({ status: "failed", error: "Instagram POST /media: 400 Invalid image" });
    expect((await store.getRun(run.id))?.status).toBe("failed");
    expect(store.posted.size).toBe(0);
    expect(notifier.sent.at(-1)?.type).toBe("error");
    // fehlgeschlagener Run blockiert das Wochenende nicht
    expect(await store.activeRunForWeekend(run.weekend, "detailed")).toBeUndefined();
  });

  it("veröffentlicht nicht, wenn die Spiele inzwischen anderweitig gepostet wurden", async () => {
    const { deps, run, instagram, store } = await pending();
    await store.markPosted([run.gameIds[0]!], "anderer", "media-x");
    expect((await publishRun(deps, run.id, run.approvalToken)).status).toBe("failed");
    expect(instagram.posts).toEqual([]);
  });
});

describe("publishRun – Benachrichtigung", () => {
  it("bleibt veröffentlicht, auch wenn die Erfolgs-Mail scheitert", async () => {
    const { deps, store } = fakeDeps();
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    deps.notifier.published = async () => {
      throw new Error("Mail down");
    };
    expect((await publishRun(deps, r.run.id, r.run.approvalToken)).status).toBe("published");
    expect((await store.getRun(r.run.id))?.status).toBe("published");
    expect(store.posted.size).toBe(5);
  });
});

describe("rejectRun", () => {
  it("verwirft die Vorschau und gibt das Wochenende für einen neuen Lauf frei", async () => {
    const { deps, store } = fakeDeps();
    const first = await runScheduled(deps);
    if (first.status !== "pending") throw new Error(first.status);
    expect(await rejectRun(deps, first.run.id, "falsch")).toBe(false);
    expect(await rejectRun(deps, first.run.id, first.run.approvalToken)).toBe(true);
    expect((await store.getRun(first.run.id))?.status).toBe("rejected");
    expect((await runScheduled(deps, { force: true })).status).toBe("pending");
  });
});

describe("ensureInstagramToken", () => {
  it("verwendet das gespeicherte Token, solange es länger als 14 Tage gilt", async () => {
    const { deps } = fakeDeps();
    expect(await ensureInstagramToken(deps)).toBe("IG-TOKEN");
  });

  it("erneuert das Token kurz vor Ablauf und speichert es", async () => {
    const { deps, store } = fakeDeps();
    store.token = { accessToken: "IG-TOKEN", expiresAt: "2026-11-15T00:00:00Z" };
    expect(await ensureInstagramToken(deps)).toBe("IG-TOKEN-NEU");
    expect(store.token?.accessToken).toBe("IG-TOKEN-NEU");
  });

  it("verwendet ein fest konfiguriertes System-User-Token ohne Store und ohne Erneuerung", async () => {
    const { deps, store } = fakeDeps();
    store.token = undefined;
    let refreshed = false;
    deps.refreshToken = async () => {
      refreshed = true;
      return { accessToken: "x", expiresAt: "2099-01-01T00:00:00Z" };
    };
    expect(await ensureInstagramToken({ ...deps, staticInstagramToken: "SYSTEM-USER" })).toBe("SYSTEM-USER");
    expect(refreshed).toBe(false);
  });

  it("bricht bei abgelaufenem oder fehlendem Token ab", async () => {
    const { deps, store } = fakeDeps();
    store.token = { accessToken: "IG-TOKEN", expiresAt: "2026-11-01T00:00:00Z" };
    await expect(ensureInstagramToken(deps)).rejects.toThrow(/abgelaufen/);
    store.token = undefined;
    await expect(ensureInstagramToken(deps)).rejects.toThrow(/Kein Instagram-Token/);
  });
});
