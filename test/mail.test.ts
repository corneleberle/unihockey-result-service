import { describe, expect, it } from "vitest";
import { errorMail, MailNotifier, previewMail, ResendSender, type MailMessage, type MailSender } from "../src/mail.js";
import type { Run } from "../src/ports.js";

const run: Run = {
  id: "run1",
  kind: "results",
  weekend: "2026-11-07",
  gameIds: [1104022],
  imageUrls: ["https://img.example/1.jpg", "https://img.example/2.jpg", "https://img.example/3.jpg", "https://img.example/4.jpg"],
  caption: "Resultate vom Wochenende 07./08.11.2026 🐧\n\n✅ 7:6 gegen <UHC> Löwen Bürglen",
  warnings: ["Spiel 1104025: Torliste unvollständig"],
  dropped: [],
  status: "pending",
  approvalToken: "TOKEN",
  createdAt: "2026-11-08T19:15:00Z",
};

describe("previewMail", () => {
  const mail = previewMail(run, "https://job.example/runs/run1?token=TOKEN");

  it("hat Betreff mit Warnhinweis, Datum und Anzahl Bilder", () => {
    expect(mail.subject).toBe("⚠️ Vorschau Instagram: Resultate 07.11.2026 (4 Bilder)");
  });

  it("enthält Link zur Freigabe-Seite, Vorschaubilder, Warnungen und Caption", () => {
    expect(mail.html).toContain('href="https://job.example/runs/run1?token=TOKEN"');
    for (const u of run.imageUrls) expect(mail.html).toContain(`src="${u}"`);
    expect(mail.html).toContain("Torliste unvollständig");
    expect(mail.text).toContain("Vorschau öffnen & freigeben: https://job.example/runs/run1?token=TOKEN");
  });

  it("maskiert HTML aus den Daten", () => {
    expect(mail.html).toContain("&lt;UHC&gt;");
    expect(mail.html).not.toContain("<UHC>");
  });

  it("verhindert Doppelversand pro Run", () => {
    expect(mail.idempotencyKey).toBe("preview-run1");
  });

  it("verzichtet ohne Warnungen auf das Warnsymbol", () => {
    expect(previewMail({ ...run, warnings: [] }, "https://x").subject).toBe("Vorschau Instagram: Resultate 07.11.2026 (4 Bilder)");
  });
});

describe("errorMail", () => {
  it("enthält Meldung und Details", () => {
    const m = errorMail("Daten konnten nicht geladen werden", new Error("403 Endpoint nicht erlaubt"));
    expect(m.subject).toBe("❌ Resultatservice: Daten konnten nicht geladen werden");
    expect(m.text).toContain("403 Endpoint nicht erlaubt");
  });
});

describe("ResendSender", () => {
  it("sendet an die Resend-API mit Idempotency-Key", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const sender = new ResendSender("re_KEY", "Resultate <resultate@example.ch>", async (url, init) => {
      calls.push({ url, init: init! });
      return new Response(JSON.stringify({ id: "mail-1" }));
    });
    await sender.send({ to: ["a@example.ch"], subject: "S", html: "<p>H</p>", text: "T", idempotencyKey: "preview-run1" });
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer re_KEY");
    expect(headers["idempotency-key"]).toBe("preview-run1");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      from: "Resultate <resultate@example.ch>",
      to: ["a@example.ch"],
      subject: "S",
      html: "<p>H</p>",
      text: "T",
    });
  });

  it("wirft bei Fehlern ohne den API-Key zu verraten", async () => {
    const sender = new ResendSender("re_KEY", "x@example.ch", async () => new Response('{"message":"domain not verified"}', { status: 403 }));
    const err = await sender.send({ to: ["a@example.ch"], subject: "S", html: "", text: "" }).catch((e: Error) => e);
    expect(String(err)).toContain("403");
    expect(String(err)).not.toContain("re_KEY");
  });
});

describe("MailNotifier", () => {
  it("schickt Vorschau, Erfolg und Fehler an alle Empfänger", async () => {
    const sent: MailMessage[] = [];
    const sender: MailSender = { send: async (m) => void sent.push(m) };
    const n = new MailNotifier(sender, ["a@example.ch", "b@example.ch"]);
    await n.preview(run, "https://x");
    await n.published({ ...run, status: "published", mediaId: "m1" });
    await n.error("Kaputt");
    expect(sent.map((m) => m.to)).toEqual([["a@example.ch", "b@example.ch"], ["a@example.ch", "b@example.ch"], ["a@example.ch", "b@example.ch"]]);
    expect(sent[1]!.subject).toBe("✅ Veröffentlicht: Resultate 07.11.2026");
  });

  it("verlangt mindestens einen Empfänger", () => {
    expect(() => new MailNotifier({ send: async () => {} }, [])).toThrow();
  });
});
