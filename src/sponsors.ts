import { assetBytes, assetDataUri, listAssets, pngSize } from "./assets.js";
import { PREVIEW_SPONSORS, RESULTS_SPONSOR_ROTATION, SPONSORS } from "./config.js";

/**
 * Sponsoren: Logos in assets/sponsors/, Namen und Listen in config.ts.
 * Resultat-Slide: pro veröffentlichtem Beitrag der nächste aus RESULTS_SPONSOR_ROTATION (Zähler in Postgres).
 */
export interface Sponsor {
  /** Dateiname ohne Endung, z. B. „raiffeisen“ */
  id: string;
  name: string;
  logo: string;
  /** Breite / Höhe */
  ratio: number;
}

/** Logo-Dateien in assets/sponsors/ (ohne Endung). */
export function sponsorIds(): string[] {
  return listAssets("sponsors")
    .filter((f) => f.endsWith(".png"))
    .map((f) => f.replace(/^sponsors\//, "").replace(/\.png$/, ""));
}

export function sponsor(id: string): Sponsor {
  const name = SPONSORS[id];
  if (!name) throw new Error(`Sponsor ${id} fehlt in SPONSORS (config.ts)`);
  const file = `sponsors/${id}.png`;
  const { width, height } = pngSize(assetBytes(file));
  return { id, name, logo: assetDataUri(file), ratio: width / height };
}

/** Sponsor der Resultat-Slide für einen Zählerstand (läuft im Kreis durch RESULTS_SPONSOR_ROTATION). */
export function sponsorAt(index: number): Sponsor {
  const list = RESULTS_SPONSOR_ROTATION;
  if (list.length === 0) throw new Error("RESULTS_SPONSOR_ROTATION ist leer");
  return sponsor(list[((index % list.length) + list.length) % list.length]!);
}

/** Sponsoren für das Band der Weekend-Vorschau. */
export function allSponsors(): Sponsor[] {
  return PREVIEW_SPONSORS.map(sponsor);
}
