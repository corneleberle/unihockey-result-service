import type { TableSlide } from "../slides.js";
import { BAR_HEIGHT, Frame, Header, LeagueBar, STRIPES_WIDTH } from "./components.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

const TOP = 270;
const LEFT = STRIPES_WIDTH + 40;
const WIDTH = SIZE - LEFT - 50;
const BOTTOM = SIZE - BAR_HEIGHT - 30;

const COLS = { rank: 70, logo: 64, games: 80, diff: 100, points: 90 };

export function Table({ slide }: { slide: TableSlide }) {
  const rowHeight = Math.min(66, (BOTTOM - TOP - 40) / slide.rows.length);
  const font = Math.min(44, rowHeight * 0.68);
  const cell = (width: number, align: "left" | "right" | "center" = "center") => ({
    width,
    display: "flex",
    justifyContent: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center",
  });

  return (
    <Frame>
      <Header
        title="TABELLE"
        right={
          slide.group ? (
            <div style={{ fontFamily: FONTS.display, fontSize: 64, lineHeight: 1, paddingBottom: 8 }}>{slide.group.toUpperCase()}</div>
          ) : undefined
        }
      />
      <div style={{ position: "absolute", left: LEFT, top: TOP - 20, width: WIDTH, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", height: 40, alignItems: "center", fontWeight: 600, fontSize: 26, color: COLORS.muted }}>
          <div style={cell(COLS.rank)}>RG</div>
          <div style={cell(COLS.logo)} />
          <div style={{ display: "flex", flex: 1, paddingLeft: 16 }}>TEAM</div>
          <div style={cell(COLS.games)}>SP</div>
          <div style={cell(COLS.diff)}>TD</div>
          <div style={cell(COLS.points)}>P</div>
        </div>
        {slide.rows.map((r, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              alignItems: "center",
              height: rowHeight,
              background: r.own ? COLORS.white : i % 2 === 0 ? "rgba(0,0,0,0.10)" : "transparent",
              color: r.own ? COLORS.red : COLORS.white,
              fontFamily: FONTS.display,
              fontSize: font,
            }}
          >
            <div style={{ ...cell(COLS.rank), paddingTop: 4 }}>{r.rank === null ? "" : String(r.rank)}</div>
            <div style={cell(COLS.logo)}>
              {r.logo ? (
                <div style={{ display: "flex", width: rowHeight * 0.78, height: rowHeight * 0.78, background: COLORS.white, borderRadius: 6, padding: 3 }}>
                  <img src={r.logo} width={rowHeight * 0.78 - 6} height={rowHeight * 0.78 - 6} style={{ objectFit: "contain" }} />
                </div>
              ) : null}
            </div>
            <div style={{ display: "flex", flex: 1, paddingLeft: 16, paddingTop: 4, overflow: "hidden" }}>{r.name.toUpperCase()}</div>
            <div style={{ ...cell(COLS.games), paddingTop: 4 }}>{String(r.games)}</div>
            <div style={{ ...cell(COLS.diff), paddingTop: 4 }}>{r.goalDiff > 0 ? `+${r.goalDiff}` : String(r.goalDiff)}</div>
            <div style={{ ...cell(COLS.points), paddingTop: 4 }}>{String(r.points)}</div>
          </div>
        ))}
      </div>
      <LeagueBar label={slide.league} left={STRIPES_WIDTH} />
    </Frame>
  );
}
