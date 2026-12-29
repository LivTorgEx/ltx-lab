import type {
  ChartAreaTypeStyle,
  ChartBarsTypeStyle,
  ChartBaselineTypeStyle,
  ChartCandleTypeStyle,
  ChartColumnsTypeStyle,
  ChartHighLowTypeStyle,
  ChartHlcAreaTypeStyle,
  ChartLineTypeStyle,
  ChartPriceSource,
  ChartSeriesLine,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { drawingLineDash } from "../drawings/drawingStyles";
import { priceSourceValue, type PriceSourceBar } from "./priceSource";

/** A bar the main series draws: its prices and, for volume candles, its volume. */
export type SeriesBar = PriceSourceBar & { volume?: number };

/** A point in pane pixels (y from the pane top). */
export type SeriesPoint = { x: number; y: number };

/** How a polygon is filled: one colour, or a vertical gradient from `top` at `fromY` to `bottom` at `toY`. */
export type SeriesFill =
  | { kind: "solid"; color: ChartColor }
  | {
      kind: "gradient";
      top: ChartColor;
      bottom: ChartColor;
      fromY: number;
      toY: number;
    };

/** What the main series paints: pixel shapes with chart colours (resolved when painted). */
export type SeriesPrimitive =
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      fill: ChartColor | null;
      stroke: ChartColor | null;
    }
  | {
      kind: "polyline";
      points: SeriesPoint[];
      color: ChartColor;
      width: number;
      /** Dash and gap lengths in px; empty = solid. */
      dash: number[];
    }
  | { kind: "polygon"; points: SeriesPoint[]; fill: SeriesFill }
  | { kind: "circle"; x: number; y: number; radius: number; fill: ChartColor }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      color: ChartColor;
      /** The text sits above `y` (`"bottom"`) or below it (`"top"`). */
      baseline: "bottom" | "top";
    };

/** One bar of the frame: its x centre, its prices and the bar before it. */
export type SeriesFrameBar = {
  x: number;
  bar: SeriesBar;
  /** The previous bar of the data list, also when it is outside the frame; `null` for the first. */
  prev: SeriesBar | null;
};

/** The bars to draw and how prices map to pane pixels. */
export type SeriesFrame = {
  /** The visible bars, oldest first, with one bar beyond each edge when there is one. */
  bars: readonly SeriesFrameBar[];
  /** Distance between two bar centres (klinecharts `bar`): the room of one bar's labels. */
  barSpace: number;
  /** Body width of a bar (klinecharts `gapBar`) and half of it. */
  gapBar: number;
  halfGapBar: number;
  /** Pane pixel y of a price. */
  toY: (price: number) => number;
  /** Pane height in px; its bottom is the base of columns and area fills. */
  height: number;
  /** A price as the price axis shows it (High-low labels). */
  formatPrice: (price: number) => string;
  /** Width in px of a value text in the font it is painted with (High-low labels). */
  textWidth: (text: string) => number;
};

/**
 * Bar colour rule: up when the close is at or above its reference, as TradingView draws it
 * (unverified).
 */
function isUp(
  bar: SeriesBar,
  prev: SeriesBar | null,
  byPreviousClose: boolean
): boolean {
  const reference = byPreviousClose && prev !== null ? prev.close : bar.open;
  return bar.close >= reference;
}

/**
 * Thickness of a bar's line and ticks: 1 px for thin bars, otherwise klinecharts' OHLC size
 * (`round(gapBar × 0.2)` within 1 to 8 px, made even above 2).
 */
export function barTickWidth(gapBar: number, thin: boolean): number {
  if (thin) {
    return 1;
  }
  const size = Math.min(Math.max(Math.round(gapBar * 0.2), 1), 8);
  return size > 2 && size % 2 === 1 ? size - 1 : size;
}

/** Bars: a high-low line, the open tick on the left (not for HLC bars), the close tick on the right. */
export function barsGeometry(
  frame: SeriesFrame,
  style: ChartBarsTypeStyle
): SeriesPrimitive[] {
  const width = barTickWidth(frame.gapBar, style.thinBars);
  const half = Math.floor(width / 2);
  const openTick = frame.halfGapBar - half;
  const closeTick = frame.halfGapBar - (width - half);
  return frame.bars.flatMap(({ x, bar, prev }) => {
    const color = isUp(bar, prev, style.colorByPreviousClose)
      ? style.up
      : style.down;
    const highY = frame.toY(bar.high);
    const lowY = frame.toY(bar.low);
    const top = Math.min(highY, lowY);
    const shapes: SeriesPrimitive[] = [
      {
        kind: "rect",
        x: x - half,
        y: top,
        width,
        height: Math.max(1, Math.abs(lowY - highY)),
        fill: color,
        stroke: null,
      },
    ];
    if (!style.hlcBars && openTick > 0) {
      shapes.push({
        kind: "rect",
        x: x - frame.halfGapBar,
        y: frame.toY(bar.open) - half,
        width: openTick,
        height: width,
        fill: color,
        stroke: null,
      });
    }
    if (closeTick > 0) {
      shapes.push({
        kind: "rect",
        x: x - half + width,
        y: frame.toY(bar.close) - half,
        width: closeTick,
        height: width,
        fill: color,
        stroke: null,
      });
    }
    return shapes;
  });
}

/**
 * Volume candles: candles whose body width is the bar's share of the largest volume among the
 * frame's bars, at least 1 px (unverified). The wick is drawn above and below the body only.
 */
export function volumeCandlesGeometry(
  frame: SeriesFrame,
  style: ChartCandleTypeStyle
): SeriesPrimitive[] {
  const maxVolume = frame.bars.reduce(
    (max, { bar }) => Math.max(max, bar.volume ?? 0),
    0
  );
  return frame.bars.flatMap(({ x, bar, prev }) => {
    const up = isUp(bar, prev, style.colorByPreviousClose);
    const width =
      maxVolume > 0
        ? Math.max(1, (frame.gapBar * (bar.volume ?? 0)) / maxVolume)
        : frame.gapBar;
    const openY = frame.toY(bar.open);
    const closeY = frame.toY(bar.close);
    const highY = frame.toY(bar.high);
    const lowY = frame.toY(bar.low);
    const bodyTop = Math.min(openY, closeY);
    const bodyBottom = Math.max(openY, closeY);
    const wickTop = Math.min(highY, lowY);
    const wickBottom = Math.max(highY, lowY);
    const shapes: SeriesPrimitive[] = [];
    if (style.wick.visible) {
      const wick = up ? style.wick.up : style.wick.down;
      if (bodyTop > wickTop) {
        shapes.push({
          kind: "rect",
          x,
          y: wickTop,
          width: 1,
          height: bodyTop - wickTop,
          fill: wick,
          stroke: null,
        });
      }
      if (wickBottom > bodyBottom) {
        shapes.push({
          kind: "rect",
          x,
          y: bodyBottom,
          width: 1,
          height: wickBottom - bodyBottom,
          fill: wick,
          stroke: null,
        });
      }
    }
    const fill = style.body.visible
      ? up
        ? style.body.up
        : style.body.down
      : null;
    const stroke = style.borders.visible
      ? up
        ? style.borders.up
        : style.borders.down
      : null;
    if (fill !== null || stroke !== null) {
      shapes.push({
        kind: "rect",
        x: x - width / 2,
        y: bodyTop,
        width,
        height: Math.max(1, bodyBottom - bodyTop),
        fill,
        stroke,
      });
    }
    return shapes;
  });
}

function sourcePoints(
  frame: SeriesFrame,
  source: ChartPriceSource
): SeriesPoint[] {
  return frame.bars.map(({ x, bar }) => ({
    x,
    y: frame.toY(priceSourceValue(bar, source)),
  }));
}

function polyline(
  points: SeriesPoint[],
  line: ChartSeriesLine,
  dash: number[] = []
): SeriesPrimitive {
  return {
    kind: "polyline",
    points,
    color: line.color,
    width: line.width,
    dash,
  };
}

/** Line: the price source of each bar joined by a line in the line style. */
export function lineGeometry(
  frame: SeriesFrame,
  style: ChartLineTypeStyle
): SeriesPrimitive[] {
  return [
    polyline(
      sourcePoints(frame, style.priceSource),
      style.line,
      drawingLineDash(style.lineStyle, style.line.width)
    ),
  ];
}

/** Radius of a line marker: one pixel more than the line width (unverified). */
export function lineMarkerRadius(width: number): number {
  return width + 1;
}

/** Line with markers: the line and a dot at each bar's value. */
export function lineWithMarkersGeometry(
  frame: SeriesFrame,
  style: ChartLineTypeStyle
): SeriesPrimitive[] {
  const points = sourcePoints(frame, style.priceSource);
  const radius = lineMarkerRadius(style.line.width);
  return [
    polyline(
      points,
      style.line,
      drawingLineDash(style.lineStyle, style.line.width)
    ),
    ...points.map(
      ({ x, y }): SeriesPrimitive => ({
        kind: "circle",
        x,
        y,
        radius,
        fill: style.line.color,
      })
    ),
  ];
}

/** Step line: horizontal at each value to the next bar's x, then vertical to the next value. */
export function stepLinePoints(points: readonly SeriesPoint[]): SeriesPoint[] {
  return points.flatMap((point, index) => {
    const previous = points[index - 1];
    return previous === undefined
      ? [point]
      : [{ x: point.x, y: previous.y }, point];
  });
}

export function stepLineGeometry(
  frame: SeriesFrame,
  style: ChartLineTypeStyle
): SeriesPrimitive[] {
  return [
    polyline(
      stepLinePoints(sourcePoints(frame, style.priceSource)),
      style.line,
      drawingLineDash(style.lineStyle, style.line.width)
    ),
  ];
}

/** The area under `points` down to the pane bottom. */
function areaUnder(
  points: readonly SeriesPoint[],
  height: number
): SeriesPoint[] {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    return [];
  }
  return [...points, { x: last.x, y: height }, { x: first.x, y: height }];
}

/**
 * Area (price sources the native area cannot follow): the line and a fill down to the pane
 * bottom, fading from the top colour at the highest point to the bottom colour at the bottom.
 */
export function areaGeometry(
  frame: SeriesFrame,
  style: ChartAreaTypeStyle
): SeriesPrimitive[] {
  const points = sourcePoints(frame, style.priceSource);
  if (points.length === 0) {
    return [];
  }
  const fromY = Math.min(...points.map(({ y }) => y));
  return [
    {
      kind: "polygon",
      points: areaUnder(points, frame.height),
      fill: {
        kind: "gradient",
        top: style.fillTop,
        bottom: style.fillBottom,
        fromY,
        toY: frame.height,
      },
    },
    polyline(points, style.line),
  ];
}

/** The band between two lines of equal length: `upper` forward, `lower` back. */
function band(
  upper: readonly SeriesPoint[],
  lower: readonly SeriesPoint[]
): SeriesPoint[] {
  return [...upper, ...[...lower].reverse()];
}

/** HLC area: the high, low and close lines, filled high to close and close to low. */
export function hlcAreaGeometry(
  frame: SeriesFrame,
  style: ChartHlcAreaTypeStyle
): SeriesPrimitive[] {
  if (frame.bars.length === 0) {
    return [];
  }
  const highs = sourcePoints(frame, "high");
  const lows = sourcePoints(frame, "low");
  const closes = sourcePoints(frame, "close");
  return [
    {
      kind: "polygon",
      points: band(highs, closes),
      fill: { kind: "solid", color: style.fillHighClose },
    },
    {
      kind: "polygon",
      points: band(closes, lows),
      fill: { kind: "solid", color: style.fillCloseLow },
    },
    polyline(highs, style.high),
    polyline(lows, style.low),
    polyline(closes, style.close),
  ];
}

/** Pixel y of the baseline: `percent` of the pane height from its bottom. */
export function baselineY(height: number, percent: number): number {
  return height * (1 - percent / 100);
}

/** A run of the baseline series on one side of the base, crossing points included. */
export type BaselineRun = { side: "top" | "bottom"; points: SeriesPoint[] };

/**
 * The series split at the base `baseY`: consecutive points on one side form a run, and where
 * the line crosses the base the crossing point (interpolated) ends one run and starts the next.
 * A point on the base belongs to the top side.
 */
export function baselineRuns(
  points: readonly SeriesPoint[],
  baseY: number
): BaselineRun[] {
  const runs: BaselineRun[] = [];
  for (const point of points) {
    const side = point.y <= baseY ? "top" : "bottom";
    const run = runs[runs.length - 1];
    const previous = run?.points[run.points.length - 1];
    if (run === undefined || previous === undefined) {
      runs.push({ side, points: [point] });
    } else if (run.side === side) {
      run.points.push(point);
    } else {
      const ratio = (baseY - previous.y) / (point.y - previous.y);
      const crossing = {
        x: previous.x + ratio * (point.x - previous.x),
        y: baseY,
      };
      run.points.push(crossing);
      runs.push({ side, points: [crossing, point] });
    }
  }
  return runs;
}

/** The fill of a run: its points closed along the base. */
function baselineFill(
  points: readonly SeriesPoint[],
  baseY: number
): SeriesPoint[] {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    return [];
  }
  return [...points, { x: last.x, y: baseY }, { x: first.x, y: baseY }];
}

/**
 * Baseline: the base level is `baseLevelPercent` of the pane height from its bottom (50 %,
 * TradingView docs). Above it the series has the top line and fill, below it the bottom ones,
 * split at the interpolated crossing points.
 */
export function baselineGeometry(
  frame: SeriesFrame,
  style: ChartBaselineTypeStyle
): SeriesPrimitive[] {
  const baseY = baselineY(frame.height, style.baseLevelPercent);
  const runs = baselineRuns(sourcePoints(frame, style.priceSource), baseY);
  const fills = runs.map(
    ({ side, points }): SeriesPrimitive => ({
      kind: "polygon",
      points: baselineFill(points, baseY),
      fill: {
        kind: "solid",
        color: side === "top" ? style.topFill : style.bottomFill,
      },
    })
  );
  const lines = runs.map(({ side, points }) =>
    polyline(points, side === "top" ? style.topLine : style.bottomLine)
  );
  return [...fills, ...lines];
}

/**
 * Columns: a column from the pane bottom to each bar's value. With Color bars based on
 * previous close a column is up when its value is at or above the previous bar's value of the
 * same source, otherwise when the bar closes at or above its open.
 */
export function columnsGeometry(
  frame: SeriesFrame,
  style: ChartColumnsTypeStyle
): SeriesPrimitive[] {
  const width = Math.max(1, frame.gapBar);
  return frame.bars.map(({ x, bar, prev }): SeriesPrimitive => {
    const value = priceSourceValue(bar, style.priceSource);
    const up =
      style.colorByPreviousClose && prev !== null
        ? value >= priceSourceValue(prev, style.priceSource)
        : bar.close >= bar.open;
    const y = Math.min(frame.toY(value), frame.height);
    return {
      kind: "rect",
      x: x - width / 2,
      y,
      width,
      height: Math.max(1, frame.height - y),
      fill: up ? style.up : style.down,
      stroke: null,
    };
  });
}

/**
 * Gap in px between a High-low rectangle and its value label, and between two bars' labels
 * (unverified).
 */
export const HIGH_LOW_LABEL_GAP = 2;

/**
 * High-low: a rectangle from each bar's low to its high, with the high and low as labels. A
 * label is drawn only where it fits in its bar's room (the bar space less the label gap), so
 * the labels of neighbouring bars never cover each other; zoomed out, only the rectangles show.
 */
export function highLowGeometry(
  frame: SeriesFrame,
  style: ChartHighLowTypeStyle
): SeriesPrimitive[] {
  const width = Math.max(1, frame.gapBar);
  const fits = (text: string) =>
    frame.textWidth(text) + HIGH_LOW_LABEL_GAP <= frame.barSpace;
  return frame.bars.flatMap(({ x, bar }) => {
    const highY = frame.toY(bar.high);
    const lowY = frame.toY(bar.low);
    const top = Math.min(highY, lowY);
    const bottom = Math.max(highY, lowY);
    const shapes: SeriesPrimitive[] = [
      {
        kind: "rect",
        x: x - width / 2,
        y: top,
        width,
        height: Math.max(1, bottom - top),
        fill: style.body,
        stroke: style.borders.visible ? style.borders.color : null,
      },
    ];
    if (style.labels.visible) {
      const high = frame.formatPrice(bar.high);
      const low = frame.formatPrice(bar.low);
      if (fits(high)) {
        shapes.push({
          kind: "text",
          x,
          y: top - HIGH_LOW_LABEL_GAP,
          text: high,
          color: style.labels.color,
          baseline: "bottom",
        });
      }
      if (fits(low)) {
        shapes.push({
          kind: "text",
          x,
          y: bottom + HIGH_LOW_LABEL_GAP,
          text: low,
          color: style.labels.color,
          baseline: "top",
        });
      }
    }
    return shapes;
  });
}

/**
 * The shapes of a chart type the main series paints from the chart bars.
 * The other types return none: they are native, or a registered painter draws them.
 */
export function seriesGeometry(
  chartType: ChartType,
  styles: ChartTypeStyles,
  frame: SeriesFrame
): SeriesPrimitive[] {
  switch (chartType) {
    case "bars":
      return barsGeometry(frame, styles.bars);
    case "volume_candles":
      return volumeCandlesGeometry(frame, styles.volume_candles);
    case "line":
      return lineGeometry(frame, styles.line);
    case "line_with_markers":
      return lineWithMarkersGeometry(frame, styles.line_with_markers);
    case "step_line":
      return stepLineGeometry(frame, styles.step_line);
    case "area":
      return areaGeometry(frame, styles.area);
    case "hlc_area":
      return hlcAreaGeometry(frame, styles.hlc_area);
    case "baseline":
      return baselineGeometry(frame, styles.baseline);
    case "columns":
      return columnsGeometry(frame, styles.columns);
    case "high_low":
      return highLowGeometry(frame, styles.high_low);
    case "candles":
    case "hollow_candles":
    case "heikin_ashi":
    case "renko":
    case "line_break":
    case "kagi":
    case "point_and_figure":
    case "volume_footprint":
    case "tpo":
    case "session_volume_profile":
      return [];
  }
}

/** The prices of one bar the main series spans: its figures, which set the price range. */
export type SeriesRow = { high: number; low: number };

/** The price source a single-value type draws; `null` for the types that span high to low. */
function seriesSource(
  chartType: ChartType,
  styles: ChartTypeStyles
): ChartPriceSource | null {
  switch (chartType) {
    case "line":
      return styles.line.priceSource;
    case "line_with_markers":
      return styles.line_with_markers.priceSource;
    case "step_line":
      return styles.step_line.priceSource;
    case "area":
      return styles.area.priceSource;
    case "baseline":
      return styles.baseline.priceSource;
    case "columns":
      return styles.columns.priceSource;
    case "bars":
    case "candles":
    case "hollow_candles":
    case "volume_candles":
    case "hlc_area":
    case "high_low":
    case "volume_footprint":
    case "tpo":
    case "session_volume_profile":
    case "heikin_ashi":
    case "renko":
    case "line_break":
    case "kagi":
    case "point_and_figure":
      return null;
  }
}

/**
 * The main series' figure values of each bar: the price source value of the line, area,
 * baseline and columns types (the averages computed from the bar), the bar's high and low for
 * the others.
 */
export function seriesRows(
  chartType: ChartType,
  styles: ChartTypeStyles,
  bars: readonly PriceSourceBar[]
): SeriesRow[] {
  const source = seriesSource(chartType, styles);
  return bars.map((bar) => {
    if (source === null) {
      return { high: bar.high, low: bar.low };
    }
    const value = priceSourceValue(bar, source);
    return { high: value, low: value };
  });
}
