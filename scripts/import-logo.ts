/**
 * Sponsorenlogo importieren: Rand (weiss oder transparent) wegschneiden, Transparenz behalten,
 * auf max. 1200 px Breite begrenzen, als PNG nach assets/sponsors/<id>.png schreiben.
 * npm run import-logo -- <datei.png|jpg> <id> [schwelle]
 * schwelle (0–255, Default 235): Pixel heller als das gelten als Rand. Bei grauem Rand tiefer setzen, z. B. 200.
 * Danach Namen in SPONSORS (src/config.ts) eintragen und Original nach docs/sponsor/ legen.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { initRenderer, svgToPng } from "../src/render.js";
import { Resvg } from "@resvg/resvg-wasm";

function imageSize(b: Uint8Array): { width: number; height: number; mime: string } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] === 0x89 && b[1] === 0x50) return { width: v.getUint32(16), height: v.getUint32(20), mime: "image/png" };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length; ) {
      if (b[i] !== 0xff) throw new Error("JPEG kaputt");
      const marker = b[i + 1]!;
      const len = v.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { height: v.getUint16(i + 5), width: v.getUint16(i + 7), mime: "image/jpeg" };
      }
      i += 2 + len;
    }
  }
  throw new Error("Nur PNG oder JPEG");
}

const [input, id, thresholdArg] = process.argv.slice(2);
const threshold = Number(thresholdArg ?? 235);
if (!input || !id || !/^[a-z0-9-]+$/.test(id)) throw new Error("Aufruf: npm run import-logo -- <datei> <id-in-kleinbuchstaben>");
const bytes = readFileSync(input);
const { width, height, mime } = imageSize(bytes);
const href = `data:${mime};base64,${bytes.toString("base64")}`;
await initRenderer();

// Auf Weiss rendern, um den Inhalt zu finden (transparent und weiss zählen beide als Rand)
const onWhite = new Resvg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/><image href="${href}" width="${width}" height="${height}"/></svg>`,
).render();
const px = onWhite.pixels;
let [x0, y0, x1, y1] = [width, height, -1, -1];
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (px[i]! < threshold || px[i + 1]! < threshold || px[i + 2]! < threshold) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
if (x1 < 0) throw new Error("Kein Inhalt gefunden");
const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.01);
x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
const cw = x1 - x0 + 1;
const ch = y1 - y0 + 1;
const scale = Math.min(1, 1200 / cw);
const ow = Math.round(cw * scale);
const oh = Math.round(ch * scale);

// Zuschnitt mit Transparenz (ohne weissen Hintergrund)
const png = svgToPng(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${ow}" height="${oh}" viewBox="${x0} ${y0} ${cw} ${ch}"><image href="${href}" width="${width}" height="${height}"/></svg>`,
);
const out = new URL(`../assets/sponsors/${id}.png`, import.meta.url);
writeFileSync(out, png);
console.log(`${id}: ${width}x${height} → Zuschnitt ${cw}x${ch} → ${ow}x${oh}, Verhältnis ${(ow / oh).toFixed(2)}`);
