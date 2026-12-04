/**
 * Neon Function „job“: Sonntagsjob, Freigabe-Seiten und Admin-Endpunkte.
 *
 * POST /                    Schedule-Trigger (Sa 06/07 und So 18/19 Uhr UTC, Code prüft Sa 08:00 / So 20:00 Zürich)
 * GET  /runs/:id?token=…    Freigabe-Seite (siehe src/app.ts), POST …/publish bzw. …/reject
 * POST /admin/run?kind=…&date=…  Beitrag (preview|results|detailed) für das Wochenende von date auslösen (Bearer ADMIN_TOKEN)
 * GET  /admin               Sponsoren-Verwaltung mit Login per Mail-Link (siehe src/admin.ts)
 * GET  /                    Weiterleitung auf /admin
 * GET  /health              Lebenszeichen
 */
import { timingSafeEqual } from "node:crypto";
import { DateTime } from "luxon";
import type { Context } from "hono";
import { adminEmailsFromEnv, createAdminApp, sessionSecretFromEnv } from "../src/admin.js";
import { createApp } from "../src/app.js";
import { toDataUri } from "../src/assets.js";
import { POST_MODE, ZONE } from "../src/config.js";
import { mailEnv } from "../src/env.js";
import { FACEBOOK_GRAPH_BASE, InstagramClient, refreshToken } from "../src/instagram.js";
import { runScheduled, type JobDeps } from "../src/job.js";
import { MailNotifier, ResendSender } from "../src/mail.js";
import { PgSponsorRepo } from "../src/pg-sponsors.js";
import { PgStore } from "../src/pg-store.js";
import { ConsoleNotifier, type PostKind } from "../src/ports.js";
import { S3ImageStorage } from "../src/s3-storage.js";
import { SwissUnihockeyClient } from "../src/swissunihockey.js";
import { renderSlide } from "../src/templates/index.js";

const SLUG = "job";
const BUCKET = "slides";
const env = process.env;

/** Neon-eigene Adresse dieser Function (*.neon.tech), bleibt auch mit eigener Domain erreichbar. */
function nativeUrl(): string | undefined {
  const branch = env["NEON_BRANCH_ID"];
  const suffix = env["NEON_FUNCTION_HOST_SUFFIX"];
  return branch && suffix ? `https://${branch}-${SLUG}${suffix.startsWith(".") ? suffix : `.${suffix}`}` : undefined;
}

/** Öffentliche URL für Links in Mails (Freigabe, Login): BASE_URL (eigene Domain), sonst die Neon-Adresse. */
function functionBaseUrl(): string {
  const url = env["BASE_URL"]?.replace(/\/$/, "") || nativeUrl();
  if (!url) throw new Error("BASE_URL oder NEON_BRANCH_ID/NEON_FUNCTION_HOST_SUFFIX fehlen");
  return url;
}

const logoCache = new Map<string, string | null>();
const mail = mailEnv(env);
const mailSender = mail ? new ResendSender(mail.RESEND_API_KEY, mail.MAIL_FROM) : undefined;

function buildDeps(): JobDeps {
  if (!env["DATABASE_URL"]) throw new Error("DATABASE_URL fehlt (Postgres im Branch aktiv?)");
  const instagramUserId = env["INSTAGRAM_USER_ID"];
  return {
    swiss: new SwissUnihockeyClient(),
    store: new PgStore(env["DATABASE_URL"]),
    sponsors: new PgSponsorRepo(env["DATABASE_URL"]),
    storage: S3ImageStorage.fromEnv(BUCKET, env),
    notifier: mail && mailSender ? new MailNotifier(mailSender, mail.MAIL_TO) : new ConsoleNotifier(),
    render: (slide) => renderSlide(slide),
    loadLogo: async (url) => {
      if (!url) return null;
      if (!logoCache.has(url)) {
        const res = await fetch(url).catch(() => undefined);
        const type = res?.headers.get("content-type") ?? "image/png";
        logoCache.set(url, res?.ok ? toDataUri(new Uint8Array(await res.arrayBuffer()), type) : null);
      }
      return logoCache.get(url) ?? null;
    },
    instagram: (accessToken) => {
      if (!instagramUserId) throw new Error("INSTAGRAM_USER_ID ist nicht gesetzt (Phase 4)");
      return new InstagramClient({
        userId: instagramUserId,
        accessToken,
        base: env["INSTAGRAM_GRAPH_BASE"] ?? FACEBOOK_GRAPH_BASE,
        ...(env["INSTAGRAM_API_VERSION"] ? { version: env["INSTAGRAM_API_VERSION"] } : {}),
      });
    },
    refreshToken: (token, now) => refreshToken(token, now),
    ...(env["INSTAGRAM_ACCESS_TOKEN"] ? { staticInstagramToken: env["INSTAGRAM_ACCESS_TOKEN"] } : {}),
    now: () => DateTime.now().setZone(ZONE),
    config: {
      baseUrl: functionBaseUrl(),
      // Freigabe ist Pflicht, bis REQUIRE_APPROVAL ausdrücklich auf "false" gesetzt wird
      requireApproval: env["REQUIRE_APPROVAL"] !== "false",
      mode: POST_MODE,
    },
  };
}

const deps = buildDeps();
const app = createApp(deps);

function isAdmin(c: Context): boolean {
  const expected = env["ADMIN_TOKEN"];
  const given = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || expected.length < 24) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

app.get("/health", (c) => c.json({ ok: true }));

// Sponsoren-Verwaltung (Login per Mail-Link). Ohne Secret für die Session bleibt sie aus.
const sessionSecret = sessionSecretFromEnv(env);
if (sessionSecret) {
  app.route(
    "/admin",
    createAdminApp({
      store: deps.store,
      sponsors: deps.sponsors,
      ...(mailSender ? { mail: mailSender } : {}),
      config: {
        baseUrl: deps.config.baseUrl,
        // Formulare von beiden Adressen annehmen (eigene Domain und Neon-Adresse)
        extraOrigins: [nativeUrl(), env["BASE_URL"]].filter((u): u is string => Boolean(u)),
        adminEmails: adminEmailsFromEnv(env),
        sessionSecret,
        secureCookie: true,
      },
    }),
  );
  // Startseite → Sponsoren-Verwaltung (POST / bleibt der Schedule-Trigger)
  app.get("/", (c) => c.redirect("/admin", 302));
} else {
  console.warn("Sponsoren-Verwaltung aus: SESSION_SECRET oder ADMIN_TOKEN fehlt");
}

// Schedule-Trigger. Ohne Authentifizierung (Neon schickt keine Credentials), aber harmlos:
// läuft nur zur Publikationsstunde, max. ein Run pro Wochenende, Zustellungen dürfen sich wiederholen.
app.post("/", async (c) => {
  if (!c.req.header("x-neon-trigger-invocation-id")) return c.json({ error: "Nur für den Schedule-Trigger" }, 400);
  const result = await runScheduled(deps);
  console.log(`Trigger: ${result.status}`);
  return c.json({ status: result.status, ...("run" in result ? { runId: result.run.id } : {}) });
});

app.post("/admin/run", async (c) => {
  if (!isAdmin(c)) return c.json({ error: "Nicht berechtigt" }, 401);
  const date = c.req.query("date");
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return c.json({ error: "date=yyyy-MM-dd" }, 400);
  const kindParam = c.req.query("kind");
  if (kindParam && !["preview", "results", "detailed"].includes(kindParam)) return c.json({ error: "kind=preview|results|detailed" }, 400);
  const kind = (kindParam ?? (POST_MODE === "simple" ? "results" : "detailed")) as PostKind;
  const ref = date ? DateTime.fromISO(date, { zone: ZONE }).set({ hour: 20, minute: 5 }) : DateTime.now().setZone(ZONE);
  // Abrufzeitpunkt für relative Daten der API bleibt „jetzt“
  const result = await runScheduled({ ...deps, now: () => ref, fetchedAt: () => DateTime.now().setZone(ZONE) }, { kind });
  if ("run" in result) {
    const { run } = result;
    return c.json({ status: result.status, runId: run.id, images: run.imageUrls, warnings: run.warnings, dropped: run.dropped });
  }
  return c.json(result);
});

export default app;
