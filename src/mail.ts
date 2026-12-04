import { z } from "zod";
import { POST_KIND_LABEL, type Notifier, type Run } from "./ports.js";

/**
 * Benachrichtigung per Mail (Entscheid: Freigabe-Vorschau per Mail).
 * Versand über Resend (HTTP-API, kein SMTP → läuft auch in der Neon-Function).
 */

export interface MailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
  /** Verhindert Doppelversand bei Wiederholungen (Resend: Idempotency-Key, 24 h gültig) */
  idempotencyKey?: string;
}

export interface MailSender {
  send(message: MailMessage): Promise<void>;
}

export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;

export class ResendSender implements MailSender {
  constructor(
    private readonly apiKey: string,
    /** z. B. „Resultatservice <resultate@example.ch>“ – Domain muss bei Resend verifiziert sein */
    private readonly from: string,
    private readonly fetch: HttpFetch = (url, init) => globalThis.fetch(url, init),
  ) {}

  async send(m: MailMessage): Promise<void> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.apiKey}`,
      "content-type": "application/json",
    };
    if (m.idempotencyKey) headers["idempotency-key"] = m.idempotencyKey;
    const res = await this.fetch("https://api.resend.com/emails", {
      method: "POST",
      headers,
      body: JSON.stringify({ from: this.from, to: m.to, subject: m.subject, html: m.html, text: m.text }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Mailversand fehlgeschlagen: ${res.status} ${body.slice(0, 300)}`);
    }
    z.object({ id: z.string() }).parse(await res.json());
  }
}

// ---------------------------------------------------------------------------
// Inhalte
// ---------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const RED = "#C8392B";
const DARK = "#2B2523";

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#f6f3f2;font-family:Arial,Helvetica,sans-serif;color:${DARK}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3f2"><tr><td align="center" style="padding:16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:6px">
<tr><td style="background:${RED};color:#ffffff;padding:16px 20px;font-size:20px;font-weight:bold;border-radius:6px 6px 0 0">${esc(title)}</td></tr>
<tr><td style="padding:20px;font-size:15px;line-height:1.5">${body}</td></tr>
<tr><td style="padding:12px 20px;font-size:12px;color:#888">Resultatservice UHC Flying Penguins Niederwil</td></tr>
</table></td></tr></table></body></html>`;
}

function weekendLabel(run: Run): string {
  const [y, m, d] = run.weekend.split("-");
  return `${d}.${m}.${y}`;
}

export function previewMail(run: Run, approveUrl: string): Omit<MailMessage, "to"> {
  const notes = [...run.warnings.map((w) => `⚠️ ${w}`), ...run.dropped.map((d) => `✂️ Weggelassen: ${d}`)];
  const subject = `${notes.length ? "⚠️ " : ""}Vorschau Instagram: ${POST_KIND_LABEL[run.kind]} ${weekendLabel(run)} (${run.imageUrls.length} ${run.imageUrls.length === 1 ? "Bild" : "Bilder"})`;
  const thumbs = run.imageUrls
    .map(
      (u, i) =>
        `<td style="padding:4px" width="33%"><a href="${esc(u)}"><img src="${esc(u)}" width="180" alt="Bild ${i + 1}" style="display:block;width:100%;max-width:180px;border-radius:4px"></a></td>`,
    )
    .reduce<string[][]>((rows, cell, i) => {
      if (i % 3 === 0) rows.push([]);
      rows.at(-1)!.push(cell);
      return rows;
    }, [])
    .map((r) => `<tr>${r.join("")}</tr>`)
    .join("");
  const button = `<a href="${esc(approveUrl)}" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:6px">Vorschau öffnen &amp; freigeben</a>`;
  const html = layout(
    `${POST_KIND_LABEL[run.kind]} ${weekendLabel(run)}`,
    `<p>Der Beitrag ist bereit (${run.imageUrls.length} Bilder). Bitte prüfen und auf der Vorschauseite veröffentlichen oder verwerfen.</p>
${notes.length ? `<div style="background:#fff4d6;padding:10px 12px;border-radius:4px;margin:12px 0">${notes.map((n) => `<div>${esc(n)}</div>`).join("")}</div>` : ""}
<p style="margin:20px 0">${button}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${thumbs}</table>
${run.caption ? `<h3 style="margin:20px 0 8px">Caption</h3>
<div style="white-space:pre-wrap;background:#f6f3f2;padding:12px;border-radius:4px">${esc(run.caption)}</div>` : `<p style="font-size:13px;color:#888">Wird als Story veröffentlicht (ohne Text, 24 Stunden sichtbar).</p>`}
<p style="font-size:13px;color:#888">Instagram kennt keine Entwürfe: Nach dem Veröffentlichen ist der Post sofort live.</p>`,
  );
  const text = [
    `Vorschau ${POST_KIND_LABEL[run.kind]} ${weekendLabel(run)}: ${run.imageUrls.length} Bilder`,
    ...notes,
    "",
    `Vorschau öffnen & freigeben: ${approveUrl}`,
    "",
    "Bilder:",
    ...run.imageUrls,
    "",
    ...(run.caption ? ["Caption:", run.caption] : ["Story ohne Text, 24 Stunden sichtbar."]),
  ].join("\n");
  return { subject, html, text, idempotencyKey: `preview-${run.id}` };
}

export function publishedMail(run: Run): Omit<MailMessage, "to"> {
  const subject = `✅ Veröffentlicht: ${POST_KIND_LABEL[run.kind]} ${weekendLabel(run)}`;
  const html = layout(subject, `<p>Der Beitrag (${run.imageUrls.length} ${run.imageUrls.length === 1 ? "Bild" : "Bilder"}) ist auf Instagram live.</p><p style="font-size:13px;color:#888">Media-ID ${esc(run.mediaId ?? "")}</p>`);
  return { subject, html, text: `${subject}\n${run.imageUrls.length} Bilder, Media-ID ${run.mediaId ?? ""}`, idempotencyKey: `published-${run.id}` };
}

export function errorMail(message: string, details?: unknown): Omit<MailMessage, "to"> {
  const detailText =
    details === undefined
      ? ""
      : details instanceof Error
        ? `${details.message}\n${details.stack ?? ""}`
        : typeof details === "string"
          ? details
          : JSON.stringify(details, null, 2);
  const subject = `❌ Resultatservice: ${message.slice(0, 120)}`;
  const html = layout(
    "Fehler im Resultatservice",
    `<p>${esc(message)}</p>${detailText ? `<pre style="white-space:pre-wrap;background:#f6f3f2;padding:12px;border-radius:4px;font-size:12px">${esc(detailText.slice(0, 4000))}</pre>` : ""}<p>Es wurde nichts veröffentlicht, ausser die Meldung sagt ausdrücklich etwas anderes.</p>`,
  );
  return { subject, html, text: `${message}\n\n${detailText}`.trim() };
}

/** Login-Link für die Admin-Oberfläche (Sponsoren). */
export function loginMail(loginUrl: string, validMinutes: number): Omit<MailMessage, "to"> {
  const subject = "Anmeldung Resultatservice (Sponsoren)";
  const button = `<a href="${esc(loginUrl)}" style="display:inline-block;background:${RED};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:6px">Anmelden</a>`;
  const html = layout(
    subject,
    `<p>Mit diesem Link meldest du dich bei der Sponsoren-Verwaltung an. Er ist ${validMinutes} Minuten gültig und funktioniert nur einmal.</p>
<p style="margin:20px 0">${button}</p>
<p style="font-size:13px;color:#888">Du hast keine Anmeldung angefordert? Dann kannst du diese Mail ignorieren.</p>`,
  );
  const text = `${subject}

Anmelden (${validMinutes} Minuten gültig, nur einmal): ${loginUrl}

Nicht angefordert? Mail ignorieren.`;
  return { subject, html, text };
}

export class MailNotifier implements Notifier {
  constructor(
    private readonly sender: MailSender,
    private readonly to: string[],
  ) {
    if (to.length === 0) throw new Error("MailNotifier: keine Empfänger");
  }
  async preview(run: Run, approveUrl: string) {
    await this.sender.send({ to: this.to, ...previewMail(run, approveUrl) });
  }
  async published(run: Run) {
    await this.sender.send({ to: this.to, ...publishedMail(run) });
  }
  async error(message: string, details?: unknown) {
    await this.sender.send({ to: this.to, ...errorMail(message, details) });
  }
}
