import { registerOverlay, utils, type OverlayFigure } from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { drawingTextStyle } from "../drawings/drawingStyles";
import {
  elliottWavePrimitives,
  type ElliottTextMeasure,
} from "../drawings/geometry/elliottWaves";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import type { ElliottProperties, ElliottTool } from "../drawings/types";
import {
  patternsFigures,
  patternsOverlayShape,
  patternsTemplate,
  type PatternsFigureParams,
  type PatternsOverlayData,
} from "./chartPatterns";

/** An Elliott wave's properties from its overlay data; the tool's defaults while drawn. */
export function elliottPropertiesOf(
  tool: ElliottTool,
  data: PatternsOverlayData
): ElliottProperties {
  const shape = patternsOverlayShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "elliottImpulse":
      case "elliottCorrection":
      case "elliottTriangle":
      case "elliottDoubleCombo":
      case "elliottTripleCombo":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.elliott(tool);
}

/** The widths of texts in the chart's font, measured on a canvas. */
export function canvasElliottMeasure(theme: ChartTheme): ElliottTextMeasure {
  return (text, style) =>
    utils.calcTextWidth(
      text,
      style.size,
      drawingTextStyle(style, theme).weight,
      theme.fontFamily
    );
}

/**
 * The figures of an Elliott wave (`elliottWavePrimitives`): the wave line and the labels in its
 * degree's notation. The origin's "0" shows while the wave is selected or drawn.
 */
export function elliottWaveFigures(
  tool: ElliottTool,
  params: PatternsFigureParams,
  measure: ElliottTextMeasure = canvasElliottMeasure(params.theme)
): OverlayFigure[] {
  const { overlay } = params;
  const properties = elliottPropertiesOf(tool, overlay.extendData);
  return patternsFigures(
    params,
    elliottWavePrimitives(tool, properties, params.coordinates, {
      showOrigin:
        overlay.extendData?.selected === true || isOverlayInProgress(overlay),
      measure,
    })
  );
}

/**
 * The Elliott waves of the drawing toolbar's Patterns group (slot 4), in TradingView's fly-out
 * order.
 */
const ELLIOTT_TOOLS: readonly ElliottTool[] = [
  "elliottImpulse",
  "elliottCorrection",
  "elliottTriangle",
  "elliottDoubleCombo",
  "elliottTripleCombo",
];

ELLIOTT_TOOLS.forEach((tool) => {
  registerOverlay(
    patternsTemplate(tool, (params) => elliottWaveFigures(tool, params))
  );
});
