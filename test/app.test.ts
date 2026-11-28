import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { runScheduled } from "../src/job.js";
import { fakeDeps } from "./fakes.js";

async function setup() {
  const ctx = fakeDeps();
  const result = await runScheduled(ctx.deps);
  if (result.status !== "pending") throw new Error(result.status);
  return { ...ctx, run: result.run, app: createApp(ctx.deps) };
}

const form = (token: string) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ token }).toString(),
});

describe("Freigabe-Endpunkte", () => {
  it("zeigt per GET nur die Vorschau und veröffentlicht nichts (Link-Vorschauen in Mail/Slack)", async () => {
    const { app, run, instagram } = await setup();
    const res = await app.request(`/runs/${run.id}?token=${run.approvalToken}`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Auf Instagram veröffentlichen");
    expect(body).toContain(run.imageUrls[0]);
    expect(body).toContain("Torliste unvollständig");
    expect(instagram.posts).toEqual([]);
  });

  it("verweigert die Vorschau mit falschem Token", async () => {
    const { app, run } = await setup();
    expect((await app.request(`/runs/${run.id}?token=falsch`)).status).toBe(404);
    expect((await app.request(`/runs/${run.id}`)).status).toBe(404);
  });

  it("veröffentlicht per POST mit Token", async () => {
    const { app, run, instagram } = await setup();
    const res = await app.request(`/runs/${run.id}/publish`, form(run.approvalToken));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Veröffentlicht");
    expect(instagram.posts).toHaveLength(1);
  });

  it("veröffentlicht nicht mit falschem Token", async () => {
    const { app, run, instagram } = await setup();
    expect((await app.request(`/runs/${run.id}/publish`, form("falsch"))).status).toBe(400);
    expect(instagram.posts).toEqual([]);
  });

  it("verwirft per POST", async () => {
    const { app, run, store } = await setup();
    expect((await app.request(`/runs/${run.id}/reject`, form(run.approvalToken))).status).toBe(200);
    expect((await store.getRun(run.id))?.status).toBe("rejected");
  });

  it("maskiert HTML in Warnungen und Caption", async () => {
    const { app, run, store } = await setup();
    await store.saveRun({ ...run, warnings: ["<script>alert(1)</script>"], caption: "<b>x</b>" });
    const body = await (await app.request(`/runs/${run.id}?token=${run.approvalToken}`)).text();
    expect(body).not.toContain("<script>alert(1)</script>");
    expect(body).not.toContain("<b>x</b>");
  });
});
