/**
 * Erzeugt die Grunge-Texturen als PNG unter assets/textures/ (deterministisch, fester Seed).
 * npm run textures
 *
 * Satori kann keine Filter/Blend-Modes. Der Used-Look entsteht deshalb, indem Sprenkel in der
 * Hintergrundfarbe über die weisse Schrift gelegt werden („Abrieb“).
 */
import { writeFileSync } from "node:fs";
import { COLORS } from "../src/templates/theme.js";
import { initRenderer, svgToPng } from "../src/render.js";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const gauss = (r: Rand) => (r() + r() + r() + r() - 2) / 2;

/** Unregelmässiger Fleck als Polygon. */
function blob(r: Rand, cx: number, cy: number, radius: number): string {
  const n = 6 + Math.floor(r() * 6);
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = radius * (0.45 + r() * 0.9);
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(" ")}"/>`;
}

/** Abrieb-Sprenkel: Cluster aus feinen Punkten, einzelne grössere Flecken, kurze Kratzer. */
function distressSvg(size: number, color: string, seed: number, density = 1): string {
  const r = rng(seed);
  const parts: string[] = [];
  const clusters = Math.round(140 * density);
  for (let c = 0; c < clusters; c++) {
    const cx = r() * size;
    const cy = r() * size;
    const spread = 6 + r() * 34;
    const dots = 8 + Math.floor(r() * 45);
    for (let i = 0; i < dots; i++) {
      parts.push(blob(r, cx + gauss(r) * spread, cy + gauss(r) * spread, 0.6 + r() * r() * 4.5));
    }
  }
  for (let i = 0; i < 1400 * density; i++) parts.push(blob(r, r() * size, r() * size, 0.5 + r() * 1.4));
  for (let i = 0; i < 60 * density; i++) parts.push(blob(r, r() * size, r() * size, 3 + r() * 7));
  for (let i = 0; i < 40 * density; i++) {
    const x = r() * size;
    const y = r() * size;
    const len = 8 + r() * 30;
    const a = (r() - 0.5) * 0.6;
    parts.push(
      `<line x1="${x}" y1="${y}" x2="${x + Math.cos(a) * len}" y2="${y + Math.sin(a) * len}" stroke="${color}" stroke-width="${(0.6 + r() * 1.4).toFixed(1)}" stroke-linecap="round"/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g fill="${color}">${parts.join("")}</g></svg>`;
}

/** Fleckige, dunklere Bereiche im roten Hintergrund (wie oben rechts in der Referenz). */
function backgroundSvg(size: number, seed: number): string {
  const r = rng(seed);
  const parts: string[] = [];
  for (let i = 0; i < 2600; i++) {
    // Dichte nimmt nach unten ab
    const y = Math.pow(r(), 1.8) * size;
    const x = r() * size;
    const op = (0.08 + r() * 0.22) * (1 - y / size);
    parts.push(`<g fill-opacity="${op.toFixed(2)}">${blob(r, x, y, 2 + r() * r() * 22)}</g>`);
  }
  for (let i = 0; i < 260; i++) {
    const y = Math.pow(r(), 1.5) * size * 0.5;
    const x = r() * size;
    const w = 20 + r() * 120;
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${(1 + r() * 3).toFixed(1)}" fill-opacity="${(0.08 + r() * 0.15).toFixed(2)}"/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g fill="${COLORS.redDark}">${parts.join("")}</g></svg>`;
}

/** Weisser Pinselstrich mit ausgefransten Rändern und Spritzern (Unterstreichung „FINAL SCORE“). */
function brushSvg(width: number, height: number, seed: number): string {
  const r = rng(seed);
  const parts: string[] = [];
  /** Strich von links (dünn, ausgefranst) nach rechts (dick, stumpf), leicht ansteigend. */
  const stroke = (x0: number, x1: number, y0: number, y1: number, thick: number) => {
    const steps = 120;
    const top: string[] = [];
    const bottom: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * thick * 0.25;
      const cap = Math.min(1, t / 0.05) * Math.min(1, (1 - t) / 0.015);
      const th = thick * (0.45 + 0.55 * t) * Math.sqrt(cap);
      top.push(`${x.toFixed(1)},${(y - th / 2 + (r() - 0.5) * 3).toFixed(1)}`);
      // Unterkante mit gelegentlichen „Tropfen“
      const drip = r() < 0.06 ? r() * thick * 0.35 : 0;
      bottom.unshift(`${x.toFixed(1)},${(y + th / 2 + (r() - 0.5) * 3 + drip).toFixed(1)}`);
    }
    parts.push(`<polygon points="${[...top, ...bottom].join(" ")}"/>`);
  };
  stroke(width * 0.02, width * 0.98, height * 0.46, height * 0.3, height * 0.5);
  stroke(width * 0.2, width * 0.78, height * 0.86, height * 0.74, height * 0.24);
  // Spritzer links unten und rechts
  for (let i = 0; i < 26; i++) parts.push(blob(r, width * (0.01 + r() * 0.1), height * (0.62 + r() * 0.36), 0.8 + r() * 3));
  for (let i = 0; i < 14; i++) parts.push(blob(r, width * (0.7 + r() * 0.12), height * (0.75 + r() * 0.22), 0.8 + r() * 2.5));
  const holes: string[] = [];
  for (let i = 0; i < 45; i++) holes.push(blob(r, r() * width, height * (0.2 + r() * 0.65), 0.6 + r() * 1.8));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <defs><mask id="m"><rect width="100%" height="100%" fill="white"/><g fill="black">${holes.join("")}</g></mask></defs>
  <g fill="${COLORS.white}" mask="url(#m)">${parts.join("")}</g></svg>`;
}

await initRenderer();
const out = (name: string, svg: string) => {
  writeFileSync(new URL(`../assets/textures/${name}`, import.meta.url), svgToPng(svg));
  console.log(`assets/textures/${name}`);
};
out("distress-red.png", distressSvg(1080, COLORS.red, 7));
out("distress-dark.png", distressSvg(1080, COLORS.dark, 11));
out("background-red.png", backgroundSvg(1080, 3));
out("brush.png", brushSvg(1000, 150, 5));
