/** Farben aus dem Referenzbild abgeschätzt (siehe CLAUDE.md, Design). Mit Vereins-CI abgleichen. */
export const COLORS = {
  red: "#C8392B",
  redDark: "#8E2219",
  dark: "#2B2523",
  white: "#FFFFFF",
  /** Gegentore, Nebeninfos */
  muted: "rgba(255,255,255,0.55)",
} as const;

export const SIZE = 1080;

export const FONTS = {
  display: "Bebas Neue",
  text: "Barlow Condensed",
} as const;
