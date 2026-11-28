import { readFileSync } from "node:fs";

/**
 * Statische Assets aus assets/. Werden einmal gelesen und als Data-URI an Satori übergeben.
 * Für die Neon-Function später ggf. durch gebündelte Assets ersetzen (siehe Offene Punkte).
 */
const root = new URL("../assets/", import.meta.url);

const cache = new Map<string, Buffer>();

export function assetBytes(path: string): Buffer {
  let b = cache.get(path);
  if (!b) {
    b = readFileSync(new URL(path, root));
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
  raiffeisen: () => assetDataUri("sponsors/raiffeisen.png"),
  hilpertshauser: () => assetDataUri("sponsors/hilpertshauser.png"),
  distressRed: () => assetDataUri("textures/distress-red.png"),
  distressDark: () => assetDataUri("textures/distress-dark.png"),
  backgroundRed: () => assetDataUri("textures/background-red.png"),
  brush: () => assetDataUri("textures/brush.png"),
};
