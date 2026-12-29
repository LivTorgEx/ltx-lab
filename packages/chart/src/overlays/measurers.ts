import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
  type Point,
} from "klinecharts";

import { formatAxisPrice } from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import {
  DRAWING_TOOL_DEFINITIONS,
  MEASURE_OVERLAY_NAME,
} from "../drawings/drawingTools";
import {
  MEASURE_STATS,
  measureColors,
  rangeColors,
  rangeLabelRows,
  rangeMeasures,
  rangePrimitives,
  rangeVolume,
  type RangeColors,
} from "../drawings/geometry/measurers";
import type {
  ChartDrawingPoint,
  RangeProperties,
  RangeStats,
  RangeTool,
} from "../drawings/types";
import {
  createChartRangeCache,
  readChartRange,
} from "../forecast/forecastAhead";
import {
  drawingFigureParams,
  drawingTickSize,
  overlayDrawingShape,
  pointTimeLabelFigures,
  selectionFigures,
  trendFigures,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
} from "./lines";

/** The MEASURERS tools of the drawing toolbar's slot 5, in TradingView's fly-out order. */
const RANGE_TOOLS: readonly RangeTool[] = [
  "priceRange",
  "dateRange",
  "dateAndPriceRange",
];

/** Klinecharts template of each range tool (`DRAWING_TOOL_DEFINITIONS`). */
export const RANGE_OVERLAY_NAMES: Readonly<Record<RangeTool, string>> = {
  priceRange: DRAWING_TOOL_DEFINITIONS.priceRange.overlay,
  dateRange: DRAWING_TOOL_DEFINITIONS.dateRange.overlay,
  dateAndPriceRange: DRAWING_TOOL_DEFINITIONS.dateAndPriceRange.overlay,
};

/** A range drawing's properties from its overlay data; the tool's defaults while drawn. */
export function rangePropertiesOf(
  tool: RangeTool,
  data: DrawingOverlayExtend
): RangeProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "priceRange":
      case "dateRange":
      case "dateAndPriceRange":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.range(tool);
}

function chartPoint(
  point: Partial<Point> | undefined
): ChartDrawingPoint | null {
  return point?.timestamp === undefined || point.value === undefined
    ? null
    : { timestamp: point.timestamp, value: point.value };
}

/** Each range drawing's volume over the bars of its range (`readChartRange`). */
const VOLUMES = createChartRangeCache<number | null>();

/**
 * The label rows of a range from its first point to its second: price change, percent and
 * ticks (with the symbol's tick), bars and time span, and the volume of the chart's bars
 * between the two times (every candle there, also forecast candles the chart data does not
 * hold yet). Empty until both points have a time and price.
 */
export function rangeRowsOf(
  params: DrawingFigureParams,
  stats: RangeStats
): string[] {
  const { chart, overlay, coordinates, xAxis } = params;
  const from = chartPoint(overlay.points[0]);
  const to = chartPoint(overlay.points[1]);
  const [a, b] = coordinates;
  if (from === null || to === null || a === undefined || b === undefined) {
    return [];
  }
  const bars =
    xAxis === null
      ? 0
      : xAxis.convertFromPixel(b.x) - xAxis.convertFromPixel(a.x);
  const measures = rangeMeasures({
    from,
    to,
    bars,
    volume: readChartRange(
      VOLUMES,
      chart,
      overlay,
      { from: from.timestamp, to: to.timestamp, inputs: "" },
      (list) => rangeVolume(list, from.timestamp, to.timestamp)
    ),
    tickSize: drawingTickSize(chart),
  });
  return rangeLabelRows(stats, measures, (price) =>
    formatAxisPrice(chart, price)
  );
}

function rangeFiguresWith(
  tool: RangeTool,
  params: DrawingFigureParams,
  properties: RangeProperties,
  colors: RangeColors
): OverlayFigure[] {
  const [a, b] = params.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  return trendFigures(
    rangePrimitives({
      tool,
      properties,
      colors,
      a,
      b,
      box: params.bounding,
      rows: rangeRowsOf(params, properties.stats),
      measure: params.measure,
    }),
    params.theme
  );
}

/**
 * The figures of a range tool (`rangePrimitives`) in its own colours, with the point marks
 * in a multi-selection. Nothing until the second point is placed.
 */
export function rangeFigures(
  tool: RangeTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = rangePropertiesOf(tool, params.overlay.extendData);
  return [
    ...rangeFiguresWith(tool, params, properties, rangeColors(properties)),
    ...selectionFigures(params),
  ];
}

/**
 * The figures of the Measure tool: the date and price range's geometry with every
 * stat (price change, %, ticks, bars, time span, volume), in the long token while the second
 * point is at or above the first and the short token below it. It is never saved.
 */
export function measureFigures(params: DrawingFigureParams): OverlayFigure[] {
  const from = params.overlay.points[0]?.value;
  const to = params.overlay.points[1]?.value;
  if (from === undefined || to === undefined) {
    return [];
  }
  const properties: RangeProperties = {
    ...DRAWING_DEFAULTS.range("dateAndPriceRange"),
    stats: MEASURE_STATS,
  };
  return rangeFiguresWith(
    "dateAndPriceRange",
    params,
    properties,
    measureColors(to >= from)
  );
}

function rangeTemplate(tool: RangeTool): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: RANGE_OVERLAY_NAMES[tool],
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    // A price range marks prices only, a date range times only.
    needDefaultYAxisFigure: tool !== "dateRange",
    createPointFigures: (params) =>
      rangeFigures(tool, drawingFigureParams(params)),
    createXAxisFigures: tool === "priceRange" ? null : pointTimeLabelFigures,
  };
}

RANGE_TOOLS.forEach((tool) => {
  registerOverlay(rangeTemplate(tool));
});

/**
 * The Measure tool's overlay (`MEASURE_OVERLAY_NAME`, never saved): armed from the toolbar or
 * by Shift+click, two clicks.
 */
registerOverlay<DrawingOverlayExtend>({
  name: MEASURE_OVERLAY_NAME,
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: (params) => measureFigures(drawingFigureParams(params)),
});
