import { CAPTION_MAX } from "./instagram.js";
import type { Decision } from "./swissunihockey.js";
import type { Slide } from "./slides.js";

export const HASHTAGS = ["#unihockey", "#floorball", "#flyingpenguins", "#niederwil", "#swissunihockey"];

function line(own: number, opp: number, opponent: string, decision: Decision): string {
  const icon = own > opp ? "✅" : own < opp ? "❌" : "➖";
  return `${icon} ${own}:${opp}${decision ? ` ${decision}` : ""} gegen ${opponent}`;
}

/**
 * Caption aus den Slides: pro Team ein Block mit den Resultaten aus Penguins-Sicht.
 * Keine Spielernamen (Junioren), nur Teams und Resultate.
 */
export function buildCaption(slides: Slide[], weekendLabel: string): string {
  const blocks = new Map<string, string[]>();
  const add = (title: string, text: string) => blocks.set(title, [...(blocks.get(title) ?? []), text]);

  for (const s of slides) {
    if (s.kind === "final") add(s.league, line(s.ownScore, s.opponentScore, s.opponent.name, s.decision));
    if (s.kind === "juniors") {
      for (const section of s.sections) {
        for (const g of section.games) {
          const home = g.ownSide === "home";
          add(
            section.category,
            line(home ? g.homeScore : g.awayScore, home ? g.awayScore : g.homeScore, home ? g.away : g.home, g.decision),
          );
        }
      }
    }
  }

  const parts = [`Resultate vom Wochenende ${weekendLabel} 🐧`];
  for (const [title, lines] of blocks) parts.push(`🏒 ${title}\n${lines.join("\n")}`);
  parts.push(HASHTAGS.join(" "));
  const caption = parts.join("\n\n");
  return caption.length <= CAPTION_MAX ? caption : `${caption.slice(0, CAPTION_MAX - 1)}…`;
}
