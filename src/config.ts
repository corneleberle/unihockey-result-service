export const ZONE = "Europe/Zurich";

export const API_BASE = "https://wc.swissunihockey.ch";

export const CLUB_ID = 35311;

/**
 * Was produziert wird (Entscheid 28.11.2026: einfach starten).
 * - "simple":   Samstag 08:00 Weekend-Vorschau, Sonntag 20:00 Resultate (je eine Übersicht aller Spiele, 4:5)
 * - "detailed": Sonntag 20:00 Karussell mit Final Score, Tore, Tabelle, Junioren (1:1) – deaktiviert, Code bleibt erhalten
 */
export type PostMode = "simple" | "detailed";
export const POST_MODE: PostMode = "simple";

/**
 * Sponsoren-Listen (Entscheid 04.12.2026), gepflegt über die Admin-Oberfläche /admin (Postgres):
 * - "main": Haupt-, Textil- und Vereinssponsoren → gemeinsam im Band der Weekend-Vorschau, höchstens 4 aktiv
 * - "team": Teamsponsoren → Resultat-Slide, pro veröffentlichtem Beitrag der nächste (Rotation)
 * Ein Sponsor kann in beiden Listen stehen.
 */
export type SponsorList = "main" | "team";
export const SPONSOR_LISTS: readonly SponsorList[] = ["main", "team"];
export const SPONSOR_LIST_LABEL: Record<SponsorList, string> = {
  main: "Haupt-, Textil- und Vereinssponsoren",
  team: "Teamsponsoren",
};
/** Höchstzahl aktiver Sponsoren pro Liste (Platz im Band der Story), undefined = unbegrenzt */
export const SPONSOR_LIST_MAX_ACTIVE: Record<SponsorList, number | undefined> = { main: 4, team: undefined };

/**
 * Startdaten der Sponsoren (Stand 28.11.2026): werden beim ersten Zugriff in die leere Datenbank übernommen und
 * dienen lokalen Vorschauen und Tests. Danach gilt, was in /admin gepflegt ist.
 * Schlüssel = Dateiname ohne Endung in assets/sponsors/, Wert = Name für die Caption.
 */
export const SPONSORS: Record<string, string> = {
  raiffeisen: "Raiffeisenbank Regio Uzwil",
  hilpertshauser: "Hilpertshauser AG",
  "hermann-jost": "Hermann Jost AG",
  "willi-frehner": "Willi Frehner AG",
  industriepark: "Industriepark.sg",
  fobus: "Fobus Sicherheitstechnik AG",
  vettiger: "Vettiger Metallbau AG",
  scheiwiller: "Scheiwiller AG",
  wagner: "Wagner Holzbau",
  mobiliar: "die Mobiliar",
  "heinz-kaiser": "Heinz Kaiser AG",
  zueger: "Züger Frischkäse AG",
};

/** Startdaten Liste "team": Reihenfolge der Rotation auf der Resultat-Slide (Entscheid 28.11.2026). */
export const RESULTS_SPONSOR_ROTATION: readonly string[] = [
  "raiffeisen",
  "hilpertshauser",
  "hermann-jost",
  "willi-frehner",
  "industriepark",
  "fobus",
  "vettiger",
  "scheiwiller",
  "wagner",
  "mobiliar",
  "heinz-kaiser",
];

/** Startdaten Liste "main": diese Sponsoren stehen gemeinsam im Band der Weekend-Vorschau. */
export const PREVIEW_SPONSORS: readonly string[] = ["heinz-kaiser", "hilpertshauser", "raiffeisen", "zueger"];

/** Kategorie bestimmt die Darstellung im Karussell (siehe CLAUDE.md, Karussell-Struktur). */
export type TeamCategory = "herren" | "junioren";

export interface TeamConfig {
  teamId: number;
  /** Kurzname für Slides, z. B. „Herren 1. Liga“ oder „Junioren C“. */
  label: string;
  category: TeamCategory;
  /** Reihenfolge im Karussell, kleiner = weiter vorne. */
  order: number;
}

/** Teams Saison 2026/27. Team-IDs ändern sich pro Saison, jährlich über /teams?mode=by_club prüfen. */
export const TEAMS: readonly TeamConfig[] = [
  { teamId: 429450, label: "Herren 1. Liga", category: "herren", order: 1 },
  { teamId: 2127, label: "Herren 4. Liga", category: "herren", order: 2 },
  { teamId: 427742, label: "Junioren A", category: "junioren", order: 10 },
  { teamId: 428826, label: "Junioren B", category: "junioren", order: 11 },
  { teamId: 427635, label: "Junioren C", category: "junioren", order: 12 },
  { teamId: 432151, label: "Junioren D", category: "junioren", order: 13 },
  { teamId: 430461, label: "Junioren E", category: "junioren", order: 14 },
  { teamId: 432389, label: "Juniorinnen B", category: "junioren", order: 15 },
];

export function teamConfig(teamId: number): TeamConfig | undefined {
  return TEAMS.find((t) => t.teamId === teamId);
}
