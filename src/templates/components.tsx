import type { CSSProperties, ReactNode } from "react";
import { ASSETS } from "../assets.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

export const STRIPES_WIDTH = 80;
export const BAR_HEIGHT = 140;

/** Grobe Breite eines Strings in Bebas Neue (Grossbuchstaben ≈ 0.4 em). Für automatische Schriftgrösse. */
export function fitFontSize(text: string, maxWidth: number, maxSize: number, em = 0.4): number {
  const width = text.length * em;
  return Math.max(12, Math.min(maxSize, Math.floor(maxWidth / Math.max(width, 0.01))));
}

/** Text auf Zeilen umbrechen (Wortgrenzen), mit geschätzter Breite wie fitFontSize. */
export function wrapLines(text: string, maxWidth: number, size: number, em = 0.4): string[] {
  const lines: string[] = [];
  let line = "";
  // Kurze Wörter nie allein auf eine Zeile: römische Ziffern („II“) und Einzelbuchstaben („B“) ans vorherige Wort,
  // kurze Vorsätze („4.“) ans nächste Wort binden
  const raw = text.split(/\s+/);
  const words: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    const isSuffix = /^(I|II|III|IV|V|VI|[A-Z])$/i.test(w);
    if (words.length && isSuffix) words[words.length - 1] += ` ${w}`;
    else if (w.replace(/\W/g, "").length <= 2 && i < raw.length - 1) raw[i + 1] = `${w} ${raw[i + 1]}`;
    else words.push(w);
  }
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && candidate.length * em * size > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Schriftgrösse und Zeilen für einen Namen: einzeilig, solange die Schrift höchstens auf
 * `minRatio` × maxSize schrumpft, sonst auf bis zu `maxLines` Zeilen (Grösse ≤ maxLineSize).
 * Bebas Neue misst gemessen ≈ 0.36 em pro Grossbuchstabe.
 */
export function fitLines(
  text: string,
  maxWidth: number,
  maxSize: number,
  { maxLines = 2, maxLineSize = maxSize, minSize = 24, minRatio = 0.75, em = 0.36 } = {},
): { size: number; lines: string[] } {
  const single = Math.min(maxSize, Math.floor(maxWidth / (text.length * em)));
  if (maxLines === 1 || single >= maxSize * minRatio) return { size: Math.max(minSize, single), lines: [text] };
  for (let size = maxLineSize; size > minSize; size -= 2) {
    const lines = wrapLines(text, maxWidth, size, em);
    if (lines.length <= maxLines && lines.every((l) => l.length * em * size <= maxWidth)) return { size, lines };
  }
  return { size: Math.max(minSize, single), lines: [text] };
}

/** Rot-weisse Diagonalstreifen am linken Rand, steil von links oben nach rechts unten (wie Referenz). */
export function Stripes({ width = STRIPES_WIDTH, height = SIZE }: { width?: number; height?: number }) {
  const period = 240;
  const stripe = period / 2;
  const drop = width * 2; // Steigung ≈ 2
  const polys: ReactNode[] = [];
  for (let y = -drop - period; y < height + period; y += period) {
    polys.push(
      <polygon
        key={y}
        points={`0,${y} ${width},${y + drop} ${width},${y + drop + stripe} 0,${y + stripe}`}
        fill={COLORS.white}
      />,
    );
  }
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", left: 0, top: 0 }}>
      <rect width={width} height={height} fill={COLORS.red} />
      {polys}
    </svg>
  );
}

/** Roter Hintergrund mit fleckiger Grunge-Textur. */
export function RedBackground({ height = SIZE }: { height?: number }) {
  return (
    <img
      src={ASSETS.backgroundRed()}
      width={SIZE}
      height={height}
      style={{ position: "absolute", left: 0, top: 0, objectFit: "cover" }}
    />
  );
}

/**
 * Text im Used-Look: Darüber liegen Sprenkel in der Hintergrundfarbe.
 * `offset` verschiebt die Textur, damit nicht jeder Schriftzug gleich aussieht.
 */
export function Distressed({
  children,
  on = "red",
  offset = [0, 0],
  style,
}: {
  children: ReactNode;
  on?: "red" | "dark";
  offset?: [number, number];
  style?: CSSProperties;
}) {
  return (
    // flexShrink 0: wegen overflow hidden würde Flexbox die Box sonst schmaler als den Text stauchen (abgeschnittene Buchstaben)
    <div style={{ display: "flex", position: "relative", overflow: "hidden", flexShrink: 0, ...style }}>
      {children}
      <img
        src={on === "red" ? ASSETS.distressRed() : ASSETS.distressDark()}
        width={SIZE}
        height={SIZE}
        style={{ position: "absolute", left: -offset[0], top: -offset[1] }}
      />
    </div>
  );
}

/** Dunkler Balken mit Liga-Bezeichnung. */
export function LeagueBar({ label, left = 0, width = SIZE - left }: { label: string; left?: number; width?: number }) {
  const size = fitFontSize(label, width - 80, 112);
  return (
    <div
      style={{
        position: "absolute",
        left,
        bottom: 0,
        width,
        height: BAR_HEIGHT,
        background: COLORS.dark,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Distressed on="dark" offset={[left, 300]}>
        <div style={{ fontFamily: FONTS.display, fontSize: size, color: COLORS.white, lineHeight: 1, paddingTop: size * 0.08 }}>
          {label}
        </div>
      </Distressed>
    </div>
  );
}

/** Weisses Sponsoren-Band mit beiden Logos. Logogrösse passt sich der verfügbaren Breite an. */
export function SponsorBand({ width, height, style }: { width: number; height: number; style?: CSSProperties }) {
  const RAIFFEISEN_RATIO = 1000 / 369;
  const HILPERTSHAUSER_RATIO = 1200 / 350;
  const padY = Math.round(height * 0.2);
  const padX = Math.round(width * 0.05);
  const gap = Math.round(width * 0.06);
  const logoHeight = Math.min(height - 2 * padY, (width - 2 * padX - gap) / (RAIFFEISEN_RATIO + HILPERTSHAUSER_RATIO));
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap,
        width,
        height,
        background: COLORS.white,
        ...style,
      }}
    >
      <img src={ASSETS.raiffeisen()} height={logoHeight} width={logoHeight * RAIFFEISEN_RATIO} />
      <img src={ASSETS.hilpertshauser()} height={logoHeight} width={logoHeight * HILPERTSHAUSER_RATIO} />
    </div>
  );
}

/** Logo auf weisser Kachel, damit dunkle Logos auf dunklem Grund sichtbar bleiben. */
export function LogoTile({ src, size, label }: { src: string | null; size: number; label: string }) {
  const pad = Math.round(size * 0.1);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        background: COLORS.white,
        borderRadius: 12,
        padding: pad,
      }}
    >
      {src ? (
        <img src={src} width={size - 2 * pad} height={size - 2 * pad} style={{ objectFit: "contain" }} />
      ) : (
        <div style={{ fontFamily: FONTS.display, fontSize: size * 0.3, color: COLORS.dark }}>{label.slice(0, 3)}</div>
      )}
    </div>
  );
}

/** Grundrahmen: rot, Textur, Streifen links. */
export function Frame({ children, height = SIZE, stripes = true }: { children: ReactNode; height?: number; stripes?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        position: "relative",
        width: SIZE,
        height,
        background: COLORS.red,
        fontFamily: FONTS.text,
        color: COLORS.white,
      }}
    >
      <RedBackground height={height} />
      {stripes ? <Stripes height={height} /> : null}
      {children}
    </div>
  );
}

/** Grosse Überschrift oben links, rechts optional ein Zusatz. */
export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        left: STRIPES_WIDTH + 40,
        right: 50,
        top: 40,
        height: 190,
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
      }}
    >
      <Distressed offset={[120, 40]}>
        <div style={{ fontFamily: FONTS.display, fontSize: 200, lineHeight: 0.8, paddingTop: 30 }}>{title}</div>
      </Distressed>
      {right}
    </div>
  );
}
