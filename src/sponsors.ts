import { assetBytes, assetDataUri, listAssets, pngSize, toDataUri } from "./assets.js";
import { PREVIEW_SPONSORS, RESULTS_SPONSOR_ROTATION, SPONSORS, type SponsorList } from "./config.js";
import type { SponsorRecord, SponsorRepo } from "./sponsor-repo.js";

/**
 * Sponsoren für die Slides. Im Betrieb kommen sie aus der Datenbank (gepflegt in /admin, siehe sponsor-repo.ts):
 * - Weekend-Vorschau: alle aktiven der Liste "main"
 * - Resultat-Slide: pro veröffentlichtem Beitrag der nächste aktive der Liste "team" (Zähler in Postgres)
 * Die Funktionen ohne Repository (sponsor, sponsorAt, allSponsors) lesen die Startdaten aus config.ts
 * und assets/sponsors/ – für lokale Vorschauen und Tests.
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

export function toSponsor(r: SponsorRecord): Sponsor {
  return { id: r.id, name: r.name, logo: toDataUri(r.logoPng, "image/png"), ratio: r.width / r.height };
}

/** Aktive Sponsoren einer Liste in ihrer Reihenfolge. */
export async function activeSponsors(repo: SponsorRepo, list: SponsorList): Promise<SponsorRecord[]> {
  const entries = (await repo.entries(list)).filter((e) => e.active);
  const records = await Promise.all(entries.map((e) => repo.get(e.sponsorId)));
  return records.filter((r): r is SponsorRecord => r !== undefined);
}

/** Sponsor der Resultat-Slide für einen Zählerstand: läuft im Kreis durch die aktiven Teamsponsoren. */
export function rotationPick<T>(list: readonly T[], index: number): T | undefined {
  if (list.length === 0) return undefined;
  return list[((index % list.length) + list.length) % list.length];
}
