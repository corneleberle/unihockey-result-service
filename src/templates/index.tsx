import type { ReactElement } from "react";
import { renderJpeg, type RenderSize } from "../render.js";
import type { Slide } from "../slides.js";
import { PORTRAIT, STORY, type ResultsSlide, type WeekendPreviewSlide } from "../weekend-posts.js";
import { FinalScore } from "./FinalScore.js";
import { Goals } from "./Goals.js";
import { Juniors } from "./Juniors.js";
import { Table } from "./Table.js";
import { SIZE } from "./theme.js";
import { Results, WeekendPreview } from "./WeekendPosts.js";

/** Alle Slide-Arten: ausführlich (1:1, deaktiviert) und einfach (4:5). */
export type AnySlide = Slide | WeekendPreviewSlide | ResultsSlide;

export function slideElement(slide: AnySlide): ReactElement {
  switch (slide.kind) {
    case "final":
      return <FinalScore slide={slide} />;
    case "goals":
      return <Goals slide={slide} />;
    case "table":
      return <Table slide={slide} />;
    case "juniors":
      return <Juniors slide={slide} />;
    case "weekend-preview":
      return <WeekendPreview slide={slide} />;
    case "results":
      return <Results slide={slide} />;
  }
}

export function slideSize(slide: AnySlide): RenderSize {
  if (slide.kind === "weekend-preview") return STORY;
  if (slide.kind === "results") return PORTRAIT;
  return { width: SIZE, height: SIZE };
}

export function renderSlide(slide: AnySlide): Promise<Uint8Array> {
  return renderJpeg(slideElement(slide), slideSize(slide));
}
