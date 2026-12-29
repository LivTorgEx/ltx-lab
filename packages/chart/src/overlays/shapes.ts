import {
  registerOverlay,
  type Coordinate,
  type OverlayFigure,
  type OverlayTemplate,
} from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { handleFigures } from "../drawings/figures";
import {
  pathPrimitives,
  rectangleHandles,
  rotatedRectangleHandles,
  shapePrimitives,
  type ShapeSectionTool,
} from "../drawings/geometry/shapes";
import type { PlacedHandle } from "../drawings/handles";
import type {
  PathProperties,
  PathTool,
  ShapeProperties,
  ShapeTool,
} from "../drawings/types";
import {
  drawingFigureParams,
  overlayDrawingShape,
  pointTimeLabelFigures,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/**
 * The template of each SHAPES tool. `ltxRectangle` keeps its name and replaces the old
 * rectangle overlay.
 */
export const SHAPE_OVERLAY_NAMES: {
  readonly [Tool in ShapeSectionTool]: string;
} = {
  rectangle: DRAWING_TOOL_DEFINITIONS.rectangle.overlay,
  rotatedRectangle: DRAWING_TOOL_DEFINITIONS.rotatedRectangle.overlay,
  path: DRAWING_TOOL_DEFINITIONS.path.overlay,
  circle: DRAWING_TOOL_DEFINITIONS.circle.overlay,
  ellipse: DRAWING_TOOL_DEFINITIONS.ellipse.overlay,
  polyline: DRAWING_TOOL_DEFINITIONS.polyline.overlay,
  triangle: DRAWING_TOOL_DEFINITIONS.triangle.overlay,
  arc: DRAWING_TOOL_DEFINITIONS.arc.overlay,
  curve: DRAWING_TOOL_DEFINITIONS.curve.overlay,
  doubleCurve: DRAWING_TOOL_DEFINITIONS.doubleCurve.overlay,
};

// ---------------------------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------------------------

/** A shape's properties from its overlay data; the tool's defaults while it is drawn. */
export function shapePropertiesOf(
  tool: ShapeTool,
  data: DrawingOverlayExtend
): ShapeProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "rectangle":
      case "rotatedRectangle":
      case "circle":
      case "ellipse":
      case "triangle":
      case "arc":
      case "curve":
      case "doubleCurve":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.shape(tool);
}

/** A path's or polyline's properties from its overlay data; the defaults while it is drawn. */
export function pathPropertiesOf(
  tool: PathTool,
  data: DrawingOverlayExtend
): PathProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "path":
      case "polyline":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.path(tool);
}

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/** The derived handles a selected shape shows: a rectangle's edges, a rotated one's width. */
export function shapeHandles(
  tool: ShapeTool,
  coordinates: readonly Coordinate[]
): PlacedHandle[] {
  const [a, b, c] = coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  switch (tool) {
    case "rectangle":
      return rectangleHandles(a, b);
    case "rotatedRectangle":
      return c === undefined ? [] : rotatedRectangleHandles(a, b, c);
    case "circle":
    case "ellipse":
    case "triangle":
    case "arc":
    case "curve":
    case "doubleCurve":
      return [];
  }
}

/**
 * The figures of a shape (`shapePrimitives`); while it is selected, also its derived handles
 * and the point marks.
 */
export function shapeFigures(
  tool: ShapeTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const { overlay, coordinates } = params;
  const properties = shapePropertiesOf(tool, overlay.extendData);
  const selected = overlay.extendData?.selected === true;
  return [
    ...trendFigures(
      shapePrimitives(tool, properties, coordinates, params.bounding),
      params.theme
    ),
    ...(selected
      ? handleFigures(shapeHandles(tool, coordinates), params.theme)
      : []),
    ...selectionFigures(params),
  ];
}

/** The figures of a path or a polyline (`pathPrimitives`) and the point marks. */
export function pathFigures(
  tool: PathTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = pathPropertiesOf(tool, params.overlay.extendData);
  return [
    ...trendFigures(
      pathPrimitives(tool, properties, params.coordinates),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

/** Clicks of a path or a polyline: vertices until the double-click (an open point count). */
const OPEN_TOTAL_STEP = Number.MAX_SAFE_INTEGER;

/** The library's `totalStep` of a tool: one more than its clicks; open tools never finish. */
export function shapeTotalStep(tool: ShapeSectionTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count + 1 : OPEN_TOTAL_STEP;
}

function template(
  tool: ShapeSectionTool,
  figures: (params: DrawingFigureParams) => OverlayFigure[]
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: SHAPE_OVERLAY_NAMES[tool],
    totalStep: shapeTotalStep(tool),
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) => figures(drawingFigureParams(params)),
    createXAxisFigures: pointTimeLabelFigures,
  };
}

const SHAPE_TOOLS: readonly ShapeTool[] = [
  "rectangle",
  "rotatedRectangle",
  "circle",
  "ellipse",
  "triangle",
  "arc",
  "curve",
  "doubleCurve",
];

const PATH_TOOLS: readonly PathTool[] = ["path", "polyline"];

SHAPE_TOOLS.forEach((tool) => {
  registerOverlay(template(tool, (params) => shapeFigures(tool, params)));
});
PATH_TOOLS.forEach((tool) => {
  registerOverlay(template(tool, (params) => pathFigures(tool, params)));
});
