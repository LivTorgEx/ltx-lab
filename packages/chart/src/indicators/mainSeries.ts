import {
  registerIndicator,
  type Bounding,
  type Chart,
  type IndicatorDrawParams,
  type IndicatorTooltipData,
  type KLineData,
  type XAxis,
  type YAxis,
} from "klinecharts";

import {
  seriesGeometry,
  seriesRows,
  type SeriesFrame,
  type SeriesFrameBar,
  type SeriesPrimitive,
  type SeriesRow,
} from "../chartTypes/seriesGeometry";
import { resolveChartColor } from "../display/chartColor";
import type { ChartTheme } from "../display/chartTheme";
import { chartTypeDrawing } from "../display/chartType";
import { dropHighLowMarks, paintHighLowMarks } from "../display/highLowMarks";
import type { ChartType, ChartTypeStyles } from "../types/client/chart";
import type { ChartColor } from "../types/client/color";

/** Name of the main-series indicator template. */
export const MAIN_SERIES_INDICATOR_NAME = "ltxMainSeries";

/** Indicator id of the chart's main series (one per chart, on the candle pane). */
export const MAIN_SERIES_INDICATOR_ID = "main_series";

/** The redraws asked for on each chart: the main series' `extendData`. */
const REDRAWS = new WeakMap<Pick<Chart, "overrideIndicator">, number>();

/**
 * Draws the candle pane of `chart` again, for what its draws read outside klinecharts (the
 * lower-timeframe bars, the legend's boxes): the main series draws again when its
 * `extendData` changes, and each chart counts its own redraws, so every call is a change.
 */
export function redrawMainSeries(
  chart: Pick<Chart, "overrideIndicator">
): void {
  const redraws = (REDRAWS.get(chart) ?? 0) + 1;
  REDRAWS.set(chart, redraws);
  chart.overrideIndicator({
    name: MAIN_SERIES_INDICATOR_NAME,
    id: MAIN_SERIES_INDICATOR_ID,
    extendData: redraws,
  });
}

/** What the main series draws. */
export type MainSeriesSpec = {
  chartType: ChartType;
  styles: ChartTypeStyles;
  theme: ChartTheme;
  /** The legend's eye of the symbol row: off draws nothing. */
  visible: boolean;
  /**
   * Display row "High and low marks" (`display.highLowMarks`): the in-pane marks of the visible
   * high and low (`display/highLowMarks.ts`).
   */
  highLowMarks: boolean;
};

/** What a chart type painter gets on each draw of the main series. */
export type MainSeriesPaintContext = {
  ctx: CanvasRenderingContext2D;
  chart: Chart;
  bounding: Bounding;
  xAxis: XAxis;
  yAxis: YAxis;
  frame: SeriesFrame;
  styles: ChartTypeStyles;
  /** The CSS colour of a chart colour in the chart's theme. */
  color: (color: ChartColor) => string;
  /** The canvas font of value texts, in the theme's font. */
  font: string;
};

/** Paints a chart type the main series draws without the shapes of `seriesGeometry`. */
export type MainSeriesPainter = (context: MainSeriesPaintContext) => void;

const PAINTERS = new Map<ChartType, MainSeriesPainter>();

/**
 * Registers the painter of a chart type whose shapes need more than the chart bars (Kagi,
 * Point & figure, Volume footprint, Time price opportunity, the session profiles). A painter
 * replaces the `seriesGeometry` shapes of its type.
 */
export function registerMainSeriesPainter(
  chartType: ChartType,
  painter: MainSeriesPainter
): void {
  PAINTERS.set(chartType, painter);
}

/** Font size of the High-low labels in px (klinecharts' default text size). */
const VALUE_TEXT_SIZE = 12;

/**
 * The calc of the main series: per bar the prices the type spans (its figures `high` and
 * `low`), which set the candle pane's price range. The averaged price sources are computed
 * from each bar here, so no loader adds them. A native type returns none: its bars set the
 * range.
 */
export function mainSeriesCalc(
  spec: Pick<MainSeriesSpec, "chartType" | "styles">
): (dataList: KLineData[]) => SeriesRow[] {
  return (dataList) =>
    chartTypeDrawing(spec.chartType, spec.styles).mainSeries
      ? seriesRows(spec.chartType, spec.styles, dataList)
      : [];
}

/** The visible bars of `dataList` from `from` to `to` (exclusive), one more on each side. */
export function mainSeriesFrameBars(
  dataList: readonly KLineData[],
  from: number,
  to: number,
  toX: (index: number) => number
): SeriesFrameBar[] {
  const start = Math.max(0, from - 1);
  const end = Math.min(dataList.length, to + 1);
  const bars: SeriesFrameBar[] = [];
  for (let index = start; index < end; index += 1) {
    const bar = dataList[index];
    if (bar !== undefined) {
      bars.push({ x: toX(index), bar, prev: dataList[index - 1] ?? null });
    }
  }
  return bars;
}

function frameOf(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  bounding: Bounding,
  xAxis: XAxis,
  yAxis: YAxis,
  font: string
): SeriesFrame {
  const { from, to } = chart.getVisibleRange();
  const { bar, gapBar, halfGapBar } = chart.getBarSpace();
  const precision = chart.getSymbol()?.pricePrecision ?? 2;
  return {
    bars: mainSeriesFrameBars(chart.getDataList(), from, to, (index) =>
      xAxis.convertToPixel(index)
    ),
    barSpace: bar,
    gapBar,
    halfGapBar,
    toY: (price) => yAxis.convertToPixel(price),
    height: bounding.height,
    formatPrice: (price) => price.toFixed(precision),
    textWidth: (text) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    },
  };
}

function tracePath(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[]
): void {
  ctx.beginPath();
  points.forEach(({ x, y }, index) => {
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
}

function assertNever(value: never): never {
  throw new Error(`Unexpected series shape: ${JSON.stringify(value)}`);
}

/** Paints the shapes of `seriesGeometry` on the pane canvas. */
export function paintSeriesPrimitives(
  ctx: CanvasRenderingContext2D,
  shapes: readonly SeriesPrimitive[],
  color: (color: ChartColor) => string,
  font: string
): void {
  for (const shape of shapes) {
    switch (shape.kind) {
      case "rect":
        if (shape.fill !== null) {
          ctx.fillStyle = color(shape.fill);
          ctx.fillRect(shape.x, shape.y, shape.width, shape.height);
        }
        if (shape.stroke !== null) {
          ctx.strokeStyle = color(shape.stroke);
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(
            shape.x + 0.5,
            shape.y + 0.5,
            Math.max(0, shape.width - 1),
            Math.max(0, shape.height - 1)
          );
        }
        break;
      case "polyline":
        if (shape.points.length > 1) {
          tracePath(ctx, shape.points);
          ctx.strokeStyle = color(shape.color);
          ctx.lineWidth = shape.width;
          ctx.lineJoin = "round";
          ctx.setLineDash(shape.dash);
          ctx.stroke();
        }
        break;
      case "polygon":
        if (shape.points.length > 2) {
          tracePath(ctx, shape.points);
          ctx.closePath();
          if (shape.fill.kind === "solid") {
            ctx.fillStyle = color(shape.fill.color);
          } else {
            const gradient = ctx.createLinearGradient(
              0,
              shape.fill.fromY,
              0,
              shape.fill.toY
            );
            gradient.addColorStop(0, color(shape.fill.top));
            gradient.addColorStop(1, color(shape.fill.bottom));
            ctx.fillStyle = gradient;
          }
          ctx.fill();
        }
        break;
      case "circle":
        ctx.beginPath();
        ctx.arc(shape.x, shape.y, shape.radius, 0, 2 * Math.PI);
        ctx.fillStyle = color(shape.fill);
        ctx.fill();
        break;
      case "text":
        ctx.font = font;
        ctx.textAlign = "center";
        ctx.textBaseline = shape.baseline;
        ctx.fillStyle = color(shape.color);
        ctx.fillText(shape.text, shape.x, shape.y);
        break;
      default:
        assertNever(shape);
    }
  }
}

/** What the draw of the main series reads from klinecharts. */
type MainSeriesDrawParams = Pick<
  IndicatorDrawParams<SeriesRow, number, number>,
  "ctx" | "chart" | "bounding" | "xAxis" | "yAxis"
>;

/** Paints the chart type's shapes over the visible bars, or its registered painter. */
function paintMainSeries(
  spec: MainSeriesSpec,
  { ctx, chart, bounding, xAxis, yAxis }: MainSeriesDrawParams
): void {
  const font = `${VALUE_TEXT_SIZE}px ${spec.theme.fontFamily}`;
  const frame = frameOf(ctx, chart, bounding, xAxis, yAxis, font);
  const color = (value: ChartColor) => resolveChartColor(value, spec.theme);
  const painter = PAINTERS.get(spec.chartType);
  if (painter !== undefined) {
    painter({
      ctx,
      chart,
      bounding,
      xAxis,
      yAxis,
      frame,
      styles: spec.styles,
      color,
      font,
    });
  } else {
    paintSeriesPrimitives(
      ctx,
      seriesGeometry(spec.chartType, spec.styles, frame),
      color,
      font
    );
  }
}

/**
 * The draw of the main series: the chart type's shapes over the visible bars, or its
 * registered painter, then the in-pane high and low marks (klinecharts' own marks are off,
 * `priceMarkStyles`). A draw without the marks drops them (`dropHighLowMarks`). Returns `true`,
 * so klinecharts draws no figure of its own.
 */
export function mainSeriesDraw(
  spec: MainSeriesSpec
): (params: MainSeriesDrawParams) => boolean {
  return (params) => {
    if (!spec.visible) {
      dropHighLowMarks(params.chart);
      return true;
    }
    if (chartTypeDrawing(spec.chartType, spec.styles).mainSeries) {
      paintMainSeries(spec, params);
    }
    if (spec.highLowMarks) {
      paintHighLowMarks(params);
    } else {
      dropHighLowMarks(params.chart);
    }
    return true;
  };
}

/** The main series has no row in klinecharts' own indicator tooltip: the legend shows the symbol. */
function emptyTooltip(): IndicatorTooltipData {
  return { name: "", calcParamsText: "", features: [], legends: [] };
}

/**
 * The template. Each chart sets `calc` and `draw` of its spec with `overrideIndicator`; the
 * template itself draws nothing.
 */
registerIndicator<SeriesRow>({
  name: MAIN_SERIES_INDICATOR_NAME,
  shortName: "",
  series: "price",
  figures: [{ key: "high" }, { key: "low" }],
  calc: () => [],
  draw: () => true,
  createTooltipDataSource: emptyTooltip,
  styles: { tooltip: { showRule: "none" }, lastValueMark: { show: false } },
});
