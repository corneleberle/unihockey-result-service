import type { ReactNode } from "react";
import { ASSETS } from "../assets.js";
import type { Sponsor } from "../sponsors.js";
import { PORTRAIT, STORY, type PreviewRow, type ResultRow, type ResultsSlide, type WeekendPreviewSlide } from "../weekend-posts.js";
import { Distressed, fitFontSize, fitLines, Frame } from "./components.js";
import { COLORS, FONTS } from "./theme.js";

/**
 * Weekend-Vorschau (Story 9:16) und Resultate (Feed 4:5): eine Zeile pro Spiel, in Penguins-CI mit schrägen Kanten
 * (wie Sponsorenband und Vereinslogo), keine Rundungen. Rot mit Textur, Anthrazit, Bebas Neue.
 * Ohne Diagonalstreifen am linken Rand (Entscheid 04.12.2026), Zeilen daher symmetrisch.
 */

const H = PORTRAIT.height;
const W = PORTRAIT.width;
const LEFT = 40;
const RIGHT = 40;
const ROW_W = W - LEFT - RIGHT;
const CENTER_W = 380;
const SIDE_W = (ROW_W - CENTER_W) / 2;

/**
 * Layout je nach Anzahl Spiele: bis 6 grosszügig, darüber kompakt (einzeiliger Titel, kleinere Fusszeile,
 * engere Zeilen), damit bis 12 Spiele auf eine Slide passen.
 */
interface Layout {
  dense: boolean;
  /** Unterkante des Zeilenbereichs (Default: Bildhöhe − footer) */
  rowsBottom?: number;
  titleSize: number;
  titleTop: number;
  subtitleTop: number;
  rowsTop: number;
  /** Platz unter den Zeilen (Vereinslogo bzw. Sponsorenband) */
  footer: number;
  gap: number;
  rowHeight: number;
}

function layout(n: number, kind: "preview" | "results"): Layout {
  const dense = n > 6;
  const base = dense
    ? { titleSize: 120, titleTop: 50, subtitleTop: kind === "preview" ? 168 : 168, rowsTop: 235, footer: 165, gap: 12 }
    : kind === "preview"
      ? { titleSize: 150, titleTop: 70, subtitleTop: 328, rowsTop: 405, footer: 230, gap: 20 }
      : { titleSize: 190, titleTop: 70, subtitleTop: 268, rowsTop: 405, footer: 260, gap: 20 };
  const area = H - base.rowsTop - base.footer;
  const rowHeight = Math.min(140, Math.floor((area - (n - 1) * base.gap) / Math.max(n, 1)));
  return { dense, ...base, rowHeight };
}

/** Titel zentriert; `inset` hält links Platz frei (Vereinslogo oben links). */
function Title({ lines, size, top, inset = 0 }: { lines: string[]; size: number; top: number; inset?: number }) {
  const width = ROW_W - 2 * inset;
  return (
    <Distressed offset={[140, 60]} style={{ position: "absolute", left: LEFT + inset, width, top, justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width, fontFamily: FONTS.display, fontSize: size, lineHeight: 0.85, paddingTop: size * 0.1, color: COLORS.white }}>
        {lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </div>
    </Distressed>
  );
}

function Subtitle({ text, top, size = 46 }: { text: string; top: number; size?: number }) {
  return (
    <div style={{ position: "absolute", left: LEFT, width: ROW_W, top, display: "flex", justifyContent: "center", fontFamily: FONTS.display, fontSize: size, color: COLORS.white, letterSpacing: 3 }}>
      {text}
    </div>
  );
}

function PageBadge({ page, pages, top = 40 }: { page: number; pages: number; top?: number }) {
  if (pages < 2) return null;
  return (
    <div style={{ position: "absolute", right: RIGHT, top, display: "flex", padding: "6px 18px 2px", background: COLORS.dark, transform: "skewX(-12deg)", fontFamily: FONTS.display, fontSize: 34, color: COLORS.white }}>
      {`${page}/${pages}`}
    </div>
  );
}

/** Text in einer Seitenspalte: Grossbuchstaben, gesperrt, bis zwei Zeilen. */
function SideText({ text, height, inset, side }: { text: string; height: number; inset: number; side: "left" | "right" }) {
  const max = Math.min(44, height * 0.4);
  // Abstand zu den schrägen Kanten; Teambezeichnung links möglichst einzeilig
  const fit = fitLines(text.toUpperCase(), SIDE_W - inset - 40, max, {
    maxLines: 2,
    maxLineSize: Math.floor(height * 0.36),
    minSize: height < 80 ? 16 : 22,
    minRatio: side === "left" ? 0.7 : 0.85,
    em: 0.42,
  });
  // rechte Spalte: beide Kanten schräg (Mittelstück und Zeilenende) → beidseitig Abstand
  const padding = side === "left" ? `0 ${inset / 3}px 0 ${inset}px` : `0 ${inset * 0.8}px`;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: SIDE_W, height, padding, fontFamily: FONTS.display, color: COLORS.white, letterSpacing: height < 80 ? 2 : 3 }}>
      {fit.lines.map((l, i) => (
        <div key={i} style={{ fontSize: fit.size, lineHeight: 1, whiteSpace: "nowrap", paddingTop: 2 }}>
          {l}
        </div>
      ))}
    </div>
  );
}

/** Parallelogramm als SVG-Hintergrund (schräge Kanten wie Streifen und Sponsorenband, keine Rundungen). */
function Slant({ x, width, height, slant, color }: { x: number; width: number; height: number; slant: number; color: string }) {
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", left: x, top: 0 }}>
      <polygon points={`${slant},0 ${width},0 ${width - slant},${height} 0,${height}`} fill={color} />
    </svg>
  );
}

/** Zeile: anthrazitfarbenes Parallelogramm, roter Akzent links, weisses Mittelstück mit dunkler Schrift. */
function Row({ left, center, right, height }: { left: string; center: ReactNode; right: string; height: number }) {
  const slant = Math.round(height * 0.32);
  const centerX = SIDE_W;
  return (
    <div style={{ display: "flex", position: "relative", width: ROW_W, height }}>
      <Slant x={0} width={ROW_W} height={height} slant={slant} color={COLORS.dark} />
      <Slant x={8} width={slant + 12} height={height} slant={slant} color={COLORS.white} />
      <Slant x={16} width={slant + 12} height={height} slant={slant} color={COLORS.dark} />
      <Slant x={centerX - slant / 2} width={CENTER_W + slant} height={height} slant={slant} color={COLORS.white} />
      <div style={{ position: "absolute", left: 0, top: 0, display: "flex", width: ROW_W, height }}>
        <SideText text={left} height={height} inset={slant} side="left" />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: CENTER_W, height }}>
          {center}
        </div>
        <SideText text={right} height={height} inset={slant} side="right" />
      </div>
    </div>
  );
}

function Rows({ children, l }: { children: ReactNode; l: Layout }) {
  return (
    <div style={{ position: "absolute", left: LEFT, top: l.rowsTop, width: ROW_W, height: (l.rowsBottom ?? H - l.footer) - l.rowsTop, display: "flex", flexDirection: "column", justifyContent: "center", gap: l.gap }}>
      {children}
    </div>
  );
}

function PreviewCenter({ row, height }: { row: PreviewRow; height: number }) {
  const place = [row.venue, row.city].filter(Boolean).join(", ").toUpperCase();
  const when = `${row.day} ${row.time ?? ""}`.trim();
  const vs = row.home ? "VS" : "@";
  if (height < 100) {
    // kompakt: Halle oben, darunter „SA 12:40 · VS“ in einer Zeile
    const size = Math.round(height * 0.42);
    return (
      <>
        <div style={{ fontFamily: FONTS.text, fontWeight: 600, fontSize: fitFontSize(place, CENTER_W - 70, Math.min(20, height * 0.26), 0.5), letterSpacing: 1, color: COLORS.dark, whiteSpace: "nowrap" }}>
          {place}
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 14, fontFamily: FONTS.display, fontSize: size, lineHeight: 1, letterSpacing: 2, color: COLORS.dark, paddingTop: 2 }}>
          <span>{when}</span>
          <span style={{ color: COLORS.red }}>{vs}</span>
        </div>
      </>
    );
  }
  return (
    <>
      <div style={{ fontFamily: FONTS.text, fontWeight: 600, fontSize: fitFontSize(place, CENTER_W - 90, 24, 0.5), letterSpacing: 1.5, color: COLORS.dark, whiteSpace: "nowrap" }}>
        {place}
      </div>
      <div style={{ fontFamily: FONTS.display, fontSize: height * 0.36, lineHeight: 1, color: COLORS.red, paddingTop: 4 }}>{vs}</div>
      <div style={{ fontFamily: FONTS.display, fontSize: 34, letterSpacing: 2, color: COLORS.dark }}>{when}</div>
    </>
  );
}

/**
 * Resultat: eigene Zahl rechtsbündig, „VS“ in fester Spalte, Gegnerzahl linksbündig →
 * „VS“ steht in allen Zeilen exakt untereinander (Mitte des weissen Felds).
 */
function ResultCenter({ row, height }: { row: ResultRow; height: number }) {
  const size = Math.min(92, height * 0.72);
  const vsW = size * 0.75;
  const scoreW = (CENTER_W - vsW) / 2 - 20;
  return (
    <div style={{ display: "flex", alignItems: "center", width: CENTER_W, justifyContent: "center", fontFamily: FONTS.display, color: COLORS.dark, paddingTop: 6 }}>
      <div style={{ display: "flex", justifyContent: "flex-end", width: scoreW, fontSize: size, lineHeight: 1 }}>{String(row.ownScore)}</div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: vsW }}>
        <div style={{ fontSize: size * 0.38, color: COLORS.red, lineHeight: 1 }}>VS</div>
        {row.decision ? <div style={{ fontSize: size * 0.26, color: COLORS.dark, opacity: 0.6, lineHeight: 1 }}>{row.decision.toUpperCase()}</div> : null}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-start", width: scoreW, fontSize: size, lineHeight: 1 }}>{String(row.opponentScore)}</div>
    </div>
  );
}

const LOGO_W = 132;
const LOGO_H = 100;
/** Titel-Box beginnt etwas über der Schrift (Zeilenhöhe/Padding) → so weit nach oben schieben, dass die Schrift den Block beginnt. */
const STORY_TITLE_OFFSET = -13;

/**
 * Vereinslogo klein oben links, bündig am oberen Bildrand, ohne zusätzliche weisse Kachel
 * (nach dem Titel rendern, damit die Titel-Textur nicht darüber liegt).
 */
function ClubLogo() {
  // Datei liegt bereits in genau dieser Grösse vor → resvg zeichnet 1:1, schräge Kanten bleiben glatt
  return <img src={ASSETS.penguinsLogoSmall()} width={LOGO_W} height={LOGO_H} style={{ position: "absolute", left: LEFT, top: 0 }} />;
}

/** Weisses Band unten mit allen Sponsoren nebeneinander, jedes Logo in eine gleich grosse Box eingepasst. */
function SponsorStrip({ sponsors, height }: { sponsors: Sponsor[]; height: number }) {
  if (sponsors.length === 0) return null;
  const width = W;
  const gap = 36;
  const labelH = 34;
  const boxW = (width - 80 - gap * (sponsors.length - 1)) / Math.max(sponsors.length, 1);
  const boxH = height - labelH - 44;
  return (
    <div style={{ position: "absolute", left: 0, bottom: 0, width, height, background: COLORS.white, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10 }}>
      <div style={{ fontFamily: FONTS.text, fontWeight: 600, fontSize: 22, letterSpacing: 4, color: COLORS.dark }}>UNSERE SPONSOREN</div>
      <div style={{ display: "flex", alignItems: "center", gap }}>
        {sponsors.map((sp) => {
          const h = Math.min(boxH, boxW / sp.ratio);
          return (
            <div key={sp.id} style={{ display: "flex", alignItems: "center", justifyContent: "center", width: boxW, height: boxH }}>
              <img src={sp.logo} height={h} width={h * sp.ratio} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Story-Layout (9:16). Instagram verdeckt oben (Fortschrittsbalken, Profil) und unten (Antwortfeld) je ca. 250 px →
 * Titel und Zeilen liegen dazwischen. Vereinslogo und Sponsorenband sitzen bewusst ganz am Rand
 * (Entscheid 04.12.2026), auch wenn Instagram sie dort teilweise überdeckt.
 */
const SAFE_TOP = 250;
const SAFE_BOTTOM = 250;

const STORY_STRIP_H = 210;

/**
 * Titel, Datum und Zeilen bilden einen Block, der zwischen Vereinslogo (oben) und Sponsorenband (unten) vertikal
 * eingemittet ist (Entscheid 04.12.2026). Der Block bleibt dabei in der sicheren Zone: Die Mitte liegt bei
 * (LOGO_H + Bandoberkante) / 2, also darf er höchstens 2 × (Mitte − SAFE_TOP) hoch sein; sonst werden die Zeilen enger.
 */
function storyLayout(n: number): Layout {
  const head = 360; // Titel (2 Zeilen) + Datum bis zur ersten Zeile
  const center = (LOGO_H + STORY.height - STORY_STRIP_H) / 2;
  const maxBlock = Math.min(2 * (center - SAFE_TOP), 2 * (STORY.height - SAFE_BOTTOM - center));
  const gap = n > 8 ? 12 : 20;
  const rowHeight = Math.min(150, Math.floor((maxBlock - head - (n - 1) * gap) / Math.max(n, 1)));
  const rowsH = n * rowHeight + (n - 1) * gap;
  const top = Math.round(center - (head + rowsH) / 2);
  const rowsTop = top + head;
  return { dense: false, titleSize: 150, titleTop: top + STORY_TITLE_OFFSET, subtitleTop: top + 275, rowsTop, rowsBottom: rowsTop + rowsH, footer: 0, gap, rowHeight };
}

export function WeekendPreview({ slide }: { slide: WeekendPreviewSlide }) {
  const l = storyLayout(slide.rows.length);
  return (
    <Frame height={STORY.height} stripes={false}>
      <Title lines={["WEEKEND", "VORSCHAU"]} size={l.titleSize} top={l.titleTop} inset={120} />
      <Subtitle text={slide.weekend} top={l.subtitleTop} />
      <ClubLogo />
      <PageBadge page={slide.page} pages={slide.pages} top={SAFE_TOP} />
      <Rows l={l}>
        {slide.rows.map((r, i) => (
          <Row key={i} left={r.category} center={<PreviewCenter row={r} height={l.rowHeight} />} right={r.opponent} height={l.rowHeight} />
        ))}
      </Rows>
      <SponsorStrip sponsors={slide.sponsors} height={STORY_STRIP_H} />
    </Frame>
  );
}

export function Results({ slide }: { slide: ResultsSlide }) {
  const l = layout(slide.rows.length, "results");
  // Logo in eine Box einpassen: breite Logos füllen die Breite, eher quadratische (z. B. Züger) die Höhe
  const box = l.dense ? { w: 420, h: 95 } : { w: 560, h: 140 };
  const sponsor = slide.sponsor;
  const logoH = sponsor ? Math.min(box.h, box.w / sponsor.ratio) : 0;
  const band = l.dense ? 150 : 220;
  return (
    <Frame height={H} stripes={false}>
      <Title lines={["RESULTATE"]} size={l.titleSize} top={l.titleTop} />
      <Subtitle text={slide.weekend} top={l.subtitleTop} size={l.dense ? 40 : 46} />
      <ClubLogo />
      <PageBadge page={slide.page} pages={slide.pages} />
      <Rows l={l}>
        {slide.rows.map((r, i) => (
          <Row key={i} left={r.category} center={<ResultCenter row={r} height={l.rowHeight} />} right={r.opponent} height={l.rowHeight} />
        ))}
      </Rows>
      {sponsor ? (
        <div style={{ position: "absolute", left: 0, bottom: 0, width: W, height: band, background: COLORS.white, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: l.dense ? 6 : 10 }}>
          <div style={{ fontFamily: FONTS.text, fontWeight: 600, fontSize: l.dense ? 20 : 24, letterSpacing: 4, color: COLORS.dark }}>PRÄSENTIERT VON</div>
          <img src={sponsor.logo} height={logoH} width={logoH * sponsor.ratio} style={{ objectFit: "contain" }} />
        </div>
      ) : null}
    </Frame>
  );
}
