import { assetBytes, pngSize } from "./assets.js";
import { PREVIEW_SPONSORS, RESULTS_SPONSOR_ROTATION, SPONSOR_LIST_MAX_ACTIVE, SPONSORS, type SponsorList } from "./config.js";

/**
 * Sponsoren mit Logo und ihre Listen (Entscheid 04.12.2026), gepflegt über /admin.
 * Postgres-Variante: src/pg-sponsors.ts. Die Regeln (Höchstzahl aktiver Sponsoren, Reihenfolge) gelten in beiden Varianten.
 */

export interface SponsorRecord {
  id: string;
  name: string;
  /** Aufbereitetes Logo (Rand weggeschnitten, Transparenz erhalten), siehe src/logo.ts */
  logoPng: Uint8Array;
  width: number;
  height: number;
  /** ISO-Zeitpunkt der letzten Änderung (Cache-Schlüssel für Logo-URLs) */
  updatedAt: string;
}

export interface SponsorEntry {
  list: SponsorList;
  sponsorId: string;
  position: number;
  active: boolean;
}

export interface NewSponsor {
  name: string;
  logoPng: Uint8Array;
  width: number;
  height: number;
}

export interface SponsorRepo {
  /** Alle Sponsoren, alphabetisch */
  all(): Promise<SponsorRecord[]>;
  get(id: string): Promise<SponsorRecord | undefined>;
  /** Einträge einer Liste in ihrer Reihenfolge */
  entries(list: SponsorList): Promise<SponsorEntry[]>;
  create(sponsor: NewSponsor): Promise<string>;
  update(id: string, patch: Partial<NewSponsor>): Promise<boolean>;
  /** Löscht den Sponsor samt Listeneinträgen */
  delete(id: string): Promise<boolean>;
  /**
   * Hängt den Sponsor ans Ende der Liste. Aktiv, solange die Höchstzahl der Liste nicht erreicht ist, sonst inaktiv.
   * Gibt den Eintrag zurück, undefined wenn er schon in der Liste war.
   */
  addToList(id: string, list: SponsorList): Promise<SponsorEntry | undefined>;
  removeFromList(id: string, list: SponsorList): Promise<boolean>;
  /** false, wenn der Eintrag fehlt oder die Höchstzahl aktiver Sponsoren erreicht ist */
  setActive(id: string, list: SponsorList, active: boolean): Promise<boolean>;
  /** Mit dem vorherigen (-1) bzw. nächsten (+1) Eintrag tauschen */
  move(id: string, list: SponsorList, direction: -1 | 1): Promise<boolean>;
}

/** Sponsoren und Listen aus config.ts + assets/sponsors/ (Startdaten der Datenbank, lokale Vorschauen, Tests). */
export function seedSponsors(now = new Date().toISOString()): { sponsors: SponsorRecord[]; entries: SponsorEntry[] } {
  const ids = [...new Set([...PREVIEW_SPONSORS, ...RESULTS_SPONSOR_ROTATION])];
  const sponsors = ids.map((id) => {
    const name = SPONSORS[id];
    if (!name) throw new Error(`Sponsor ${id} fehlt in SPONSORS (config.ts)`);
    const logoPng = new Uint8Array(assetBytes(`sponsors/${id}.png`));
    return { id, name, logoPng, ...pngSize(logoPng), updatedAt: now };
  });
  const entries: SponsorEntry[] = [
    ...PREVIEW_SPONSORS.map((sponsorId, i) => ({ list: "main" as const, sponsorId, position: i + 1, active: true })),
    ...RESULTS_SPONSOR_ROTATION.map((sponsorId, i) => ({ list: "team" as const, sponsorId, position: i + 1, active: true })),
  ];
  return { sponsors, entries };
}

/** Kurze, zufällige ID für neue Sponsoren (die Startdaten behalten ihre sprechenden IDs). */
export function newSponsorId(): string {
  return `s-${crypto.randomUUID().slice(0, 8)}`;
}

export class MemorySponsorRepo implements SponsorRepo {
  readonly sponsors = new Map<string, SponsorRecord>();
  entryList: SponsorEntry[] = [];

  constructor(private readonly clock: () => string = () => new Date().toISOString()) {}

  /** Mit den Startdaten aus config.ts */
  static seeded(): MemorySponsorRepo {
    const repo = new MemorySponsorRepo();
    const seed = seedSponsors();
    for (const s of seed.sponsors) repo.sponsors.set(s.id, s);
    repo.entryList = seed.entries;
    return repo;
  }

  async all() {
    return [...this.sponsors.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
  }
  async get(id: string) {
    return this.sponsors.get(id);
  }
  async entries(list: SponsorList) {
    return this.entryList.filter((e) => e.list === list).sort((a, b) => a.position - b.position).map((e) => ({ ...e }));
  }
  async create(s: NewSponsor) {
    const id = newSponsorId();
    this.sponsors.set(id, { id, ...s, updatedAt: this.clock() });
    return id;
  }
  async update(id: string, patch: Partial<NewSponsor>) {
    const s = this.sponsors.get(id);
    if (!s) return false;
    this.sponsors.set(id, { ...s, ...patch, updatedAt: this.clock() });
    return true;
  }
  async delete(id: string) {
    this.entryList = this.entryList.filter((e) => e.sponsorId !== id);
    return this.sponsors.delete(id);
  }
  async addToList(id: string, list: SponsorList) {
    if (!this.sponsors.has(id) || this.entryList.some((e) => e.list === list && e.sponsorId === id)) return undefined;
    const inList = this.entryList.filter((e) => e.list === list);
    const max = SPONSOR_LIST_MAX_ACTIVE[list];
    const entry: SponsorEntry = {
      list,
      sponsorId: id,
      position: Math.max(0, ...inList.map((e) => e.position)) + 1,
      active: max === undefined || inList.filter((e) => e.active).length < max,
    };
    this.entryList.push(entry);
    return { ...entry };
  }
  async removeFromList(id: string, list: SponsorList) {
    const before = this.entryList.length;
    this.entryList = this.entryList.filter((e) => !(e.list === list && e.sponsorId === id));
    return this.entryList.length < before;
  }
  async setActive(id: string, list: SponsorList, active: boolean) {
    const entry = this.entryList.find((e) => e.list === list && e.sponsorId === id);
    if (!entry) return false;
    const max = SPONSOR_LIST_MAX_ACTIVE[list];
    if (active && !entry.active && max !== undefined) {
      if (this.entryList.filter((e) => e.list === list && e.active).length >= max) return false;
    }
    entry.active = active;
    return true;
  }
  async move(id: string, list: SponsorList, direction: -1 | 1) {
    const sorted = await this.entries(list);
    const i = sorted.findIndex((e) => e.sponsorId === id);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= sorted.length) return false;
    const a = this.entryList.find((e) => e.list === list && e.sponsorId === sorted[i]!.sponsorId)!;
    const b = this.entryList.find((e) => e.list === list && e.sponsorId === sorted[j]!.sponsorId)!;
    [a.position, b.position] = [b.position, a.position];
    return true;
  }
}
