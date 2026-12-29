import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { pitchforkPrimitives } from "../drawings/geometry/pitchforks";
import type { PitchforkProperties, PitchforkTool } from "../drawings/types";
import {
  drawingFigureParams,
  overlayDrawingShape,
  pointTimeLabelFigures,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** The template of each PITCHFORKS tool. */
export const PITCHFORK_OVERLAY_NAMES: Readonly<Record<PitchforkTool, string>> =
  {
    pitchfork: "ltxPitchfork",
    schiffPitchfork: "ltxSchiffPitchfork",
    modifiedSchiffPitchfork: "ltxModifiedSchiffPitchfork",
    insidePitchfork: "ltxInsidePitchfork",
  };

const PITCHFORK_TOOLS: readonly PitchforkTool[] = [
  "pitchfork",
  "schiffPitchfork",
  "modifiedSchiffPitchfork",
  "insidePitchfork",
];

/** A pitchfork's properties from its overlay data; the tool's defaults while drawn. */
export function pitchforkPropertiesOf(
  tool: PitchforkTool,
  data: DrawingOverlayExtend
): PitchforkProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "pitchfork":
      case "schiffPitchfork":
      case "modifiedSchiffPitchfork":
      case "insidePitchfork":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.pitchfork(tool);
}

/** The figures of a pitchfork variant (`pitchforkPrimitives`) and its selection marks. */
export function pitchforkFigures(
  tool: PitchforkTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = pitchforkPropertiesOf(tool, params.overlay.extendData);
  return [
    ...trendFigures(
      pitchforkPrimitives(
        tool,
        properties,
        params.coordinates,
        params.bounding
      ),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

function pitchforkTemplate(
  tool: PitchforkTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: PITCHFORK_OVERLAY_NAMES[tool],
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) =>
      pitchforkFigures(tool, drawingFigureParams(params)),
    createXAxisFigures: pointTimeLabelFigures,
  };
}

PITCHFORK_TOOLS.forEach((tool) => {
  registerOverlay(pitchforkTemplate(tool));
});
