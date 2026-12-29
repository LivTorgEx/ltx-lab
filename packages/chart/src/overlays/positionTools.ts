import {
  registerOverlay,
  type Chart,
  type OverlayFigure,
  type OverlayPerformEventParams,
  type OverlayTemplate,
  type Point,
  type YAxis,
} from "klinecharts";

import { formatAxisPrice } from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { handleFigures } from "../drawings/figures";
import { barDurationMs } from "../drawings/geometry/forecasting";
import { priceAxisLabel } from "../drawings/geometry/lines";
import {
  placedPositionPoints,
  positionLabels,
  positionOutcome,
  positionPlacementScale,
  positionPnl,
  positionPrimitives,
  positionStats,
  shareEndTime,
  type PositionLevels,
  type PositionOutcome,
  type PositionPlacementScale,
} from "../drawings/geometry/positionTools";
import {
  drawingHandles,
  handlePosition,
  type PlacedHandle,
} from "../drawings/handles";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import type { PositionTool, RiskRewardProperties } from "../drawings/types";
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

/** The position tools of the drawing toolbar's slot 5, in TradingView's fly-out order. */
const POSITION_TOOLS: readonly PositionTool[] = [
  "longPosition",
  "shortPosition",
];

/** Klinecharts template of each position tool (`DRAWING_TOOL_DEFINITIONS`). */
export const POSITION_OVERLAY_NAMES: Readonly<Record<PositionTool, string>> = {
  longPosition: DRAWING_TOOL_DEFINITIONS.longPosition.overlay,
  shortPosition: DRAWING_TOOL_DEFINITIONS.shortPosition.overlay,
};

/** A position's properties from its overlay data; the tool's defaults while drawn. */
export function riskRewardPropertiesOf(
  tool: PositionTool,
  data: DrawingOverlayExtend
): RiskRewardProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "longPosition":
      case "shortPosition":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.riskReward(tool);
}

// ---------------------------------------------------------------------------------------------
// One-click placement
// ---------------------------------------------------------------------------------------------

/**
 * The chart scale of a position being placed, per the engine's points array of the overlay:
 * the template records it while it draws the overlay, and `performEventMoveForDrawing` (which
 * gets no chart) reads it to give the profit and stop points their end time.
 */
const PLACEMENT_SCALES = new WeakMap<
  ReadonlyArray<Partial<Point>>,
  PositionPlacementScale
>();

/** The bar times and visible price span a one-click placement reads. */
export function placementScale(
  chart: Pick<Chart, "getDataList" | "getPeriod">,
  yAxis: Pick<YAxis, "convertFromPixel"> | null,
  height: number
): PositionPlacementScale {
  const bars = chart.getDataList();
  return positionPlacementScale(
    bars,
    barDurationMs(chart.getPeriod(), bars),
    yAxis === null
      ? 0
      : Math.abs(yAxis.convertFromPixel(0) - yAxis.convertFromPixel(height))
  );
}

/** Remembers the scale of a position overlay that is being placed. */
export function recordPlacementScale(
  points: ReadonlyArray<Partial<Point>>,
  scale: PositionPlacementScale
): void {
  PLACEMENT_SCALES.set(points, scale);
}

/**
 * One click places a position (TradingView docs): while the entry follows the pointer, the
 * profit and stop points follow it at the default distance and end time (`POSITION_PLACEMENT`),
 * so the click ends the drawing with its three points. A tap with no pointer move before it
 * finds no recorded scale here (the overlay was never drawn); the drawing controller places the
 * two points then, from the same `placedPositionPoints`.
 */
export function placePosition(
  tool: PositionTool,
  { points, performPointIndex }: OverlayPerformEventParams
): void {
  const entry = points[0];
  const scale = PLACEMENT_SCALES.get(points);
  if (performPointIndex !== 0 || entry === undefined || scale === undefined) {
    return;
  }
  const placed = placedPositionPoints(tool, entry, scale);
  if (placed === null) {
    return;
  }
  const [, profit, stop] = placed;
  if (profit !== undefined && stop !== undefined) {
    points[1] = profit;
    points[2] = stop;
  }
}

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

function levelsOf(params: DrawingFigureParams): PositionLevels | null {
  const [entry, profit, stop] = params.overlay.points;
  return entry?.value === undefined ||
    profit?.value === undefined ||
    stop?.value === undefined
    ? null
    : { entry: entry.value, profit: profit.value, stop: stop.value };
}

/** The position's derived handles (profit and stop edges, end edge) where they are drawn. */
export function positionHandles(
  tool: PositionTool,
  params: DrawingFigureParams
): PlacedHandle[] {
  return drawingHandles(tool).flatMap((name) => {
    const at = handlePosition(tool, name, params.coordinates);
    return at === null ? [] : [{ name, at }];
  });
}

/** Each position drawing's outcome over the bars of its range (`readChartRange`). */
const OUTCOMES = createChartRangeCache<PositionOutcome>();

/**
 * The figures of a long or short position (`positionPrimitives`): its areas, entry line and
 * the line to the close found by the walk of the chart's bars from its entry to its end time
 * (every candle there, also forecast candles the chart data does not hold yet); the labels
 * while the stats show ("Always show stats", selected or being placed); and, in the
 * selection, the profit, stop and end handles and the point marks.
 */
export function positionFigures(
  tool: PositionTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const { chart, overlay, coordinates, xAxis, yAxis } = params;
  const [entry, profit, stop] = coordinates;
  const levels = levelsOf(params);
  const entryTime = overlay.points[0]?.timestamp;
  const endTime = overlay.points[1]?.timestamp;
  if (
    entry === undefined ||
    profit === undefined ||
    stop === undefined ||
    levels === null
  ) {
    return [];
  }
  const properties = riskRewardPropertiesOf(tool, overlay.extendData);
  const { inputs } = properties;
  const stats = positionStats(tool, levels, inputs, drawingTickSize(chart));
  const outcome =
    entryTime === undefined || endTime === undefined
      ? ({ kind: "open", price: null, timestamp: null } as const)
      : readChartRange(
          OUTCOMES,
          chart,
          overlay,
          {
            from: entryTime,
            to: endTime,
            inputs: `${tool}:${levels.entry}:${levels.profit}:${levels.stop}`,
          },
          (bars) => positionOutcome(tool, levels, bars, entryTime, endTime)
        );
  const pnl =
    outcome.price === null
      ? 0
      : positionPnl(
          tool,
          levels.entry,
          outcome.price,
          stats.qty,
          inputs.lotSize
        );
  const exit =
    outcome.price === null ||
    outcome.timestamp === null ||
    xAxis === null ||
    yAxis === null
      ? null
      : {
          x: xAxis.convertTimestampToPixel(outcome.timestamp),
          y: yAxis.convertToPixel(outcome.price),
        };
  const selected = overlay.extendData?.selected === true;
  const shown =
    properties.alwaysShowStats || selected || isOverlayInProgress(overlay);
  const primitives = positionPrimitives({
    properties,
    entry,
    profit,
    stop,
    exit,
    outcome: outcome.kind,
    labels: shown
      ? positionLabels(
          stats,
          outcome,
          pnl,
          inputs.accountSize,
          { qtyPrecision: inputs.qtyPrecision, compact: properties.compact },
          (price) => formatAxisPrice(chart, price)
        )
      : null,
    box: params.bounding,
    measure: params.measure,
  });
  return [
    ...trendFigures(primitives, params.theme),
    ...(selected
      ? handleFigures(positionHandles(tool, params), params.theme)
      : []),
    ...selectionFigures(params),
  ];
}

/** The entry, profit and stop prices on the price axis ("Show price labels"). */
export function positionYAxisFigures(
  tool: PositionTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = riskRewardPropertiesOf(tool, params.overlay.extendData);
  if (!properties.showPriceLabels) {
    return [];
  }
  const axis = {
    fromZero: params.yAxis?.isFromZero() ?? true,
    width: params.bounding.width,
  };
  const colors = [
    properties.stroke.color,
    { ...properties.profitFill.color, opacity: 1 },
    { ...properties.stopFill.color, opacity: 1 },
  ];
  const labels = params.coordinates.slice(0, 3).flatMap((at, index) => {
    const value = params.overlay.points[index]?.value;
    const color = colors[index];
    return value === undefined || color === undefined
      ? []
      : [
          priceAxisLabel(
            `price:${index}`,
            at.y,
            formatAxisPrice(params.chart, value),
            color,
            axis
          ),
        ];
  });
  return trendFigures(labels, params.theme);
}

function positionTemplate(
  tool: PositionTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: POSITION_OVERLAY_NAMES[tool],
    // One click: the profit and stop points come with the entry (`placePosition`).
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: (params) => {
      if (isOverlayInProgress(params.overlay)) {
        recordPlacementScale(
          params.overlay.points,
          placementScale(params.chart, params.yAxis, params.bounding.height)
        );
      }
      return positionFigures(tool, drawingFigureParams(params));
    },
    createXAxisFigures: pointTimeLabelFigures,
    createYAxisFigures: (params) =>
      positionYAxisFigures(tool, drawingFigureParams(params)),
    performEventMoveForDrawing: (params) => placePosition(tool, params),
    performEventPressedMove: ({ points, performPointIndex }) =>
      shareEndTime(points, performPointIndex),
  };
}

POSITION_TOOLS.forEach((tool) => {
  registerOverlay(positionTemplate(tool));
});
