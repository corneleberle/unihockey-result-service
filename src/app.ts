import { Hono } from "hono";
import { html, raw } from "hono/html";
import { publishRun, rejectRun, tokenMatches, type JobDeps } from "./job.js";
import { POST_KIND_LABEL, type Run } from "./ports.js";

/**
 * HTTP-Endpunkte für den Freigabeschritt.
 *
 * GET  /runs/:id?token=…          Vorschau mit Bildern, Caption, Warnungen und Buttons (veröffentlicht nichts!)
 * POST /runs/:id/publish           token im Formular → veröffentlichen
 * POST /runs/:id/reject            token im Formular → verwerfen
 *
 * Der Link aus Mail/Slack darf per GET nichts auslösen: Link-Vorschauen und Virenscanner rufen ihn automatisch auf.
 */
export function createApp(deps: JobDeps) {
  const app = new Hono();

  const page = (title: string, body: unknown) =>
    html`<!doctype html>
      <html lang="de">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>${title}</title>
          <style>
            body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 760px; padding: 16px; background: #f6f3f2; color: #2b2523; }
            h1 { font-size: 1.4rem; }
            .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 8px; }
            .grid img { width: 100%; border-radius: 4px; }
            pre { white-space: pre-wrap; background: #fff; padding: 12px; border-radius: 4px; }
            .warn { background: #fff4d6; padding: 8px 12px; border-radius: 4px; }
            .actions { display: flex; gap: 12px; margin: 24px 0; flex-wrap: wrap; }
            button { font-size: 1.1rem; padding: 12px 20px; border: 0; border-radius: 6px; cursor: pointer; }
            .publish { background: #c8392b; color: #fff; }
            .reject { background: #ddd; }
          </style>
        </head>
        <body>
          ${body}
        </body>
      </html>`;

  const getRunWithToken = async (id: string, token: string | undefined): Promise<Run | undefined> => {
    const run = await deps.store.getRun(id);
    return run && token && tokenMatches(run.approvalToken, token) ? run : undefined;
  };

  app.get("/runs/:id", async (c) => {
    const run = await getRunWithToken(c.req.param("id"), c.req.query("token"));
    if (!run) return c.html(page("Nicht gefunden", html`<h1>Link ungültig</h1>`), 404);
    const token = run.approvalToken;
    const actions =
      run.status === "pending"
        ? html`<div class="actions">
            <form method="post" action="/runs/${run.id}/publish">
              <input type="hidden" name="token" value="${token}" />
              <button class="publish" type="submit">Auf Instagram veröffentlichen</button>
            </form>
            <form method="post" action="/runs/${run.id}/reject">
              <input type="hidden" name="token" value="${token}" />
              <button class="reject" type="submit">Verwerfen</button>
            </form>
          </div>`
        : html`<p><strong>Status: ${run.status}</strong>${run.error ? ` – ${run.error}` : ""}</p>`;
    return c.html(
      page(
        `Vorschau ${run.weekend}`,
        html`<h1>${POST_KIND_LABEL[run.kind]} ${run.weekend}: ${run.imageUrls.length} Bilder</h1>
          ${run.warnings.length || run.dropped.length
            ? html`<div class="warn">
                ${raw(run.warnings.map((w) => `<div>⚠️ ${escapeHtml(w)}</div>`).join(""))}
                ${raw(run.dropped.map((d) => `<div>✂️ Weggelassen: ${escapeHtml(d)}</div>`).join(""))}
              </div>`
            : ""}
          <div class="grid">${raw(run.imageUrls.map((u) => `<img src="${escapeHtml(u)}" alt="" />`).join(""))}</div>
          ${run.caption ? html`<h2>Caption</h2><pre>${run.caption}</pre>` : html`<p>Wird als <strong>Story</strong> veröffentlicht (ohne Text, 24 Stunden sichtbar).</p>`}
          ${actions}
          <p><small>Instagram kennt keine Entwürfe: Nach dem Klick ist der Post sofort live.</small></p>`,
      ),
    );
  });

  app.post("/runs/:id/publish", async (c) => {
    const form = await c.req.parseBody();
    const token = typeof form["token"] === "string" ? form["token"] : "";
    const result = await publishRun(deps, c.req.param("id"), token);
    switch (result.status) {
      case "published":
      case "already-published":
        return c.html(page("Veröffentlicht", html`<h1>✅ Veröffentlicht</h1><p>Media-ID ${result.run.mediaId}</p>`));
      case "in-progress":
        return c.html(page("Läuft", html`<h1>⏳ Wird gerade veröffentlicht</h1><p>Bitte nicht erneut klicken.</p>`), 409);
      case "invalid":
        return c.html(page("Ungültig", html`<h1>Nicht möglich</h1><p>${result.reason}</p>`), 400);
      case "failed":
        return c.html(page("Fehler", html`<h1>❌ Fehlgeschlagen</h1><p>${result.error}</p>`), 502);
    }
  });

  app.post("/runs/:id/reject", async (c) => {
    const form = await c.req.parseBody();
    const token = typeof form["token"] === "string" ? form["token"] : "";
    const ok = await rejectRun(deps, c.req.param("id"), token);
    return ok
      ? c.html(page("Verworfen", html`<h1>Verworfen</h1><p>Es wurde nichts veröffentlicht.</p>`))
      : c.html(page("Nicht möglich", html`<h1>Nicht möglich</h1>`), 400);
  });

  return app;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}
