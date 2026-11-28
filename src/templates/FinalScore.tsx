import { ASSETS } from "../assets.js";
import type { FinalScoreSlide } from "../slides.js";
import { BAR_HEIGHT, Distressed, fitFontSize, fitLines, Frame, LeagueBar, LogoTile, SponsorBand, STRIPES_WIDTH, wrapLines } from "./components.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

const PANEL_RIGHT = 540;
const RIGHT_WIDTH = SIZE - PANEL_RIGHT;

function InfoLine({ text, size, muted }: { text: string; size: number; muted?: boolean }) {
  return (
    <div
      style={{
        fontFamily: FONTS.display,
        fontSize: fitFontSize(text, PANEL_RIGHT - STRIPES_WIDTH - 80, size),
        lineHeight: 1,
        color: muted ? COLORS.muted : COLORS.white,
      }}
    >
      {text}
    </div>
  );
}

export function FinalScore({ slide }: { slide: FinalScoreSlide }) {
  const colWidth = RIGHT_WIDTH / 2 - 20;
  const scoreSize = Math.max(String(slide.ownScore).length, String(slide.opponentScore).length) > 1 ? 220 : 250;
  // Beide Namen gleich gross, je max. zwei Zeilen
  const fit = (name: string) => fitLines(name.toUpperCase(), colWidth, 56, { minRatio: 0.85 });
  const nameSize = Math.min(fit(slide.own.name).size, fit(slide.opponent.name).size);
  const nameLines = (name: string) => wrapLines(name.toUpperCase(), colWidth, nameSize, 0.36);
  const extra = [
    slide.periods.length > 1 ? `(${slide.periods.map(([a, b]) => `${a}:${b}`).join(", ")})` : null,
    slide.decision,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Frame>
      {/* Linke dunkle Spalte: Logos, Sponsoren, Spielinfos (an Stelle der Fotos in der Referenz) */}
      <div
        style={{
          position: "absolute",
          left: STRIPES_WIDTH,
          top: 0,
          width: PANEL_RIGHT - STRIPES_WIDTH,
          height: SIZE,
          background: COLORS.dark,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", marginTop: 120, gap: 18 }}>
          <LogoTile src={slide.own.logo} size={180} label={slide.own.name} />
          <Distressed on="dark" offset={[620, 760]}>
            <div style={{ display: "flex", justifyContent: "center", width: 64, fontFamily: FONTS.display, fontSize: 60, color: COLORS.white, lineHeight: 1, paddingTop: 8 }}>
              VS
            </div>
          </Distressed>
          <LogoTile src={slide.opponent.logo} size={180} label={slide.opponent.name} />
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            position: "absolute",
            left: 50,
            top: 660,
            gap: 10,
          }}
        >
          <InfoLine text={slide.date} size={66} />
          {slide.time ? <InfoLine text={`${slide.time} UHR`} size={46} muted /> : null}
          <div style={{ display: "flex", height: 26 }} />
          {slide.venue ? <InfoLine text={slide.venue.toUpperCase()} size={66} /> : null}
          {slide.city ? <InfoLine text={slide.city.toUpperCase()} size={46} muted /> : null}
        </div>
      </div>

      {/* Rechte rote Seite */}
      <div
        style={{
          position: "absolute",
          left: PANEL_RIGHT,
          top: 0,
          width: RIGHT_WIDTH,
          height: SIZE - BAR_HEIGHT,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
        }}
      >
        <Distressed offset={[PANEL_RIGHT, 40]} style={{ marginTop: 50 }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              fontFamily: FONTS.display,
              fontSize: 250,
              lineHeight: 0.8,
              paddingTop: 30,
            }}
          >
            <div>FINAL</div>
            <div>SCORE</div>
          </div>
        </Distressed>
        <img src={ASSETS.brush()} width={500} height={75} style={{ marginTop: 4 }} />

        <Distressed offset={[PANEL_RIGHT + 30, 560]} style={{ marginTop: 14, width: RIGHT_WIDTH }}>
          <div style={{ display: "flex", width: RIGHT_WIDTH, justifyContent: "center", alignItems: "flex-start" }}>
            {[
              [slide.ownScore, slide.own.name],
              [slide.opponentScore, slide.opponent.name],
            ].map(([score, name], i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: colWidth }}>
                <div style={{ fontFamily: FONTS.display, fontSize: scoreSize, lineHeight: 0.8, paddingTop: scoreSize * 0.1 }}>
                  {String(score)}
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 8 }}>
                  {nameLines(String(name)).map((line, j) => (
                    <div key={j} style={{ fontFamily: FONTS.display, fontSize: nameSize, lineHeight: 0.95 }}>
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div
              style={{
                position: "absolute",
                left: RIGHT_WIDTH / 2 - 22,
                top: scoreSize * 0.38,
                width: 44,
                height: 22,
                background: COLORS.white,
              }}
            />
          </div>
        </Distressed>
        {extra ? (
          <div style={{ fontFamily: FONTS.display, fontSize: 40, color: COLORS.white, opacity: 0.85, marginTop: 8 }}>{extra}</div>
        ) : null}
      </div>

      {/* Sponsoren-Band quer über die Spalte, leicht schräg wie in der Referenz */}
      <SponsorBand
        width={PANEL_RIGHT - 30}
        height={150}
        style={{ position: "absolute", left: 40, top: 425, transform: "rotate(-1.5deg)" }}
      />

      <LeagueBar label={slide.league} left={PANEL_RIGHT} />
    </Frame>
  );
}
