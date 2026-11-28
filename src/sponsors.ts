import { assetBytes, assetDataUri, listAssets, pngSize } from "./assets.js";
import { SPONSOR_NAMES } from "./config.js";

/**
 * Sponsoren für die Resultat-Slide: alle PNGs in assets/sponsors/, alphabetisch.
 * Pro veröffentlichtem Resultatbeitrag kommt das nächste Logo an die Reihe (Zähler in Postgres).
 */
export interface Sponsor {
  /** Dateiname ohne Endung, z. B. „raiffeisen“ */
  id: string;
  name: string;
  logo: string;
  /** Breite / Höhe */
  ratio: number;
}

export function sponsorIds(): string[] {
  return listAssets("sponsors")
    .filter((f) => f.endsWith(".png"))
    .map((f) => f.replace(/^sponsors\//, "").replace(/\.png$/, ""));
}

export function sponsorAt(index: number): Sponsor {
  const ids = sponsorIds();
  if (ids.length === 0) throw new Error("Keine Sponsorenlogos in assets/sponsors/");
  const id = ids[((index % ids.length) + ids.length) % ids.length]!;
  const file = `sponsors/${id}.png`;
  const { width, height } = pngSize(assetBytes(file));
  return { id, name: SPONSOR_NAMES[id] ?? id, logo: assetDataUri(file), ratio: width / height };
}

/** Alle Sponsoren in fester (alphabetischer) Reihenfolge, z. B. für das Sponsorenband der Weekend-Vorschau. */
export function allSponsors(): Sponsor[] {
  return sponsorIds().map((_, i) => sponsorAt(i));
}
