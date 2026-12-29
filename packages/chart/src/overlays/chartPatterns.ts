import {
  registerOverlay,
  type Coordinate,
  type OverlayCreateFiguresCallbackParams,
  type OverlayFigure,
  type OverlayTemplate,
  type Point,
} from "klinecharts";

import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  drawingFigures,
  selectionPointFigures,
  type DrawingPrimitive,
  type SavedDrawingOverlayData,
} from "../drawings/figures";
import {
  CHART_PATTERN_FEATURES,
  chartPatternPrimitives,
} from "../drawings/geometry/chartPatterns";
import { decodeDrawingShape } from "../drawings/serialize";
import type {
  ChartDrawingPoint,
  DrawingProperties,
  DrawingShape,
  DrawingTool,
  PatternProperties,
  PatternTool,
} from "../drawings/types";
import { pointTimeLabelFigures } from "./lines";

// ---------------------------------------------------------------------------------------------
// What the Patterns templates share (chart patterns, Elliott waves, cycles)
// ---------------------------------------------------------------------------------------------

/**
 * `extendData` of a Patterns overlay: a saved drawing's text, properties and selection; none
 * while a new drawing is drawn (the template then draws the tool's defaults).
 */
export type PatternsOverlayData = SavedDrawingOverlayData | undefined;

/** What the Patterns templates read from the overlay. */
export type PatternsFigureOverlay = {
  points: ReadonlyArray<Partial<Point>>;
  currentStep: number;
  extendData: PatternsOverlayData;
};

/** The figure callbacks' input: the klinecharts parameters they read, with the chart's theme. */
export type PatternsFigureParams = {
  overlay: PatternsFigureOverlay;
  coordinates: readonly Coordinate[];
  bounding: { width: number; height: number };
  theme: ChartTheme;
};

/** The figure callbacks' input from the klinecharts parameters, in the chart's theme. */
export function patternsFigureParams(
  params: OverlayCreateFiguresCallbackParams<PatternsOverlayData>
): PatternsFigureParams {
  return {
    overlay: params.overlay,
    coordinates: params.coordinates,
    bounding: params.bounding,
    theme: readChartTheme(params.chart.getDom()),
  };
}

/** The number of points (clicks) of a fixed-point tool. */
export function toolPointCount(tool: DrawingTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count : rule.min;
}

function placeholderPoints(tool: DrawingTool): ChartDrawingPoint[] {
  return Array.from({ length: toolPointCount(tool) }, (_, index) => ({
    timestamp: index,
    value: index,
  }));
}

type DecodedShape = { tool: DrawingTool; shape: DrawingShape | null };

/** Decoded properties per properties object (a drawing keeps its object until it changes). */
const DECODED = new WeakMap<DrawingProperties, DecodedShape>();

/**
 * The shape of a `tool` drawing with the overlay's properties; `null` while the drawing is
 * drawn (no data) or when they do not decode. The caller narrows it by `tool`.
 */
export function patternsOverlayShape(
  tool: DrawingTool,
  data: PatternsOverlayData
): DrawingShape | null {
  if (data === undefined) {
    return null;
  }
  const cached = DECODED.get(data.properties);
  if (cached !== undefined && cached.tool === tool) {
    return cached.shape;
  }
  const shape = decodeDrawingShape(
    tool,
    placeholderPoints(tool),
    data.properties
  );
  DECODED.set(data.properties, { tool, shape });
  return shape;
}

/** The prices of the placed points, in click order (up to the first point without one). */
export function placedValues(points: ReadonlyArray<Partial<Point>>): number[] {
  const values: number[] = [];
  for (const point of points) {
    if (point.value === undefined) {
      break;
    }
    values.push(point.value);
  }
  return values;
}

/**
 * The figures of a Patterns drawing's primitives, with the point marks while the drawing is in
 * the selection (klinecharts draws the handles of the clicked or hovered overlay only).
 */
export function patternsFigures(
  params: PatternsFigureParams,
  primitives: readonly DrawingPrimitive[]
): OverlayFigure[] {
  return [
    ...drawingFigures(primitives, params.theme),
    ...(params.overlay.extendData?.selected === true
      ? selectionPointFigures(params.coordinates, params.theme)
      : []),
  ];
}

/** A Patterns template: one click per point, the point handles and the axis bands. */
export function patternsTemplate(
  tool: DrawingTool,
  createFigures: (params: PatternsFigureParams) => OverlayFigure[],
  axisBands: { x: boolean; y: boolean } = { x: true, y: true }
): OverlayTemplate<PatternsOverlayData> {
  return {
    name: DRAWING_TOOL_DEFINITIONS[tool].overlay,
    totalStep: toolPointCount(tool) + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: axisBands.y,
    createPointFigures: (params) => createFigures(patternsFigureParams(params)),
    createXAxisFigures: axisBands.x ? pointTimeLabelFigures : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Chart patterns: XABCD, Cypher, Head and shoulders, ABCD, Triangle pattern, Three drives
// ---------------------------------------------------------------------------------------------

/** A chart pattern's properties from its overlay data; the tool's defaults while drawn. */
export function chartPatternPropertiesOf(
  tool: PatternTool,
  data: PatternsOverlayData
): PatternProperties {
  const shape = patternsOverlayShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "xabcdPattern":
      case "cypherPattern":
      case "headAndShoulders":
      case "abcdPattern":
      case "trianglePattern":
      case "threeDrives":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.pattern(tool);
}

/**
 * The figures of a chart pattern (`chartPatternPrimitives`): its fills, outline, ratio lines,
 * the line through its points and its labels, and the point marks in a multi-selection.
 */
export function chartPatternFigures(
  tool: PatternTool,
  params: PatternsFigureParams
): OverlayFigure[] {
  const properties = chartPatternPropertiesOf(tool, params.overlay.extendData);
  const values = placedValues(params.overlay.points);
  const count = Math.min(values.length, params.coordinates.length);
  return patternsFigures(
    params,
    chartPatternPrimitives(
      tool,
      properties,
      {
        coordinates: params.coordinates.slice(0, count),
        values: values.slice(0, count),
      },
      params.bounding
    )
  );
}

/** The chart patterns of the drawing toolbar's Patterns group (slot 4), as in TradingView. */
Object.values(CHART_PATTERN_FEATURES).forEach(({ tool }) => {
  registerOverlay(
    patternsTemplate(tool, (params) => chartPatternFigures(tool, params))
  );
});
