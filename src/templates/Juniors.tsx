import type { JuniorResultView, JuniorsSlide } from "../slides.js";
import { Frame, Header, SponsorBand, STRIPES_WIDTH, fitLines } from "./components.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

const TOP = 270;
const LEFT = STRIPES_WIDTH + 40;
const WIDTH = SIZE - LEFT - 50;
const BAND = 150;
const BOTTOM = SIZE - BAND - 30;

function outcome(r: JuniorResultView): "win" | "draw" | "loss" {
  if (r.ownScore > r.opponentScore) return "win";
  if (r.ownScore < r.opponentScore) return "loss";
  return "draw";
}

function Row({ r, height }: { r: JuniorResultView; height: number }) {
  const o = outcome(r);
  const font = Math.min(64, height * 0.6);
  const opponentWidth = WIDTH - 260 - 200 - 40;
  const name = fitLines(r.opponent.toUpperCase(), opponentWidth - 62, font, { maxLines: height > 80 ? 2 : 1, maxLineSize: Math.floor(height * 0.38), minSize: 28, em: 0.38 });
  return (
    <div style={{ display: "flex", alignItems: "center", height, borderBottom: "2px solid rgba(255,255,255,0.25)" }}>
      <div style={{ width: 260, fontFamily: FONTS.display, fontSize: font * 0.72, color: COLORS.muted, paddingTop: 4 }}>{r.category}</div>
      <div style={{ display: "flex", alignItems: "center", width: opponentWidth }}>
        <div style={{ width: 62, fontFamily: FONTS.display, fontSize: font * 0.8, color: COLORS.muted, paddingTop: 4 }}>{r.home ? "VS" : "@"}</div>
        <div style={{ display: "flex", flexDirection: "column", fontFamily: FONTS.display, paddingTop: 4 }}>
          {name.lines.map((line, i) => (
            <div key={i} style={{ fontSize: name.size, lineHeight: 0.95, whiteSpace: "nowrap" }}>
              {line}
            </div>
          ))}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          width: 200,
          height: height * 0.78,
          marginLeft: 40,
          fontFamily: FONTS.display,
          fontSize: font,
          paddingTop: 4,
          background: o === "win" ? COLORS.white : o === "loss" ? COLORS.dark : "transparent",
          color: o === "win" ? COLORS.red : COLORS.white,
          border: o === "draw" ? `3px solid ${COLORS.white}` : "3px solid transparent",
        }}
      >
        {`${r.ownScore}:${r.opponentScore}${r.decision ? ` ${r.decision}` : ""}`}
      </div>
    </div>
  );
}

export function Juniors({ slide }: { slide: JuniorsSlide }) {
  // Wenige Spiele: grössere Zeilen, vertikal in der Fläche zentriert
  const rowHeight = Math.min(slide.results.length <= 4 ? 130 : 96, (BOTTOM - TOP) / slide.results.length);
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
      <div style={{ position: "absolute", left: LEFT, top: TOP, width: WIDTH, height: BOTTOM - TOP, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        {slide.results.map((r, i) => (
          <Row key={i} r={r} height={rowHeight} />
        ))}
      </div>
      <SponsorBand width={SIZE - STRIPES_WIDTH} height={BAND} style={{ position: "absolute", left: STRIPES_WIDTH, bottom: 0 }} />
    </Frame>
  );
}
