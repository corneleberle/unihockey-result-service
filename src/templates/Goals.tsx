import type { GoalsSlide, GoalView } from "../slides.js";
import { BAR_HEIGHT, fitFontSize, Frame, Header, LeagueBar, STRIPES_WIDTH } from "./components.js";
import { COLORS, FONTS, SIZE } from "./theme.js";

const TOP = 270;
const LEFT = STRIPES_WIDTH + 40;
const RIGHT = 50;
const BOTTOM = SIZE - BAR_HEIGHT - 30;

function GoalRow({ goal, height, width, font }: { goal: GoalView; height: number; width: number; font: number }) {
  const small = Math.round(font * 0.62);
  const color = goal.own ? COLORS.white : COLORS.muted;
  return (
    <div style={{ display: "flex", alignItems: "center", height, width, color, whiteSpace: "nowrap" }}>
      <div style={{ fontFamily: FONTS.display, fontSize: font, width: font * 1.5, lineHeight: 1, paddingTop: 4 }}>{`${goal.minute}'`}</div>
      <div style={{ fontFamily: FONTS.display, fontSize: font, width: font * 1.9, lineHeight: 1, paddingTop: 4 }}>
        {`${goal.ownScore}:${goal.opponentScore}`}
      </div>
      <div style={{ display: "flex", alignItems: "baseline", flex: 1, overflow: "hidden", whiteSpace: "nowrap" }}>
        <div style={{ fontWeight: 600, fontSize: font * 0.82, lineHeight: 1 }}>{goal.scorer ?? "–"}</div>
        {goal.assist ? (
          <div style={{ fontWeight: 500, fontSize: small, marginLeft: 10, lineHeight: 1, opacity: 0.8 }}>{`(${goal.assist})`}</div>
        ) : null}
      </div>
    </div>
  );
}

/** Barlow Condensed ≈ 0.45 em pro Zeichen. Grösse so wählen, dass die längste Zeile in die Spalte passt. */
function goalFont(goals: GoalView[], colWidth: number, rowHeight: number): number {
  const byHeight = Math.min(58, rowHeight * 0.72);
  const widest = Math.max(
    ...goals.map((g) => 1.5 + 1.9 + (g.scorer ?? "–").length * 0.82 * 0.45 + (g.assist ? (g.assist.length + 3) * 0.62 * 0.45 : 0)),
  );
  return Math.min(byHeight, Math.floor(colWidth / widest));
}

export function Goals({ slide }: { slide: GoalsSlide }) {
  const n = slide.goals.length;
  const columns = n > 12 ? 2 : 1;
  const perColumn = Math.ceil(n / columns);
  const totalWidth = SIZE - LEFT - RIGHT;
  const gap = 40;
  const colWidth = (totalWidth - gap * (columns - 1)) / columns;
  const rowHeight = Math.min(84, (BOTTOM - TOP) / perColumn);
  const matchup = `${slide.ownName} – ${slide.opponentName}`.toUpperCase();
  const font = goalFont(slide.goals, colWidth, rowHeight);
  const cols = Array.from({ length: columns }, (_, i) => slide.goals.slice(i * perColumn, (i + 1) * perColumn));

  return (
    <Frame>
      <Header
        title="TORE"
        right={
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", paddingBottom: 8, width: 540 }}>
            <div style={{ fontFamily: FONTS.display, fontSize: 84, lineHeight: 1 }}>{`${slide.ownScore}-${slide.opponentScore}`}</div>
            <div style={{ fontFamily: FONTS.display, fontSize: fitFontSize(matchup, 540, 40), lineHeight: 1, whiteSpace: "nowrap" }}>{matchup}</div>
            {slide.decision ? (
              <div style={{ fontWeight: 600, fontSize: 28, color: COLORS.muted, marginTop: 4 }}>
                {slide.decision === "n.V." ? "NACH VERLÄNGERUNG" : "NACH PENALTYSCHIESSEN"}
              </div>
            ) : null}
          </div>
        }
      />
      <div style={{ position: "absolute", left: LEFT, top: TOP - 20, width: totalWidth, height: 3, background: COLORS.white, opacity: 0.35 }} />
      <div style={{ position: "absolute", left: LEFT, top: TOP, display: "flex", gap }}>
        {cols.map((goals, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", width: colWidth }}>
            {goals.map((g, j) => (
              <GoalRow key={j} goal={g} height={rowHeight} width={colWidth} font={font} />
            ))}
          </div>
        ))}
      </div>
      <LeagueBar label={slide.league} left={STRIPES_WIDTH} />
    </Frame>
  );
}
