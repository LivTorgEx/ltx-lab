import {
  registerOverlay,
  type Coordinate,
  type OverlayCreateFiguresCallbackParams,
  type OverlayFigure,
} from "klinecharts";

import { readChartTheme } from "../display/chartTheme";
import { LOG_AXIS_NAME } from "../display/priceScale";
import { fibDefaults } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  drawingFigures,
  selectionPointFigures,
  type DrawingPrimitive,
  type SavedDrawingOverlayData,
} from "../drawings/figures";
import {
  FIB_TOOL_FEATURES,
  fibonacciPrimitives,
  type LevelToolFrame,
} from "../drawings/geometry/fibonacci";
import type { DrawingTool, FibProperties, FibTool } from "../drawings/types";
import { pointTimeLabelFigures } from "./lines";

/** Price digits when the chart has no symbol yet (klinecharts' default). */
const DEFAULT_PRICE_PRECISION = 2;

/**
 * The pane a level tool's template draws on: the points placed so far (pixels and prices),
 * the pane size, the y axis (value space, log or not), the bar width and the chart's price
 * format; `null` without a y axis.
 */
export function levelToolFrame<Data>({
  chart,
  overlay,
  coordinates,
  bounding,
  yAxis,
}: OverlayCreateFiguresCallbackParams<Data>): LevelToolFrame | null {
  if (yAxis === null) {
    return null;
  }
  const values: number[] = [];
  for (const point of overlay.points) {
    if (point.value === undefined) {
      break;
    }
    values.push(point.value);
  }
  const count = Math.min(values.length, coordinates.length);
  const precision =
    chart.getSymbol()?.pricePrecision ?? DEFAULT_PRICE_PRECISION;
  const bar = chart.getBarSpace().bar;
  return {
    coordinates: coordinates.slice(0, count),
    values: values.slice(0, count),
    width: bounding.width,
    height: bounding.height,
    valueToY: (value) => yAxis.convertToPixel(value),
    logScale: yAxis.name === LOG_AXIS_NAME,
    barSpace: bar > 0 ? bar : null,
    formatPrice: (price) =>
      chart
        .getDecimalFold()
        .format(chart.getThousandsSeparator().format(price.toFixed(precision))),
  };
}

/**
 * The figures of a level tool's primitives in the chart's theme, with the point marks while
 * the drawing is in a multi-selection.
 */
export function levelToolFigures(
  dom: Element | null,
  primitives: readonly DrawingPrimitive[],
  coordinates: readonly Coordinate[],
  selected: boolean
): OverlayFigure[] {
  const theme = readChartTheme(dom);
  return [
    ...drawingFigures(primitives, theme),
    ...(selected ? selectionPointFigures(coordinates, theme) : []),
  ];
}

/** Clicks of a tool: its fixed point count. */
export function toolClicks(tool: DrawingTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count : rule.min;
}

/**
 * The template of a Fibonacci tool. A saved drawing passes its properties in `extendData`;
 * while it is drawn there are none and the tool's defaults are drawn (a new retracement gets
 * the 24-level set, a v1 one keeps its 7 levels from its stored properties).
 */
function registerFibonacciTemplate(tool: FibTool): void {
  const defaults = fibDefaults(tool);
  registerOverlay<SavedDrawingOverlayData<FibProperties> | undefined>({
    name: DRAWING_TOOL_DEFINITIONS[tool].overlay,
    totalStep: toolClicks(tool) + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) => {
      const frame = levelToolFrame(params);
      const data = params.overlay.extendData;
      const primitives =
        frame === null
          ? []
          : fibonacciPrimitives(tool, data?.properties ?? defaults, frame);
      return levelToolFigures(
        params.chart.getDom(),
        primitives,
        params.coordinates,
        data?.selected ?? false
      );
    },
    createXAxisFigures: pointTimeLabelFigures,
  });
}

/**
 * The Fibonacci tools of the drawing toolbar (slot 3): retracement (`ltxFibRetracement`),
 * trend-based extension, channel, time zone, speed resistance fan, trend-based time, circles,
 * spiral, speed resistance arcs, wedge and pitchfan.
 */
Object.values(FIB_TOOL_FEATURES).forEach(({ tool }) =>
  registerFibonacciTemplate(tool)
);
