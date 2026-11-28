import type { ReactElement } from "react";
import type { Slide } from "../slides.js";
import { FinalScore } from "./FinalScore.js";
import { Goals } from "./Goals.js";
import { Juniors } from "./Juniors.js";
import { Table } from "./Table.js";

export function slideElement(slide: Slide): ReactElement {
  switch (slide.kind) {
    case "final":
      return <FinalScore slide={slide} />;
    case "goals":
      return <Goals slide={slide} />;
    case "table":
      return <Table slide={slide} />;
    case "juniors":
      return <Juniors slide={slide} />;
  }
}
