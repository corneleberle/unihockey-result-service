import { DateTime } from "luxon";
import { ZONE } from "./config.js";
import type { GameListItem } from "./swissunihockey.js";

export interface Weekend {
  /** ISO yyyy-MM-dd */
  saturday: string;
  sunday: string;
}

/**
 * Das massgebliche Wochenende in Europe/Zurich.
 * Sonntag: dieses Wochenende (gestern + heute). Alle anderen Tage, auch Samstag:
 * das letzte vollständige Wochenende.
 */
export function lastWeekend(now: DateTime): Weekend {
  const local = now.setZone(ZONE).startOf("day");
  // Luxon: weekday 1 = Montag … 7 = Sonntag
  const sunday = local.weekday === 7 ? local : local.minus({ days: local.weekday });
  return { saturday: sunday.minus({ days: 1 }).toISODate()!, sunday: sunday.toISODate()! };
}

export interface WeekendSelection {
  /** Spiele am Wochenende mit Schlussresultat, chronologisch. */
  games: GameListItem[];
  /** Spiele am Wochenende ohne Schlussresultat (laufend, nicht erfasst). Für Warnungen. */
  pending: GameListItem[];
  /** Spiele mit unbekannter Datumsangabe. Könnten am Wochenende liegen, für Warnungen. */
  unknownDate: GameListItem[];
}

export function selectWeekendGames(games: GameListItem[], weekend: Weekend): WeekendSelection {
  const onWeekend = (g: GameListItem) =>
    g.date.kind === "date" && (g.date.date === weekend.saturday || g.date.date === weekend.sunday);
  const sortKey = (g: GameListItem) => `${g.date.kind === "date" ? g.date.date : ""} ${g.time ?? ""} ${g.id}`;
  const weekendGames = games.filter(onWeekend).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  return {
    games: weekendGames.filter((g) => g.result.final),
    pending: weekendGames.filter((g) => !g.result.final),
    unknownDate: games.filter((g) => g.date.kind === "unknown"),
  };
}

/**
 * Neon-Cron läuft nur in UTC. Der Trigger feuert Sonntagabend stündlich, hier wird geprüft,
 * ob es in Europe/Zurich die gewünschte Stunde ist (Sommer-/Winterzeit).
 */
export function isPublishHour(now: DateTime, hour = 20): boolean {
  const local = now.setZone(ZONE);
  return local.weekday === 7 && local.hour === hour;
}

/**
 * Das kommende bzw. laufende Wochenende (für die Weekend-Vorschau).
 * Samstag: heute + morgen. Sonntag: gestern + heute. Montag–Freitag: das nächste Wochenende.
 */
export function upcomingWeekend(now: DateTime): Weekend {
  const local = now.setZone(ZONE).startOf("day");
  const saturday = local.weekday === 7 ? local.minus({ days: 1 }) : local.plus({ days: (6 - local.weekday + 7) % 7 });
  return { saturday: saturday.toISODate()!, sunday: saturday.plus({ days: 1 }).toISODate()! };
}

export type ScheduledPost = "preview" | "results";

/** Uhrzeiten in Europe/Zurich (Entscheid 28.11.2026). */
export const SCHEDULE: Record<ScheduledPost, { weekday: number; hour: number }> = {
  preview: { weekday: 6, hour: 8 }, // Samstag 08:00
  results: { weekday: 7, hour: 20 }, // Sonntag 20:00
};

/**
 * Welcher Beitrag ist zu diesem Zeitpunkt fällig? Der Neon-Trigger feuert in beiden möglichen UTC-Stunden
 * (Sommer-/Winterzeit), nur eine davon trifft die Zürcher Uhrzeit.
 */
export function scheduledPost(now: DateTime): ScheduledPost | null {
  const local = now.setZone(ZONE);
  for (const [post, at] of Object.entries(SCHEDULE) as [ScheduledPost, { weekday: number; hour: number }][]) {
    if (local.weekday === at.weekday && local.hour === at.hour) return post;
  }
  return null;
}
