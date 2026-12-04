import { describe, expect, it } from "vitest";
import { createAdminApp, signSession, verifySession, type AdminDeps } from "../src/admin.js";
import { assetBytes } from "../src/assets.js";
import { runScheduled, SPONSOR_COUNTER } from "../src/job.js";
import type { MailMessage } from "../src/mail.js";
import { MemoryStore } from "../src/ports.js";
import { MemorySponsorRepo } from "../src/sponsor-repo.js";
import { activeSponsors, rotationPick } from "../src/sponsors.js";
import { fakeDeps, SUNDAY_EVENING } from "./fakes.js";

const BASE = "https://job.example";
const SECRET = "x".repeat(40);
const ADMIN = "admin@example.ch";
const flash = (res: Response) => new URL(res.headers.get("location")!, BASE).searchParams.get("msg") ?? "";
const fakeLogo = async () => ({ png: new Uint8Array(assetBytes("sponsors/zueger.png")), width: 400, height: 200 });

describe("Sponsoren-Repository", () => {
  it("übernimmt die Startdaten: 4 in der Vorschau, 11 in der Rotation", async () => {
    const repo = MemorySponsorRepo.seeded();
    expect((await activeSponsors(repo, "main")).map((s) => s.id)).toEqual(["heinz-kaiser", "hilpertshauser", "raiffeisen", "zueger"]);
    expect((await activeSponsors(repo, "team")).map((s) => s.id).slice(0, 3)).toEqual(["raiffeisen", "hilpertshauser", "hermann-jost"]);
    expect(await repo.entries("team")).toHaveLength(11);
  });

  it("lässt in der Vorschau-Liste höchstens 4 aktive zu", async () => {
    const repo = MemorySponsorRepo.seeded();
    // Ein fünfter wird inaktiv aufgenommen und lässt sich nicht aktivieren
    const entry = await repo.addToList("fobus", "main");
    expect(entry).toMatchObject({ active: false, position: 5 });
    expect(await repo.setActive("fobus", "main", true)).toBe(false);
    // Erst wenn einer deaktiviert ist
    expect(await repo.setActive("zueger", "main", false)).toBe(true);
    expect(await repo.setActive("fobus", "main", true)).toBe(true);
    expect((await activeSponsors(repo, "main")).map((s) => s.id)).toEqual(["heinz-kaiser", "hilpertshauser", "raiffeisen", "fobus"]);
  });

  it("Teamsponsoren sind unbegrenzt, ein Sponsor kann in beiden Listen stehen", async () => {
    const repo = MemorySponsorRepo.seeded();
    expect(await repo.addToList("zueger", "team")).toMatchObject({ active: true, position: 12 });
    expect(await repo.addToList("zueger", "team")).toBeUndefined();
    expect((await repo.entries("main")).some((e) => e.sponsorId === "zueger")).toBe(true);
  });

  it("verschiebt Einträge und löscht Sponsoren aus allen Listen", async () => {
    const repo = MemorySponsorRepo.seeded();
    expect(await repo.move("hilpertshauser", "main", -1)).toBe(true);
    expect(await repo.move("hilpertshauser", "main", -1)).toBe(false);
    expect((await repo.entries("main")).map((e) => e.sponsorId)).toEqual(["hilpertshauser", "heinz-kaiser", "raiffeisen", "zueger"]);
    await repo.delete("raiffeisen");
    expect((await repo.entries("main")).map((e) => e.sponsorId)).toEqual(["hilpertshauser", "heinz-kaiser", "zueger"]);
    expect((await repo.entries("team")).some((e) => e.sponsorId === "raiffeisen")).toBe(false);
  });

  it("Rotation läuft im Kreis", () => {
    expect([0, 1, 2, 3].map((i) => rotationPick(["a", "b", "c"], i))).toEqual(["a", "b", "c", "a"]);
    expect(rotationPick([], 3)).toBeUndefined();
  });
});

describe("Job mit Sponsoren aus der Datenbank", () => {
  it("nimmt den Teamsponsor aus der aktiven Rotation (inaktive werden übersprungen)", async () => {
    const { deps, store } = fakeDeps({ now: () => SUNDAY_EVENING });
    deps.config = { ...deps.config, mode: "simple" };
    const repo = deps.sponsors as MemorySponsorRepo;
    await repo.setActive("raiffeisen", "team", false);
    await store.setCounter(SPONSOR_COUNTER, 0);
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    expect(r.run.caption).toContain("Präsentiert von Hilpertshauser AG");
  });

  it("warnt, wenn kein Teamsponsor aktiv ist", async () => {
    const { deps } = fakeDeps({ now: () => SUNDAY_EVENING, sponsors: new MemorySponsorRepo() });
    deps.config = { ...deps.config, mode: "simple" };
    const r = await runScheduled(deps);
    if (r.status !== "pending") throw new Error(r.status);
    expect(r.run.warnings.join()).toContain("Kein aktiver Teamsponsor");
    expect(r.run.caption).not.toContain("Präsentiert von");
  });
});

function setup(overrides: Partial<AdminDeps> = {}) {
  const store = new MemoryStore();
  const sponsors = MemorySponsorRepo.seeded();
  const mails: MailMessage[] = [];
  let clock = new Date("2026-12-04T10:00:00Z");
  const logs: string[] = [];
  const app = createAdminApp({
    store,
    sponsors,
    mail: { send: async (m) => void mails.push(m) },
    config: { baseUrl: BASE, extraOrigins: ["https://native.neon.example"], adminEmails: [ADMIN], sessionSecret: SECRET, secureCookie: true },
    now: () => clock,
    log: (s) => logs.push(s),
    prepareLogo: fakeLogo,
    ...overrides,
  });
  const req = (path: string, init: RequestInit = {}) => app.request(`${BASE}${path}`, init);
  const post = (path: string, fields: Record<string, string> = {}, cookie?: string) =>
    req(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE, ...(cookie ? { cookie } : {}) },
      body: new URLSearchParams(fields).toString(),
    });
  const tokenFromMail = (m: MailMessage) => new URL(/https:\/\/\S+?(?=["\s])/.exec(m.text)![0]).searchParams.get("token")!;
  const login = async () => {
    await post("/login", { email: ADMIN });
    const res = await post("/session", { token: tokenFromMail(mails.at(-1)!) });
    return res.headers.get("set-cookie")!.split(";")[0]!;
  };
  return { app, store, sponsors, mails, logs, req, post, login, tokenFromMail, tick: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

describe("Admin-Login per Mail-Link", () => {
  it("zeigt ohne Session das Login-Formular", async () => {
    const { req } = setup();
    const body = await (await req("/")).text();
    expect(body).toContain("Login-Link senden");
    expect(body).not.toContain("Heinz Kaiser");
  });

  it("schickt nur berechtigten Adressen einen Link, antwortet aber immer gleich", async () => {
    const { post, mails } = setup();
    const other = await (await post("/login", { email: "fremd@example.ch" })).text();
    const own = await (await post("/login", { email: " Admin@Example.ch " })).text();
    expect(other).toContain("Falls die Adresse berechtigt ist");
    expect(own).toContain("Falls die Adresse berechtigt ist");
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toEqual([ADMIN]);
  });

  it("meldet erst per POST an, nicht beim Öffnen des Links, und der Link gilt nur einmal", async () => {
    const { req, post, mails, tokenFromMail } = setup();
    await post("/login", { email: ADMIN });
    const token = tokenFromMail(mails[0]!);
    const view = await req(`/login?token=${token}`);
    expect(view.headers.get("set-cookie")).toBeNull();
    expect(await view.text()).toContain("Jetzt anmelden");

    const res = await post("/session", { token });
    expect(res.status).toBe(303);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect((await post("/session", { token })).status).toBe(400);
  });

  it("Link läuft nach 15 Minuten ab", async () => {
    const { post, mails, tokenFromMail, tick } = setup();
    await post("/login", { email: ADMIN });
    tick(16 * 60_000);
    expect((await post("/session", { token: tokenFromMail(mails[0]!) })).status).toBe(400);
  });

  it("begrenzt Login-Links pro Stunde", async () => {
    const { post, mails } = setup();
    for (let i = 0; i < 7; i++) await post("/login", { email: ADMIN });
    expect(mails).toHaveLength(5);
  });

  it("zeigt mit Session die Sponsoren", async () => {
    const { req, login } = setup();
    const cookie = await login();
    const body = await (await req("/", { headers: { cookie } })).text();
    expect(body).toContain("Haupt-, Textil- und Vereinssponsoren");
    expect(body).toContain("(4/4 aktiv)");
    expect(body).toContain("Teamsponsoren");
    expect(body).toContain("Raiffeisenbank Regio Uzwil");
    expect(body).toContain("nächster Beitrag");
  });

  it("Session-Signatur: manipuliert, abgelaufen oder fremde Adresse → abgelehnt", () => {
    const v = signSession(ADMIN, 2_000, SECRET);
    expect(verifySession(v, SECRET, 1_000)).toBe(ADMIN);
    expect(verifySession(v, SECRET, 3_000)).toBeUndefined();
    expect(verifySession(v, "y".repeat(40), 1_000)).toBeUndefined();
    expect(verifySession(v.replace(/^[^.]+/, Buffer.from("x@y.ch").toString("base64url")), SECRET, 1_000)).toBeUndefined();
  });

  it("verweigert Änderungen ohne Session und von fremder Herkunft", async () => {
    const { req, post, login, sponsors } = setup();
    expect((await post("/lists/main/zueger/deactivate")).status).toBe(401);
    expect((await req("/logos/zueger")).status).toBe(303);
    const cookie = await login();
    const foreign = await req("/lists/main/zueger/deactivate", { method: "POST", headers: { origin: "https://evil.example", cookie } });
    expect(foreign.status).toBe(403);
    expect((await sponsors.entries("main")).find((e) => e.sponsorId === "zueger")?.active).toBe(true);
    // Zweite eigene Adresse (Neon-Adresse neben der eigenen Domain) ist erlaubt
    const native = await req("/lists/main/zueger/deactivate", { method: "POST", headers: { origin: "https://native.neon.example", cookie } });
    expect(native.status).toBe(303);
  });
});

describe("Admin: Sponsoren pflegen", () => {
  it("erfasst einen Sponsor mit Logo in beiden Listen, in der vollen Vorschau-Liste inaktiv", async () => {
    const { req, login, sponsors } = setup();
    const cookie = await login();
    const form = new FormData();
    form.set("name", "Neue Sponsor AG");
    form.set("logo", new File([new Uint8Array(assetBytes("sponsors/zueger.png"))], "logo.png", { type: "image/png" }));
    form.append("lists", "main");
    form.append("lists", "team");
    const res = await req("/sponsors", { method: "POST", body: form, headers: { origin: BASE, cookie } });
    expect(res.status).toBe(303);
    expect(flash(res)).toContain("inaktiv aufgenommen");
    const created = (await sponsors.all()).find((s) => s.name === "Neue Sponsor AG")!;
    expect(created).toMatchObject({ width: 400, height: 200 });
    expect((await sponsors.entries("main")).find((e) => e.sponsorId === created.id)?.active).toBe(false);
    expect((await sponsors.entries("team")).find((e) => e.sponsorId === created.id)?.active).toBe(true);
  });

  it("verweigert den fünften aktiven Sponsor in der Vorschau-Liste mit Hinweis", async () => {
    const { post, login, sponsors } = setup();
    const cookie = await login();
    await post("/lists/main/add", { sponsor: "fobus" }, cookie);
    const res = await post("/lists/main/fobus/activate", {}, cookie);
    expect(flash(res)).toContain("Höchstens 4 aktive");
    expect((await activeSponsors(sponsors, "main")).length).toBe(4);
  });

  it("benennt um, sortiert, entfernt und löscht", async () => {
    const { req, post, login, sponsors } = setup();
    const cookie = await login();
    const form = new FormData();
    form.set("name", "Raiffeisen Regio Uzwil");
    await req("/sponsors/raiffeisen", { method: "POST", body: form, headers: { origin: BASE, cookie } });
    expect((await sponsors.get("raiffeisen"))?.name).toBe("Raiffeisen Regio Uzwil");

    await post("/lists/team/hilpertshauser/up", {}, cookie);
    expect((await sponsors.entries("team"))[0]?.sponsorId).toBe("hilpertshauser");

    await post("/lists/main/zueger/remove", {}, cookie);
    expect((await sponsors.entries("main")).some((e) => e.sponsorId === "zueger")).toBe(false);
    expect(await sponsors.get("zueger")).toBeDefined();

    await post("/sponsors/zueger/delete", {}, cookie);
    expect(await sponsors.get("zueger")).toBeUndefined();
  });

  it("liefert Logos nur mit Session aus und maskiert Namen", async () => {
    const { req, login, sponsors } = setup();
    const cookie = await login();
    await sponsors.update("zueger", { name: "<script>x</script>" });
    const logo = await req("/logos/zueger", { headers: { cookie } });
    expect(logo.headers.get("content-type")).toBe("image/png");
    const body = await (await req("/", { headers: { cookie } })).text();
    expect(body).not.toContain("<script>x</script>");
  });
});
