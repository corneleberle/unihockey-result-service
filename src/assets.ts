import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Statische Assets aus assets/. Werden einmal gelesen und als Data-URI an Satori übergeben.
 *
 * Lokal liegt dieses Modul in src/ → ../assets/. In der Neon-Function liegt das Bundle (index.mjs)
 * im Archiv-Root und assets/ daneben (siehe scripts/bundle-function.ts) → ./assets/.
 */
export function resolveBesideBundle(...candidates: URL[]): URL {
  const found = candidates.find((u) => existsSync(fileURLToPath(u)));
  if (!found) throw new Error(`Nicht gefunden: ${candidates.map((u) => fileURLToPath(u)).join(" | ")}`);
  return found;
}

let rootUrl: URL | undefined;
const root = () => (rootUrl ??= resolveBesideBundle(new URL("./assets/", import.meta.url), new URL("../assets/", import.meta.url)));

const cache = new Map<string, Buffer>();

export function assetBytes(path: string): Buffer {
  let b = cache.get(path);
  if (!b) {
    b = readFileSync(new URL(path, root()));
    cache.set(path, b);
  }
  return b;
}

export function toDataUri(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

export function assetDataUri(path: string): string {
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".jpg") ? "image/jpeg" : "image/svg+xml";
  return toDataUri(assetBytes(path), mime);
}

export const ASSETS = {
  penguinsLogo: () => assetDataUri("logos/penguins.png"),
  /** Vereinslogo vorab sauber auf 132×100 verkleinert (npm run scale-logo), für die Weekend-Posts */
  penguinsLogoSmall: () => assetDataUri("logos/penguins-small.png"),
  raiffeisen: () => assetDataUri("sponsors/raiffeisen.png"),
  hilpertshauser: () => assetDataUri("sponsors/hilpertshauser.png"),
  distressRed: () => assetDataUri("textures/distress-red.png"),
  distressDark: () => assetDataUri("textures/distress-dark.png"),
  backgroundRed: () => assetDataUri("textures/background-red.png"),
  brush: () => assetDataUri("textures/brush.png"),
};

/** Dateien eines Asset-Ordners, alphabetisch (z. B. „sponsors/“). */
export function listAssets(dir: string): string[] {
  const base = new URL(dir.endsWith("/") ? dir : `${dir}/`, root());
  return readdirSync(base)
    .filter((f) => !f.startsWith("."))
    .sort()
    .map((f) => `${dir.replace(/\/$/, "")}/${f}`);
}

/** Breite/Höhe eines PNG aus dem IHDR-Header (für Seitenverhältnisse von Logos). */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const sig = [0x89, 0x50, 0x4e, 0x47];
  if (!sig.every((b, i) => bytes[i] === b)) throw new Error("Kein PNG");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
