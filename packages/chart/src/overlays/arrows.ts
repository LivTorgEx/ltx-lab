import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  arrowMarkerPrimitives,
  arrowMarkPrimitives,
  type ArrowSectionTool,
} from "../drawings/geometry/arrows";
import type {
  ArrowMarkOnePointTool,
  ArrowMarkProperties,
  ArrowMarkTool,
} from "../drawings/types";
import {
  drawingFigureParams,
  overlayDrawingShape,
  pointTimeLabelFigures,
  segmentTemplate,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** The template of each ARROWS tool. */
export const ARROW_OVERLAY_NAMES: {
  readonly [Tool in ArrowSectionTool]: string;
} = {
  arrowMarker: DRAWING_TOOL_DEFINITIONS.arrowMarker.overlay,
  arrow: DRAWING_TOOL_DEFINITIONS.arrow.overlay,
  arrowMarkUp: DRAWING_TOOL_DEFINITIONS.arrowMarkUp.overlay,
  arrowMarkDown: DRAWING_TOOL_DEFINITIONS.arrowMarkDown.overlay,
};

/** An arrow mark's properties from its overlay data; the tool's defaults while it is drawn. */
export function arrowMarkPropertiesOf(
  tool: ArrowMarkTool,
  data: DrawingOverlayExtend
): ArrowMarkProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "arrowMarker":
      case "arrowMarkUp":
      case "arrowMarkDown":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.arrowMark(tool);
}

/** The figures of an arrow marker from its tail to its head, and the point marks. */
export function arrowMarkerFigures(
  params: DrawingFigureParams
): OverlayFigure[] {
  const [tail, head] = params.coordinates;
  if (tail === undefined || head === undefined) {
    return [];
  }
  const properties = arrowMarkPropertiesOf(
    "arrowMarker",
    params.overlay.extendData
  );
  return [
    ...trendFigures(
      arrowMarkerPrimitives(properties, tail, head),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/** The figures of an arrow mark up or down at its point, and the point mark. */
export function arrowMarkFigures(
  tool: ArrowMarkOnePointTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const [at] = params.coordinates;
  if (at === undefined) {
    return [];
  }
  const properties = arrowMarkPropertiesOf(tool, params.overlay.extendData);
  return [
    ...trendFigures(arrowMarkPrimitives(tool, properties, at), params.theme),
    ...selectionFigures(params),
  ];
}

function arrowMarkTemplate(
  tool: ArrowMarkOnePointTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: ARROW_OVERLAY_NAMES[tool],
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: (params) =>
      arrowMarkFigures(tool, drawingFigureParams(params)),
  };
}

registerOverlay<DrawingOverlayExtend>({
  name: ARROW_OVERLAY_NAMES.arrowMarker,
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: true,
  createPointFigures: (params) =>
    arrowMarkerFigures(drawingFigureParams(params)),
  createXAxisFigures: pointTimeLabelFigures,
});
// The Arrow: a trend line with an arrow end, drawn by the segment tools' template.
registerOverlay(segmentTemplate("arrow", ARROW_OVERLAY_NAMES.arrow));
registerOverlay(arrowMarkTemplate("arrowMarkUp"));
registerOverlay(arrowMarkTemplate("arrowMarkDown"));
