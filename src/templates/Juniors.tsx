import type { JuniorGameView, JuniorsSlide } from "../slides.js";
import { fitLines, Frame, Header, SponsorBand, STRIPES_WIDTH } from "./components.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

const TOP = 270;
const LEFT = STRIPES_WIDTH + 40;
const WIDTH = SIZE - LEFT - 50;
const BAND = 150;
const BOTTOM = SIZE - BAND - 30;

const TILE = 180;
const VS = 64;
const GAP = 24;
const NAME_WIDTH = (WIDTH - TILE - VS - GAP) / 2;
const TITLE_HEIGHT = 50;

function outcome(g: JuniorGameView): "win" | "draw" | "loss" {
  const own = g.ownSide === "home" ? g.homeScore : g.awayScore;
  const opp = g.ownSide === "home" ? g.awayScore : g.homeScore;
  return own > opp ? "win" : own < opp ? "loss" : "draw";
}

function TeamName({ name, height, align }: { name: string; height: number; align: "left" | "right" }) {
  const max = Math.min(40, height * 0.5);
  const fit = fitLines(name.toUpperCase(), NAME_WIDTH, max, {
    maxLines: height > 60 ? 2 : 1,
    maxLineSize: Math.floor(height * 0.4),
    minSize: 22,
    minRatio: 0.9,
    em: 0.38,
  });
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: align === "left" ? "flex-start" : "flex-end",
        width: NAME_WIDTH,
        fontFamily: FONTS.display,
        paddingTop: 4,
      }}
    >
      {fit.lines.map((line, i) => (
        <div key={i} style={{ fontSize: fit.size, lineHeight: 0.95, whiteSpace: "nowrap" }}>
          {line}
        </div>
      ))}
    </div>
  );
}

function GameRow({ g, height }: { g: JuniorGameView; height: number }) {
  const o = outcome(g);
  const font = Math.min(56, height * 0.6);
  return (
    <div style={{ display: "flex", alignItems: "center", height, borderBottom: "2px solid rgba(255,255,255,0.2)" }}>
      <TeamName name={g.home} height={height} align="right" />
      <div style={{ display: "flex", justifyContent: "center", width: VS, fontFamily: FONTS.display, fontSize: 30, color: COLORS.muted, paddingTop: 4 }}>
        VS
      </div>
      <TeamName name={g.away} height={height} align="left" />
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          width: TILE,
          height: height * 0.76,
          marginLeft: GAP,
          fontFamily: FONTS.display,
          fontSize: font,
          paddingTop: 4,
          background: o === "win" ? COLORS.white : o === "loss" ? COLORS.dark : "transparent",
          color: o === "win" ? COLORS.red : COLORS.white,
          border: o === "draw" ? `3px solid ${COLORS.white}` : "3px solid transparent",
        }}
      >
        {`${g.homeScore}:${g.awayScore}${g.decision ? ` ${g.decision}` : ""}`}
      </div>
    </div>
  );
}

export function Juniors({ slide }: { slide: JuniorsSlide }) {
  const rows = slide.sections.reduce((n, s) => n + s.games.length, 0);
  const gaps = slide.sections.length - 1;
  const free = BOTTOM - TOP - slide.sections.length * TITLE_HEIGHT - gaps * 20;
  const rowHeight = Math.min(110, free / Math.max(rows, 1));

  return (
    <Frame>
      <Header
        title="JUNIOREN"
        right={
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", paddingBottom: 8 }}>
            <div style={{ fontFamily: FONTS.display, fontSize: 56, lineHeight: 1 }}>{slide.weekend}</div>
            {slide.pages > 1 ? (
              <div style={{ fontWeight: 600, fontSize: 28, color: COLORS.muted }}>{`${slide.page}/${slide.pages}`}</div>
            ) : null}
          </div>
        }
      />
      <div style={{ position: "absolute", left: LEFT, top: TOP - 20, width: WIDTH, height: 3, background: COLORS.white, opacity: 0.35 }} />
      <div
        style={{
          position: "absolute",
          left: LEFT,
          top: TOP,
          width: WIDTH,
          height: BOTTOM - TOP,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 20,
        }}
      >
        {slide.sections.map((section, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "flex-end", height: TITLE_HEIGHT }}>
              <div style={{ fontFamily: FONTS.display, fontSize: 44, lineHeight: 1, background: COLORS.dark, padding: "6px 14px 0" }}>
                {section.category}
              </div>
            </div>
            {section.games.map((g, j) => (
              <GameRow key={j} g={g} height={rowHeight} />
            ))}
          </div>
        ))}
      </div>
      <SponsorBand width={SIZE - STRIPES_WIDTH} height={BAND} style={{ position: "absolute", left: STRIPES_WIDTH, bottom: 0 }} />
    </Frame>
  );
}
