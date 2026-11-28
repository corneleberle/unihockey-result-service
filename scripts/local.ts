/**
 * Lokaler Probelauf des ganzen Jobs inkl. Freigabe-Seite. Instagram wird nur simuliert (Dry-Run), es wird nichts gepostet.
 *
 * npm run local                       → Wochenende vor jetzt
 * npm run local -- 2026-11-08         → Wochenende dieses Datums (Resultate bzw. ausführlich je nach POST_MODE)
 * npm run local -- 2026-11-14 --kind=preview → Weekend-Vorschau für das Wochenende ab diesem Datum
 *
 * Danach den ausgegebenen „Veröffentlichen“-Link im Browser öffnen.
 * Mit RESEND_API_KEY/MAIL_FROM/MAIL_TO in .env geht die Vorschau als echte Mail raus.
 */
import { serve } from "@hono/node-server";
import { DateTime } from "luxon";
import { createApp } from "../src/app.js";
import { POST_MODE, ZONE } from "../src/config.js";
import { approveUrl, runScheduled, type JobDeps } from "../src/job.js";
import { ConsoleNotifier, MemoryImageStorage, MemoryStore, type PostKind } from "../src/ports.js";
import { renderSlide } from "../src/templates/index.js";
import { SwissUnihockeyClient } from "../src/swissunihockey.js";
import { toDataUri } from "../src/assets.js";
import { loadDotEnv, mailEnv } from "../src/env.js";
import { MailNotifier, ResendSender } from "../src/mail.js";

const PORT = 8787;
const baseUrl = `http://localhost:${PORT}`;
const dateArg = process.argv.slice(2).find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const ref = dateArg ? DateTime.fromISO(dateArg, { zone: ZONE }).set({ hour: 20, minute: 5 }) : DateTime.now().setZone(ZONE);

loadDotEnv();
const mail = mailEnv();
// Achtung: Bilder liegen unter localhost → in der Mail nur sichtbar, wenn sie auf diesem Rechner geöffnet wird.
const notifier = mail ? new MailNotifier(new ResendSender(mail.RESEND_API_KEY, mail.MAIL_FROM), mail.MAIL_TO) : new ConsoleNotifier();
console.log(mail ? `Vorschau per Mail an ${mail.MAIL_TO.join(", ")}` : "Keine Mail-Konfiguration (.env): Vorschau auf der Konsole");

const store = new MemoryStore();
store.token = { accessToken: "DRY-RUN", expiresAt: DateTime.now().plus({ days: 50 }).toISO()! };
const storage = new MemoryImageStorage(`${baseUrl}/images/`);

const deps: JobDeps = {
  swiss: new SwissUnihockeyClient(),
  store,
  storage,
  notifier,
  render: (slide) => renderSlide(slide),
  loadLogo: async (url) => {
    if (!url) return null;
    const res = await fetch(url);
    return res.ok ? toDataUri(new Uint8Array(await res.arrayBuffer()), "image/png") : null;
  },
  instagram: () => ({
    publishImages: async (urls, caption) => {
      console.log(`\n[DRY-RUN] Instagram würde ${urls.length} Bilder posten:\n${caption}\n`);
      return "dry-run-media";
    },
    publishStory: async (url) => {
      console.log(`\n[DRY-RUN] Instagram würde eine Story posten: ${url}\n`);
      return "dry-run-story";
    },
  }),
  refreshToken: async (accessToken) => ({ accessToken, expiresAt: DateTime.now().plus({ days: 60 }).toISO()! }),
  now: () => ref,
  fetchedAt: () => DateTime.now().setZone(ZONE),
  config: { baseUrl, requireApproval: true, mode: POST_MODE },
};

const app = createApp(deps);
// Bilder lokal ausliefern (in Neon übernimmt das der Object Storage)
app.get("/images/*", (c) => {
  const key = c.req.path.replace(/^\/images\//, "");
  const file = storage.files.get(key);
  return file ? c.body(file.bytes as Uint8Array<ArrayBuffer>, 200, { "content-type": file.contentType }) : c.notFound();
});

serve({ fetch: app.fetch, port: PORT }, () => console.log(`Server: ${baseUrl}\n`));
const kindArg = process.argv.slice(2).find((a) => a.startsWith("--kind="))?.slice(7) as PostKind | undefined;
const result = await runScheduled(deps, kindArg ? { kind: kindArg } : { force: true });
if (result.status !== "pending") {
  console.log(`Ergebnis: ${JSON.stringify(result)}`);
  process.exit(0);
}
console.log(`\nFreigabe-Seite: ${approveUrl(deps.config, result.run)}\nBeenden mit Ctrl+C.`);
