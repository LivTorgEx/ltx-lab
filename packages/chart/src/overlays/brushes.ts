import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { selectionPointFigures } from "../drawings/figures";
import { brushPrimitives } from "../drawings/geometry/brushes";
import type { BrushProperties, BrushTool } from "../drawings/types";
import {
  drawingFigureParams,
  overlayDrawingShape,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** The template of each BRUSHES tool. */
export const BRUSH_OVERLAY_NAMES: { readonly [Tool in BrushTool]: string } = {
  brush: DRAWING_TOOL_DEFINITIONS.brush.overlay,
  highlighter: DRAWING_TOOL_DEFINITIONS.highlighter.overlay,
};

/** A brush's or highlighter's properties from its overlay data; the defaults while drawn. */
export function brushPropertiesOf(
  tool: BrushTool,
  data: DrawingOverlayExtend
): BrushProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "brush":
      case "highlighter":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.brush(tool);
}

/**
 * The figures of a brush or a highlighter (`brushPrimitives`). A stroke has no point handles
 * (it moves as a whole); in a multi-selection its two ends are marked.
 */
export function brushFigures(
  tool: BrushTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const { overlay, coordinates } = params;
  const properties = brushPropertiesOf(tool, overlay.extendData);
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  const ends =
    overlay.extendData?.selected === true &&
    first !== undefined &&
    last !== undefined
      ? selectionPointFigures([first, last], params.theme)
      : [];
  return [
    ...trendFigures(
      brushPrimitives(tool, properties, coordinates),
      params.theme
    ),
    ...ends,
  ];
}

/**
 * A freehand tool: the library's continuous drawing mode (mouse down starts the stroke, every
 * move while pressed adds a point between bars, mouse up ends it).
 */
function template(tool: BrushTool): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: BRUSH_OVERLAY_NAMES[tool],
    totalStep: 2,
    drawingMode: "continuous",
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: (params) =>
      brushFigures(tool, drawingFigureParams(params)),
  };
}

registerOverlay(template("brush"));
registerOverlay(template("highlighter"));
