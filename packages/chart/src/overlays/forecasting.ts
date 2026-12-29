import {
  registerOverlay,
  type OverlayFigure,
  type OverlayTemplate,
  type Point,
} from "klinecharts";

import { formatAxisPrice } from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  barDurationMs,
  barsBetween,
  barsPatternBars,
  barsPatternPrimitives,
  barsPatternSnapshot,
  forecastStatus,
  forecastTargetRows,
  ghostFeedBars,
  ghostFeedPrimitives,
  positionForecastPrimitives,
  sectorPrimitives,
  type ForecastBar,
} from "../drawings/geometry/forecasting";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import type {
  BarsPatternBar,
  BarsPatternProperties,
  ChartDrawingPoint,
  GhostFeedProperties,
  PositionForecastProperties,
  SectorProperties,
} from "../drawings/types";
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

/** Klinecharts templates of the FORECASTING tools besides the positions. */
export const FORECASTING_OVERLAY_NAMES = {
  positionForecast: DRAWING_TOOL_DEFINITIONS.positionForecast.overlay,
  barsPattern: DRAWING_TOOL_DEFINITIONS.barsPattern.overlay,
  ghostFeed: DRAWING_TOOL_DEFINITIONS.ghostFeed.overlay,
  sector: DRAWING_TOOL_DEFINITIONS.sector.overlay,
} as const;

function chartPoints(
  points: ReadonlyArray<Partial<Point>>
): ChartDrawingPoint[] {
  return points.flatMap((point) =>
    point.timestamp === undefined || point.value === undefined
      ? []
      : [{ timestamp: point.timestamp, value: point.value }]
  );
}

// ---------------------------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------------------------

export function positionForecastPropertiesOf(
  data: DrawingOverlayExtend
): PositionForecastProperties {
  const shape = overlayDrawingShape("positionForecast", data);
  return shape?.tool === "positionForecast"
    ? shape.properties
    : DRAWING_DEFAULTS.positionForecast();
}

export function barsPatternPropertiesOf(
  data: DrawingOverlayExtend
): BarsPatternProperties {
  const shape = overlayDrawingShape("barsPattern", data);
  return shape?.tool === "barsPattern"
    ? shape.properties
    : DRAWING_DEFAULTS.barsPattern();
}

export function ghostFeedPropertiesOf(
  data: DrawingOverlayExtend
): GhostFeedProperties {
  const shape = overlayDrawingShape("ghostFeed", data);
  return shape?.tool === "ghostFeed"
    ? shape.properties
    : DRAWING_DEFAULTS.ghostFeed();
}

export function sectorPropertiesOf(
  data: DrawingOverlayExtend
): SectorProperties {
  const shape = overlayDrawingShape("sector", data);
  return shape?.tool === "sector"
    ? shape.properties
    : DRAWING_DEFAULTS.sector();
}

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/**
 * The figures of a position forecast (`positionForecastPrimitives`): the arrow from S to T,
 * the labels, and the status the chart's bars give it (success, failure or intermediate).
 */
export function positionForecastFigures(
  params: DrawingFigureParams
): OverlayFigure[] {
  const [a, b] = params.coordinates;
  const [source, target] = chartPoints(params.overlay.points);
  if (
    a === undefined ||
    b === undefined ||
    source === undefined ||
    target === undefined
  ) {
    return [];
  }
  const properties = positionForecastPropertiesOf(params.overlay.extendData);
  const format = (price: number) => formatAxisPrice(params.chart, price);
  return [
    ...trendFigures(
      positionForecastPrimitives({
        properties,
        status: forecastStatus(source, target, params.chart.getDataList()),
        a,
        b,
        sourceRows: [format(source.value)],
        targetRows: forecastTargetRows(source, target, format),
        box: params.bounding,
        measure: params.measure,
      }),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/**
 * The bars a bars pattern draws, relative to its first open, and the price that open is drawn
 * at: the stored snapshot at the copy's first point; while no snapshot is taken yet, the
 * chart's bars between the two points at their own place.
 */
export function barsPatternSource(
  properties: BarsPatternProperties,
  points: readonly ChartDrawingPoint[],
  chartBars: readonly ForecastBar[],
  timeframe: number
): { bars: readonly BarsPatternBar[]; anchor: number } | null {
  const [first, second] = points;
  if (first === undefined || second === undefined) {
    return null;
  }
  if (properties.snapshot !== null) {
    return { bars: properties.snapshot.bars, anchor: first.value };
  }
  const source = barsBetween(chartBars, first.timestamp, second.timestamp);
  const snapshot = barsPatternSnapshot(source, timeframe);
  const open = source[0]?.open;
  return snapshot === null || open === undefined
    ? null
    : { bars: snapshot.bars, anchor: open };
}

/** The figures of a bars pattern: the copied bars in its mode, mirrored and flipped. */
export function barsPatternFigures(
  params: DrawingFigureParams
): OverlayFigure[] {
  const [a, b] = params.coordinates;
  const { yAxis } = params;
  if (a === undefined || b === undefined || yAxis === null) {
    return [];
  }
  const properties = barsPatternPropertiesOf(params.overlay.extendData);
  const bars = params.chart.getDataList();
  const source = barsPatternSource(
    properties,
    chartPoints(params.overlay.points),
    bars,
    (barDurationMs(params.chart.getPeriod(), bars) ?? 0) / 1_000
  );
  if (source === null) {
    return selectionFigures(params);
  }
  return [
    ...trendFigures(
      barsPatternPrimitives({
        mode: properties.mode,
        color: properties.color,
        bars: barsPatternBars(
          source.bars,
          properties.mirrored,
          properties.flipped
        ),
        a,
        b,
        anchor: source.anchor,
        toY: (price) => yAxis.convertToPixel(price),
      }),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/**
 * The figures of a ghost feed: its synthetic bars (`ghostFeedBars`, seeded per drawing) and,
 * while it is drawn or selected, the path through its anchors.
 */
export function ghostFeedFigures(params: DrawingFigureParams): OverlayFigure[] {
  const { chart, overlay, xAxis, yAxis } = params;
  const bars = chart.getDataList();
  const barMs = barDurationMs(chart.getPeriod(), bars);
  if (xAxis === null || yAxis === null || barMs === null) {
    return [];
  }
  const properties = ghostFeedPropertiesOf(overlay.extendData);
  const precision = chart.getSymbol()?.pricePrecision ?? 2;
  const synthetic = ghostFeedBars({
    anchors: chartPoints(overlay.points),
    barMs,
    averageHL: properties.averageHL,
    variance: properties.variance,
    seed: properties.seed,
    priceUnit: drawingTickSize(chart) ?? 10 ** -precision,
  });
  const toX = (timestamp: number) => xAxis.convertTimestampToPixel(timestamp);
  const first = synthetic[0]?.timestamp ?? 0;
  const showPath =
    isOverlayInProgress(overlay) || overlay.extendData?.selected === true;
  return [
    ...trendFigures(
      ghostFeedPrimitives({
        properties,
        bars: synthetic,
        toX,
        toY: (price) => yAxis.convertToPixel(price),
        barSpace: Math.abs(toX(first + barMs) - toX(first)),
        path: showPath ? params.coordinates : null,
      }),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/** The figures of a sector: the radius while the end angle is placed, then the slice. */
export function sectorFigures(params: DrawingFigureParams): OverlayFigure[] {
  const [center, start, end] = params.coordinates;
  if (center === undefined || start === undefined) {
    return [];
  }
  return [
    ...trendFigures(
      sectorPrimitives(
        sectorPropertiesOf(params.overlay.extendData),
        center,
        start,
        end ?? null
      ),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

/** Clicks of a ghost feed: anchors until the double-click (an open point count). */
const OPEN_TOTAL_STEP = Number.MAX_SAFE_INTEGER;

function template(
  name: string,
  totalStep: number,
  figures: (params: DrawingFigureParams) => OverlayFigure[]
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name,
    totalStep,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) => figures(drawingFigureParams(params)),
    createXAxisFigures: pointTimeLabelFigures,
  };
}

registerOverlay(
  template(
    FORECASTING_OVERLAY_NAMES.positionForecast,
    3,
    positionForecastFigures
  )
);
registerOverlay(
  template(FORECASTING_OVERLAY_NAMES.barsPattern, 3, barsPatternFigures)
);
registerOverlay(
  template(
    FORECASTING_OVERLAY_NAMES.ghostFeed,
    OPEN_TOTAL_STEP,
    ghostFeedFigures
  )
);
registerOverlay(template(FORECASTING_OVERLAY_NAMES.sector, 4, sectorFigures));
