import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { html } from "hono/html";
import { SPONSOR_LIST_LABEL, SPONSOR_LIST_MAX_ACTIVE, SPONSOR_LISTS, type SponsorList } from "./config.js";
import { SPONSOR_COUNTER } from "./job.js";
import { prepareLogo, type PreparedLogo } from "./logo.js";
import { loginMail, type MailSender } from "./mail.js";
import type { Store } from "./ports.js";
import type { SponsorRecord, SponsorRepo } from "./sponsor-repo.js";
import { activeSponsors, rotationPick } from "./sponsors.js";

/**
 * Admin-Oberfläche unter /admin: Sponsoren mit Logo und Bezeichnung pflegen (Entscheid 04.12.2026).
 *
 * Login per Mail-Link (Entscheid 04.12.2026): Adresse eingeben → steht sie in ADMIN_EMAILS (sonst MAIL_TO),
 * kommt ein Link, 15 Minuten gültig und nur einmal einlösbar. Der Link zeigt nur einen Button; erst der POST
 * meldet an (Link-Vorschauen und Virenscanner rufen GET-Links automatisch auf). Danach signiertes Session-Cookie.
 */

export interface AdminConfig {
  /** Öffentliche Basis-URL, z. B. „https://resultatservice.flying-penguins.ch“ (für Login-Links und die Origin-Prüfung) */
  baseUrl: string;
  /** Weitere Adressen, unter denen die Seite erreichbar ist (z. B. die Neon-Adresse neben der eigenen Domain) */
  extraOrigins?: string[];
  /** Berechtigte Adressen (kleingeschrieben) */
  adminEmails: string[];
  /** Schlüssel für die Session-Signatur, mindestens 32 Zeichen */
  sessionSecret: string;
  /** Cookie nur über HTTPS (lokal über http://localhost: false) */
  secureCookie: boolean;
}

export interface AdminDeps {
  store: Store;
  sponsors: SponsorRepo;
  /** Ohne Mail-Versand (lokal) wird der Login-Link auf der Konsole ausgegeben */
  mail?: MailSender;
  config: AdminConfig;
  now?: () => Date;
  log?: (s: string) => void;
  /** Logo-Aufbereitung (Default: src/logo.ts) */
  prepareLogo?: (bytes: Uint8Array, threshold?: number) => Promise<PreparedLogo>;
}

const COOKIE = "admin_session";
const SESSION_DAYS = 30;
const LOGIN_MINUTES = 15;
/** Höchstens so viele Login-Links pro Adresse und Stunde */
const LOGIN_LINKS_PER_HOUR = 5;
const MAX_UPLOAD = 5 * 1024 * 1024;

const LIST_HELP: Record<SponsorList, string> = {
  main: "Erscheinen gemeinsam im Band unten auf der Weekend-Vorschau (Story).",
  team: "Pro veröffentlichtem Resultat-Beitrag erscheint der nächste aktive Sponsor (Rotation in dieser Reihenfolge).",
};

const b64url = (s: string) => Buffer.from(s).toString("base64url");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Session-Cookie: „<email base64url>.<ablauf ms>.<hmac>“ */
export function signSession(email: string, expiresAt: number, secret: string): string {
  const payload = `${b64url(email)}.${expiresAt}`;
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}

export function verifySession(value: string | undefined, secret: string, now: number): string | undefined {
  if (!value) return undefined;
  const [mail, exp, sig] = value.split(".");
  if (!mail || !exp || !sig) return undefined;
  const expected = createHmac("sha256", secret).update(`${mail}.${exp}`).digest("base64url");
  if (!safeEqual(sig, expected) || Number(exp) <= now) return undefined;
  return Buffer.from(mail, "base64url").toString();
}

/** Admin-Adressen aus ADMIN_EMAILS, sonst MAIL_TO (kommagetrennt). */
export function adminEmailsFromEnv(env: Record<string, string | undefined>): string[] {
  return (env["ADMIN_EMAILS"] ?? env["MAIL_TO"] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes("@"));
}

/** SESSION_SECRET, sonst aus ADMIN_TOKEN abgeleitet (kein weiteres Secret nötig). */
export function sessionSecretFromEnv(env: Record<string, string | undefined>): string | undefined {
  if (env["SESSION_SECRET"] && env["SESSION_SECRET"].length >= 32) return env["SESSION_SECRET"];
  const admin = env["ADMIN_TOKEN"];
  return admin && admin.length >= 24 ? createHash("sha256").update(`admin-session:${admin}`).digest("hex") : undefined;
}

const page = (title: string, body: unknown) =>
  html`<!doctype html>
    <html lang="de">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>${title}</title>
        <style>
          * { box-sizing: border-box; }
          body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 920px; padding: 16px; background: #f6f3f2; color: #2b2523; }
          header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; border-bottom: 4px solid #c8392b; margin-bottom: 16px; }
          h1 { font-size: 1.5rem; margin: 8px 0; }
          h2 { font-size: 1.2rem; margin: 28px 0 4px; }
          .help { color: #6b625f; margin: 0 0 10px; font-size: 0.95rem; }
          .msg { padding: 10px 14px; border-radius: 6px; margin: 12px 0; }
          .ok { background: #e3f4e1; } .err { background: #fde2df; }
          table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 6px; overflow: hidden; }
          td { padding: 8px; border-top: 1px solid #eee; vertical-align: middle; }
          tr.inactive td.dim, strong.dim { opacity: 0.5; }
          .logo { background: #fff; display: inline-flex; align-items: center; justify-content: center; width: 140px; height: 56px; border: 1px solid #eee; border-radius: 4px; padding: 4px; }
          .logo img { max-width: 100%; max-height: 100%; }
          .badge { display: inline-block; font-size: 0.8rem; padding: 2px 8px; border-radius: 10px; background: #eee; margin-left: 6px; }
          .badge.on { background: #e3f4e1; } .badge.next { background: #c8392b; color: #fff; }
          .actions { display: flex; gap: 4px; flex-wrap: nowrap; justify-content: flex-end; white-space: nowrap; }
          td.name { width: 100%; }
          form.inline { display: inline; margin: 0; }
          button, .btn { font: inherit; padding: 6px 12px; border: 0; border-radius: 6px; cursor: pointer; background: #e4dfdd; color: inherit; text-decoration: none; }
          button.primary { background: #c8392b; color: #fff; }
          button.danger { background: #fff; color: #a32a1f; border: 1px solid #e3b3ae; }
          button:disabled { opacity: 0.4; cursor: default; }
          input[type=text], input[type=email], input[type=number] { font: inherit; padding: 6px 8px; border: 1px solid #ccc; border-radius: 6px; }
          .card { background: #fff; border-radius: 6px; padding: 12px; margin: 8px 0; display: grid; grid-template-columns: 150px 1fr; gap: 12px; align-items: center; }
          .card form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 0; }
          .card input[type=text] { flex: 1 1 260px; min-width: 200px; }
          .strip { background: #fff; border-radius: 6px; padding: 12px; display: flex; gap: 24px; align-items: center; justify-content: center; min-height: 80px; }
          .strip img { max-width: 160px; max-height: 60px; }
          .add { margin-top: 8px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
          fieldset { border: 0; padding: 0; margin: 0; display: flex; gap: 12px; flex-wrap: wrap; }
          .new { background: #fff; border-radius: 6px; padding: 12px; display: grid; gap: 10px; }
          small { color: #6b625f; }
        </style>
      </head>
      <body>
        ${body}
      </body>
    </html>`;

const logoUrl = (s: SponsorRecord) => `/admin/logos/${encodeURIComponent(s.id)}?v=${encodeURIComponent(s.updatedAt)}`;

function isList(v: string): v is SponsorList {
  return (SPONSOR_LISTS as readonly string[]).includes(v);
}

export function createAdminApp(deps: AdminDeps) {
  const app = new Hono();
  const now = () => (deps.now ?? (() => new Date()))();
  const log = deps.log ?? console.log;
  const prepare = deps.prepareLogo ?? prepareLogo;
  const { config } = deps;
  const origins = new Set([config.baseUrl, ...(config.extraOrigins ?? [])].map((u) => new URL(u).origin));

  const sessionEmail = (c: Context) => {
    const email = verifySession(getCookie(c, COOKIE), config.sessionSecret, now().getTime());
    return email && config.adminEmails.includes(email) ? email : undefined;
  };

  const back = (c: Context, msg: string, type: "ok" | "err" = "ok") => {
    const anchor = /^[a-z]+$/.test(c.req.query("anchor") ?? "") ? `#${c.req.query("anchor")}` : "";
    return c.redirect(`/admin?${new URLSearchParams({ msg, type })}${anchor}`, 303);
  };

  // Formulare nur von der eigenen Seite (zusätzlich zu SameSite=Lax)
  app.use("*", async (c, next) => {
    if (c.req.method === "POST") {
      const o = c.req.header("origin");
      if (o && !origins.has(o)) return c.text("Fremde Herkunft", 403);
    }
    await next();
  });

  // ---------------------------------------------------------------------------
  // Login
  // ---------------------------------------------------------------------------

  const loginPage = (note?: unknown) =>
    page(
      "Anmelden",
      html`<header><h1>Sponsoren-Verwaltung</h1></header>
        ${note ?? ""}
        <form method="post" action="/admin/login" class="new">
          <label>E-Mail-Adresse<br /><input type="email" name="email" required autocomplete="email" style="width: 100%; max-width: 360px" /></label>
          <div><button class="primary" type="submit">Login-Link senden</button></div>
          <small>Du bekommst einen Link per Mail, ${LOGIN_MINUTES} Minuten gültig.</small>
        </form>`,
    );

  app.post("/login", async (c) => {
    const form = await c.req.parseBody();
    const email = String(form["email"] ?? "").trim().toLowerCase();
    // Immer dieselbe Antwort: verrät nicht, welche Adressen berechtigt sind
    const sent = html`<div class="msg ok">Falls die Adresse berechtigt ist, ist ein Login-Link unterwegs. Bitte Postfach prüfen.</div>`;
    if (!config.adminEmails.includes(email)) {
      log(`Admin-Login abgelehnt: ${email || "(leer)"}`);
      return c.html(loginPage(sent));
    }
    const t = now();
    const since = new Date(t.getTime() - 3_600_000).toISOString();
    if ((await deps.store.countLoginTokens(email, since)) >= LOGIN_LINKS_PER_HOUR) {
      log(`Admin-Login: zu viele Links für ${email}`);
      return c.html(loginPage(sent));
    }
    const token = randomBytes(32).toString("base64url");
    await deps.store.saveLoginToken({
      tokenHash: sha256(token),
      email,
      createdAt: t.toISOString(),
      expiresAt: new Date(t.getTime() + LOGIN_MINUTES * 60_000).toISOString(),
    });
    const url = new URL("/admin/login", config.baseUrl);
    url.searchParams.set("token", token);
    if (deps.mail) {
      try {
        await deps.mail.send({ to: [email], ...loginMail(url.toString(), LOGIN_MINUTES) });
      } catch (e) {
        log(`Login-Mail fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
        return c.html(loginPage(html`<div class="msg err">Die Mail konnte nicht verschickt werden. Bitte später nochmals versuchen.</div>`), 502);
      }
    } else {
      log(`Login-Link (kein Mailversand konfiguriert): ${url}`);
    }
    return c.html(loginPage(sent));
  });

  // Link aus der Mail: nur Bestätigungsseite, angemeldet wird erst per POST
  app.get("/login", (c) => {
    const token = c.req.query("token") ?? "";
    return c.html(
      page(
        "Anmelden",
        html`<header><h1>Sponsoren-Verwaltung</h1></header>
          <form method="post" action="/admin/session" class="new">
            <input type="hidden" name="token" value="${token}" />
            <div><button class="primary" type="submit">Jetzt anmelden</button></div>
          </form>`,
      ),
    );
  });

  app.post("/session", async (c) => {
    const form = await c.req.parseBody();
    const token = String(form["token"] ?? "");
    const email = token ? await deps.store.consumeLoginToken(sha256(token), now().toISOString()) : undefined;
    if (!email || !config.adminEmails.includes(email)) {
      return c.html(loginPage(html`<div class="msg err">Der Link ist abgelaufen oder wurde schon verwendet. Bitte einen neuen anfordern.</div>`), 400);
    }
    const expires = now().getTime() + SESSION_DAYS * 86_400_000;
    setCookie(c, COOKIE, signSession(email, expires, config.sessionSecret), {
      httpOnly: true,
      secure: config.secureCookie,
      sameSite: "Lax",
      path: "/admin",
      maxAge: SESSION_DAYS * 86_400,
    });
    log(`Admin angemeldet: ${email}`);
    return c.redirect("/admin", 303);
  });

  app.post("/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/admin", secure: config.secureCookie });
    return c.redirect("/admin", 303);
  });

  // ---------------------------------------------------------------------------
  // Ab hier nur mit Session
  // ---------------------------------------------------------------------------

  app.get("/", async (c) => {
    const email = sessionEmail(c);
    if (!email) return c.html(loginPage());
    return c.html(await dashboard(email, c.req.query("msg"), c.req.query("type") === "err" ? "err" : "ok"));
  });

  app.use("*", async (c, next) => {
    if (!sessionEmail(c)) return c.req.method === "GET" ? c.redirect("/admin", 303) : c.text("Nicht angemeldet", 401);
    await next();
  });

  app.get("/logos/:id", async (c) => {
    const s = await deps.sponsors.get(c.req.param("id"));
    if (!s) return c.notFound();
    return c.body(s.logoPng as Uint8Array<ArrayBuffer>, 200, { "content-type": "image/png", "cache-control": "private, max-age=31536000, immutable" });
  });

  const readLogo = async (file: unknown, thresholdField: unknown): Promise<PreparedLogo | string | undefined> => {
    if (!(file instanceof File) || file.size === 0) return undefined;
    if (file.size > MAX_UPLOAD) return "Bild zu gross (max. 5 MB)";
    const threshold = Number(thresholdField);
    try {
      return await prepare(new Uint8Array(await file.arrayBuffer()), threshold >= 50 && threshold <= 255 ? threshold : undefined);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  };

  const upload = bodyLimit({ maxSize: MAX_UPLOAD + 64 * 1024, onError: (c) => back(c, "Bild zu gross (max. 5 MB)", "err") });

  app.post("/sponsors", upload, async (c) => {
    const form = await c.req.parseBody({ all: true });
    const name = String(form["name"] ?? "").trim();
    if (!name) return back(c, "Bitte eine Bezeichnung eingeben", "err");
    const logo = await readLogo(form["logo"], form["threshold"]);
    if (!logo) return back(c, "Bitte ein Logo (PNG oder JPEG) auswählen", "err");
    if (typeof logo === "string") return back(c, `Logo: ${logo}`, "err");
    const id = await deps.sponsors.create({ name, logoPng: logo.png, width: logo.width, height: logo.height });
    const lists = ([] as unknown[]).concat(form["lists"] ?? []).map(String).filter(isList);
    const notes: string[] = [];
    for (const list of lists) {
      const entry = await deps.sponsors.addToList(id, list);
      if (entry && !entry.active) notes.push(`in „${SPONSOR_LIST_LABEL[list]}“ inaktiv aufgenommen (bereits ${SPONSOR_LIST_MAX_ACTIVE[list]} aktiv)`);
    }
    return back(c, [`„${name}“ erfasst`, ...notes].join(", "));
  });

  app.post("/sponsors/:id", upload, async (c) => {
    const id = c.req.param("id");
    const form = await c.req.parseBody();
    const name = String(form["name"] ?? "").trim();
    if (!name) return back(c, "Die Bezeichnung darf nicht leer sein", "err");
    const logo = await readLogo(form["logo"], form["threshold"]);
    if (typeof logo === "string") return back(c, `Logo: ${logo}`, "err");
    const ok = await deps.sponsors.update(id, { name, ...(logo ? { logoPng: logo.png, width: logo.width, height: logo.height } : {}) });
    return ok ? back(c, `„${name}“ gespeichert${logo ? " (neues Logo)" : ""}`) : back(c, "Sponsor nicht gefunden", "err");
  });

  app.post("/sponsors/:id/delete", async (c) => {
    const s = await deps.sponsors.get(c.req.param("id"));
    if (!s) return back(c, "Sponsor nicht gefunden", "err");
    await deps.sponsors.delete(s.id);
    return back(c, `„${s.name}“ gelöscht`);
  });

  // Hinzufügen über die Auswahlliste (Sponsor im Formular)
  app.post("/lists/:list/add", async (c) => {
    const form = await c.req.parseBody();
    return listAction(c, c.req.param("list"), String(form["sponsor"] ?? ""), "add");
  });

  app.post("/lists/:list/:id/:action", (c) => listAction(c, c.req.param("list"), c.req.param("id"), c.req.param("action")));

  async function listAction(c: Context, list: string, id: string, action: string) {
    if (!isList(list)) return back(c, "Unbekannte Liste", "err");
    const s = await deps.sponsors.get(id);
    if (!s) return back(c, "Sponsor nicht gefunden", "err");
    const label = SPONSOR_LIST_LABEL[list];
    switch (action) {
      case "add": {
        const entry = await deps.sponsors.addToList(id, list);
        if (!entry) return back(c, `„${s.name}“ ist schon in „${label}“`, "err");
        return entry.active
          ? back(c, `„${s.name}“ zu „${label}“ hinzugefügt`)
          : back(c, `„${s.name}“ inaktiv zu „${label}“ hinzugefügt: Es sind bereits ${SPONSOR_LIST_MAX_ACTIVE[list]} aktiv`);
      }
      case "remove":
        await deps.sponsors.removeFromList(id, list);
        return back(c, `„${s.name}“ aus „${label}“ entfernt`);
      case "activate":
        return (await deps.sponsors.setActive(id, list, true))
          ? back(c, `„${s.name}“ aktiviert`)
          : back(c, `Höchstens ${SPONSOR_LIST_MAX_ACTIVE[list]} aktive Sponsoren in „${label}“. Zuerst einen anderen deaktivieren.`, "err");
      case "deactivate":
        await deps.sponsors.setActive(id, list, false);
        return back(c, `„${s.name}“ deaktiviert`);
      case "up":
      case "down":
        await deps.sponsors.move(id, list, action === "up" ? -1 : 1);
        return back(c, `Reihenfolge geändert`);
      default:
        return back(c, "Unbekannte Aktion", "err");
    }
  }

  // ---------------------------------------------------------------------------
  // Übersicht
  // ---------------------------------------------------------------------------

  async function dashboard(email: string, msg: string | undefined, type: "ok" | "err") {
    const all = await deps.sponsors.all();
    const byId = new Map(all.map((s) => [s.id, s]));
    const counter = await deps.store.getCounter(SPONSOR_COUNTER);
    const nextTeam = rotationPick(await activeSponsors(deps.sponsors, "team"), counter);
    const mainActive = await activeSponsors(deps.sponsors, "main");

    const sections = [];
    for (const list of SPONSOR_LISTS) {
      const entries = await deps.sponsors.entries(list);
      const max = SPONSOR_LIST_MAX_ACTIVE[list];
      const activeCount = entries.filter((e) => e.active).length;
      const missing = all.filter((s) => !entries.some((e) => e.sponsorId === s.id));
      const action = (id: string, act: string, label: string, opts: { disabled?: boolean; cls?: string; title?: string } = {}) =>
        html`<form class="inline" method="post" action="/admin/lists/${list}/${id}/${act}?anchor=${list}">
          <button type="submit" class="${opts.cls ?? ""}" title="${opts.title ?? label}" ${opts.disabled ? "disabled" : ""}>${label}</button>
        </form>`;
      const rows = entries.map((e, i) => {
        const s = byId.get(e.sponsorId);
        if (!s) return "";
        const full = max !== undefined && !e.active && activeCount >= max;
        return html`<tr class="${e.active ? "" : "inactive"}">
          <td class="dim">${i + 1}.</td>
          <td class="dim"><span class="logo"><img src="${logoUrl(s)}" alt="" /></span></td>
          <td class="name">
            <strong class="${e.active ? "" : "dim"}">${s.name}</strong>
            ${e.active ? html`<span class="badge on">aktiv</span>` : html`<span class="badge">inaktiv</span>`}
            ${list === "team" && nextTeam?.id === s.id ? html`<span class="badge next">nächster Beitrag</span>` : ""}
          </td>
          <td>
            <div class="actions">
              ${action(s.id, "up", "↑", { disabled: i === 0, title: "nach oben" })}
              ${action(s.id, "down", "↓", { disabled: i === entries.length - 1, title: "nach unten" })}
              ${e.active
                ? action(s.id, "deactivate", "Deaktivieren")
                : action(s.id, "activate", "Aktivieren", { disabled: full, title: full ? `Bereits ${max} aktiv` : "Aktivieren" })}
              ${action(s.id, "remove", "Entfernen", { cls: "danger", title: "Aus dieser Liste entfernen (Sponsor bleibt erhalten)" })}
            </div>
          </td>
        </tr>`;
      });
      sections.push(html`<section id="${list}">
        <h2>${SPONSOR_LIST_LABEL[list]} ${max !== undefined ? html`<small>(${activeCount}/${max} aktiv)</small>` : html`<small>(${activeCount} aktiv)</small>`}</h2>
        <p class="help">${LIST_HELP[list]}</p>
        ${list === "main"
          ? html`<div class="strip" title="Band der Weekend-Vorschau (vereinfacht)">
              ${mainActive.length ? mainActive.map((s) => html`<img src="${logoUrl(s)}" alt="${s.name}" />`) : html`<small>Keine aktiven Sponsoren: Die Vorschau erscheint ohne Sponsorenband.</small>`}
            </div>`
          : nextTeam
            ? ""
            : html`<div class="msg err">Kein aktiver Teamsponsor: Die Resultat-Slide erscheint ohne Sponsorband.</div>`}
        <table>${entries.length ? rows : html`<tr><td>Noch keine Sponsoren in dieser Liste.</td></tr>`}</table>
        ${missing.length
          ? html`<form class="add" method="post" action="/admin/lists/${list}/add?anchor=${list}">
              <select name="sponsor">${missing.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select>
              <button type="submit">Zur Liste hinzufügen</button>
            </form>`
          : ""}
      </section>`);
    }

    const memberships = new Map<string, SponsorList[]>();
    for (const list of SPONSOR_LISTS) for (const e of await deps.sponsors.entries(list)) memberships.set(e.sponsorId, [...(memberships.get(e.sponsorId) ?? []), list]);

    return page(
      "Sponsoren",
      html`<header>
          <h1>Sponsoren</h1>
          <form class="inline" method="post" action="/admin/logout"><small>${email}</small> <button type="submit">Abmelden</button></form>
        </header>
        ${msg ? html`<div class="msg ${type}">${msg}</div>` : ""}
        ${sections}

        <section id="all">
          <h2>Alle Sponsoren</h2>
          <p class="help">Bezeichnung und Logo gelten für beide Listen. Ein neues Logo wird automatisch zugeschnitten (weisser/transparenter Rand weg).</p>
          ${all.map(
            (s) => html`<div class="card">
              <span class="logo"><img src="${logoUrl(s)}" alt="" /></span>
              <div>
                <form method="post" action="/admin/sponsors/${s.id}?anchor=all" enctype="multipart/form-data">
                  <input type="text" name="name" value="${s.name}" required aria-label="Bezeichnung" />
                  <label><small>Neues Logo</small> <input type="file" name="logo" accept="image/png,image/jpeg" /></label>
                  <button type="submit">Speichern</button>
                </form>
                <div style="margin-top: 6px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
                  <small>${(memberships.get(s.id) ?? []).map((l) => SPONSOR_LIST_LABEL[l]).join(" · ") || "in keiner Liste"}</small>
                  <form class="inline" method="post" action="/admin/sponsors/${s.id}/delete?anchor=all" onsubmit="return confirm('${s.name.replace(/['\\]/g, "")} wirklich löschen?')">
                    <button type="submit" class="danger">Löschen</button>
                  </form>
                </div>
              </div>
            </div>`,
          )}
        </section>

        <section id="new">
          <h2>Neuer Sponsor</h2>
          <form method="post" action="/admin/sponsors?anchor=new" enctype="multipart/form-data" class="new">
            <label>Bezeichnung (erscheint in der Caption)<br /><input type="text" name="name" required style="width: 100%; max-width: 420px" /></label>
            <label>Logo (PNG oder JPEG, möglichst gross, transparent oder auf weiss)<br /><input type="file" name="logo" accept="image/png,image/jpeg" required /></label>
            <fieldset>
              ${SPONSOR_LISTS.map((l) => html`<label><input type="checkbox" name="lists" value="${l}" /> ${SPONSOR_LIST_LABEL[l]}</label>`)}
            </fieldset>
            <details>
              <summary><small>Erweitert</small></summary>
              <label><small>Schwelle für den Rand (0–255, Standard 235; bei grauem Hintergrund z. B. 200)</small><br /><input type="number" name="threshold" min="50" max="255" value="235" /></label>
            </details>
            <div><button class="primary" type="submit">Sponsor erfassen</button></div>
          </form>
        </section>`,
    );
  }

  return app;
}
