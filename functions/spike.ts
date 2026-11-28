/**
 * Runtime-Test (Phase 5): Läuft das Rendern (Satori, resvg-wasm, jsquash) in der Neon-Function,
 * und ist ein Bild im öffentlichen Bucket ohne Anmeldung abrufbar? Wird nach dem Test wieder entfernt.
 */
import { AwsClient } from "aws4fetch";
import { DateTime } from "luxon";
import { Hono } from "hono";
import { ZONE } from "../src/config.js";
import { ASSETS } from "../src/assets.js";
import { renderJpeg } from "../src/render.js";
import { finalScoreSlide } from "../src/slides.js";
import { mapGameDetail, mapGameListPage, mapGameSummary } from "../src/swissunihockey.js";
import { slideElement } from "../src/templates/index.js";
import detailJson from "../fixtures/game-1104022.json" with { type: "json" };
import summaryJson from "../fixtures/game-1104022-summary.json" with { type: "json" };
import pagesJson from "../fixtures/games-club-35311-2026-all-pages.json" with { type: "json" };

const BUCKET = "slides";
const app = new Hono();

app.get("/", async (c) => {
  const t0 = performance.now();
  const fetchedAt = DateTime.fromISO("2026-11-28T16:20", { zone: ZONE });
  const listItem = (pagesJson as unknown[]).flatMap((p) => mapGameListPage(p, fetchedAt).games).find((g) => g.id === 1104022)!;
  const slide = finalScoreSlide({
    listItem,
    detail: mapGameDetail(1104022, detailJson, fetchedAt),
    summary: mapGameSummary(1104022, summaryJson),
    ownLogo: ASSETS.penguinsLogo(),
    opponentLogo: null,
  });
  const jpeg = await renderJpeg(slideElement(slide));
  const renderMs = Math.round(performance.now() - t0);

  const endpoint = process.env["AWS_ENDPOINT_URL_S3"];
  if (!endpoint) return c.json({ node: process.version, renderMs, bytes: jpeg.length, upload: "keine S3-Umgebungsvariablen" });
  const aws = new AwsClient({
    accessKeyId: process.env["AWS_ACCESS_KEY_ID"]!,
    secretAccessKey: process.env["AWS_SECRET_ACCESS_KEY"]!,
    region: process.env["AWS_REGION"] ?? "auto",
    service: "s3",
  });
  const url = `${endpoint.replace(/\/$/, "")}/${BUCKET}/spike/final-${Date.now()}.jpg`;
  const put = await aws.fetch(url, { method: "PUT", body: jpeg, headers: { "content-type": "image/jpeg" } });
  const anonymous = await fetch(url);
  return c.json({
    node: process.version,
    renderMs,
    bytes: jpeg.length,
    upload: { status: put.status, body: put.ok ? undefined : (await put.text()).slice(0, 300) },
    url,
    anonymousGet: { status: anonymous.status, contentType: anonymous.headers.get("content-type") },
  });
});

export default app;
