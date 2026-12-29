import {
  registerOverlay,
  type OverlayFigure,
  type OverlayPerformEventParams,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { cyclePrimitives } from "../drawings/geometry/cycles";
import type { CycleProperties, CycleTool } from "../drawings/types";
import {
  patternsFigures,
  patternsOverlayShape,
  patternsTemplate,
  type PatternsFigureParams,
  type PatternsOverlayData,
} from "./chartPatterns";

/** A cycle drawing's properties from its overlay data; the tool's defaults while drawn. */
export function cyclePropertiesOf(
  tool: CycleTool,
  data: PatternsOverlayData
): CycleProperties {
  const shape = patternsOverlayShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "cyclicLines":
      case "timeCycles":
      case "sineLine":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.cycle(tool);
}

/** The figures of a cycle tool (`cyclePrimitives`) and its point marks in a multi-selection. */
export function cycleFigures(
  tool: CycleTool,
  params: PatternsFigureParams
): OverlayFigure[] {
  return patternsFigures(
    params,
    cyclePrimitives(
      tool,
      cyclePropertiesOf(tool, params.overlay.extendData),
      params.coordinates,
      params.bounding
    )
  );
}

/**
 * Time cycles sit on one price ("drag your cursor horizontally to your desired second point",
 * TradingView time cycles help): while the second anchor is placed it takes the first one's price.
 */
export function levelSecondAnchor({ points }: OverlayPerformEventParams): void {
  const [first, second] = points;
  if (first?.value !== undefined && second !== undefined) {
    second.value = first.value;
  }
}

/**
 * Dragging an anchor of time cycles moves the line they sit on: both anchors take the dragged
 * one's price (as the library's horizontal segment does; unverified).
 */
export function levelAnchorsAtDragged({
  points,
  performPoint,
}: OverlayPerformEventParams): void {
  const level = performPoint.value;
  if (level !== undefined) {
    points.forEach((point) => {
      point.value = level;
    });
  }
}

function cycleTemplate(tool: CycleTool): OverlayTemplate<PatternsOverlayData> {
  const template = patternsTemplate(
    tool,
    (params) => cycleFigures(tool, params),
    // Cyclic lines and time cycles mark time only; the sine line has a price span too.
    { x: true, y: tool === "sineLine" }
  );
  return tool === "timeCycles"
    ? {
        ...template,
        performEventMoveForDrawing: levelSecondAnchor,
        performEventPressedMove: levelAnchorsAtDragged,
      }
    : template;
}

/** The cycles of the drawing toolbar's Patterns group (slot 4), in TradingView's fly-out order. */
const CYCLE_TOOLS: readonly CycleTool[] = [
  "cyclicLines",
  "timeCycles",
  "sineLine",
];

CYCLE_TOOLS.forEach((tool) => {
  registerOverlay(cycleTemplate(tool));
});
