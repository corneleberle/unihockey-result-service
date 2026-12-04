/**
 * Logo sauber auf eine feste Pixelgrösse verkleinern (Flächenmittel mit vormultipliziertem Alpha).
 * resvg verkleinert grosse Bilder beim Rendern ohne richtige Glättung → schräge Kanten werden treppig.
 * Ein Bild, das bereits in Zielgrösse vorliegt, wird 1:1 gezeichnet und bleibt glatt.
 * npm run scale-logo -- <quelle.png> <ziel.png> <breite> <höhe>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-wasm";
import { initRenderer } from "../src/render.js";

const [input, output, wArg, hArg] = process.argv.slice(2);
const tw = Number(wArg);
const th = Number(hArg);
if (!input || !output || !(tw > 0) || !(th > 0)) throw new Error("Aufruf: npm run scale-logo -- <quelle.png> <ziel.png> <breite> <höhe>");

const bytes = readFileSync(input);
const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
if (bytes[0] !== 0x89 || bytes[1] !== 0x50) throw new Error("Nur PNG");
const sw = v.getUint32(16);
const sh = v.getUint32(20);

// PNG über resvg dekodieren (1:1, keine Skalierung)
await initRenderer();
const src = new Resvg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${sw}" height="${sh}"><image href="data:image/png;base64,${bytes.toString("base64")}" width="${sw}" height="${sh}"/></svg>`,
).render().pixels;

// Flächenmittel: jedes Zielpixel deckt ein Rechteck im Quellbild ab, Randpixel anteilig
const out = new Uint8Array(tw * th * 4);
const sx = sw / tw;
const sy = sh / th;
for (let y = 0; y < th; y++) {
  const y0 = y * sy;
  const y1 = y0 + sy;
  for (let x = 0; x < tw; x++) {
    const x0 = x * sx;
    const x1 = x0 + sx;
    let r = 0, g = 0, b = 0, a = 0, area = 0;
    for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
      const wy = Math.min(y1, yy + 1) - Math.max(y0, yy);
      for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
        const w = (Math.min(x1, xx + 1) - Math.max(x0, xx)) * wy;
        const i = (yy * sw + xx) * 4;
        const al = (src[i + 3]! / 255) * w;
        r += src[i]! * al;
        g += src[i + 1]! * al;
        b += src[i + 2]! * al;
        a += al;
        area += w;
      }
    }
    const o = (y * tw + x) * 4;
    if (a > 0) {
      out[o] = Math.round(r / a);
      out[o + 1] = Math.round(g / a);
      out[o + 2] = Math.round(b / a);
    }
    out[o + 3] = Math.round((a / area) * 255);
  }
}

// PNG schreiben (RGBA, 8 bit, Filter 0)
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(tw, 0);
ihdr.writeUInt32BE(th, 4);
ihdr[8] = 8; // Bittiefe
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc(th * (tw * 4 + 1));
for (let y = 0; y < th; y++) Buffer.from(out.buffer, y * tw * 4, tw * 4).copy(raw, y * (tw * 4 + 1) + 1);
writeFileSync(
  output,
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array())]),
);
console.log(`${output}: ${tw}×${th} aus ${sw}×${sh}`);
