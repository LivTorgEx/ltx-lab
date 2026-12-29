// Shared helpers of the chart registrations of TradingView's built-in
// Technicals: input decoding, series shifting and theme bar colours.
import type {
  Chart,
  IndicatorDrawParams,
  IndicatorFigureStyle,
  IndicatorStyle,
  KLineData,
} from "klinecharts";
import {
  CALENDAR_PERIODS,
  movingAverageTypeAt,
  priceSourceAt,
  priceSourceValue,
  type CalendarPeriod,
  type MovingAverageType,
  type PriceSource,
  type UpDownVolumeBar,
} from "@ltx-lab/ta";

import { colorWithAlpha } from "../display/chartType";

/**
 * Input `index` of an indicator's `calcParams`; a missing or non-finite
 * value (a template saved before the input existed) gives `fallback`.
 */
export function calcParam(
  params: readonly number[],
  index: number,
  fallback: number
): number {
  const value = params[index];
  return value === undefined || !Number.isFinite(value) ? fallback : value;
}

/** A yes/no input stored as 1 / 0 in `calcParams`. */
export function calcFlag(
  params: readonly number[],
  index: number,
  fallback: boolean
): boolean {
  return calcParam(params, index, fallback ? 1 : 0) !== 0;
}

/** A "Source" input stored as the index of `PRICE_SOURCES`. */
export function calcSource(
  params: readonly number[],
  index: number,
  fallback: PriceSource
): PriceSource {
  return priceSourceAt(calcParam(params, index, -1), fallback);
}

/** A "MA type" input stored as the index of `MOVING_AVERAGE_TYPES`. */
export function calcMovingAverageType(
  params: readonly number[],
  index: number,
  fallback: MovingAverageType
): MovingAverageType {
  return movingAverageTypeAt(calcParam(params, index, -1), fallback);
}

/**
 * A timeframe input of a calendar anchor (1D, 1W, 1M, 3M, 12M) stored as the
 * index of `CALENDAR_PERIODS`.
 */
export function calcCalendarPeriod(
  params: readonly number[],
  index: number,
  fallback: CalendarPeriod
): CalendarPeriod {
  return CALENDAR_PERIODS[Math.floor(calcParam(params, index, -1))] ?? fallback;
}

/** The bar's volume; a bar without volume counts as 0. */
export function barVolume(bar: KLineData): number {
  return bar.volume ?? 0;
}

/**
 * The bar with its taker split (`buy` / `sell` of the chart bar; a loaded
 * sell quantity may be signed) as the up/down volume input.
 */
export function upDownBar(bar: KLineData): UpDownVolumeBar {
  return {
    open: bar.open,
    close: bar.close,
    volume: barVolume(bar),
    qty_buy: bar.buy,
    qty_sell: bar.sell === undefined ? undefined : Math.abs(bar.sell),
  };
}

/** The value of a "Source" input on `bar`. */
export function barSource(bar: KLineData, source: PriceSource): number {
  return priceSourceValue(bar, source);
}

/**
 * A series moved `offset` bars to the right (a negative offset moves it to
 * the left), as an indicator "Offset" input does. Values moved past either
 * end of the data are dropped.
 */
export function shiftSeries<T>(
  values: readonly T[],
  offset: number,
  empty: T
): T[] {
  const shift = Math.trunc(offset);
  if (shift === 0) {
    return [...values];
  }
  return values.map((_, index) => {
    const from = index - shift;
    return from >= 0 && from < values.length ? (values[from] ?? empty) : empty;
  });
}

/** Time between two neighbouring bars (the chart interval), in ms. */
export function barInterval(dataList: readonly KLineData[]): number {
  let interval = Number.POSITIVE_INFINITY;
  for (let index = 1; index < dataList.length; index += 1) {
    const current = dataList[index];
    const previous = dataList[index - 1];
    if (current !== undefined && previous !== undefined) {
      const gap = current.timestamp - previous.timestamp;
      if (gap > 0 && gap < interval) {
        interval = gap;
      }
    }
  }
  return Number.isFinite(interval) ? interval : 0;
}

const DAY_MS = 86_400_000;
// `timeframe.in_seconds` of one month, in ms.
const MONTH_MS = 2_628_003_000;
// Average length of a calendar month, in ms.
const AVERAGE_MONTH_MS = 30.436875 * DAY_MS;

/**
 * The chart timeframe as TradingView's `timeframe.in_seconds` counts it, in
 * ms: the bar interval, with bars 28 days or more apart counted in whole
 * months of 2 628 003 s (so 1M, 3M and 12M charts get their nominal length).
 */
export function chartTimeframe(dataList: readonly KLineData[]): number {
  const interval = barInterval(dataList);
  if (interval < 28 * DAY_MS) {
    return interval;
  }
  return Math.max(1, Math.round(interval / AVERAGE_MONTH_MS)) * MONTH_MS;
}

/**
 * TradingView's name of a timeframe of `length` ms: "30S", "15" (minutes),
 * "1D", "1W", "1M", "12M".
 */
export function timeframeName(length: number): string {
  if (length >= 28 * DAY_MS) {
    return `${Math.max(1, Math.round(length / MONTH_MS))}M`;
  }
  const seconds = Math.round(length / 1000);
  if (seconds % 60 !== 0) {
    return `${seconds}S`;
  }
  const minutes = seconds / 60;
  if (minutes % 1440 !== 0) {
    return String(minutes);
  }
  const days = minutes / 1440;
  return days % 7 === 0 ? `${days / 7}W` : `${days}D`;
}

/** The last bar has closed: its interval ended before now. */
export function lastBarClosed(dataList: readonly KLineData[]): boolean {
  const last = dataList[dataList.length - 1];
  return (
    last !== undefined &&
    last.timestamp + chartTimeframe(dataList) <= Date.now()
  );
}

export type BarTone = "up" | "down" | "noChange";

/** The theme's up / down / no-change colour of an indicator histogram bar. */
export function barToneStyle(
  defaultStyles: IndicatorStyle | undefined,
  tone: BarTone
): IndicatorFigureStyle {
  const bar = defaultStyles?.bars[0];
  if (bar === undefined) {
    return {};
  }
  const color = toneColor(bar, tone);
  return { color, borderColor: color };
}

/**
 * Legend colour of a value drawn by a `draw` callback in theme line colour
 * `index` (the figure itself has the type "none" and draws nothing).
 */
export function lineColorStyle(
  defaultStyles: IndicatorStyle | undefined,
  index: number
): IndicatorFigureStyle {
  const lines = defaultStyles?.lines ?? [];
  const color = lines[index % Math.max(1, lines.length)]?.color;
  return color === undefined ? {} : { color };
}

function toneColor(
  colors: { upColor: string; downColor: string; noChangeColor: string },
  tone: BarTone
): string {
  switch (tone) {
    case "up":
      return colors.upColor;
    case "down":
      return colors.downColor;
    case "noChange":
      return colors.noChangeColor;
  }
}

/** The theme colour of indicator line `index` (the colour its plot uses). */
export function themeLineColor(chart: Chart, index: number): string {
  const lines = chart.getStyles().indicator.lines;
  return lines[index % Math.max(1, lines.length)]?.color ?? "";
}

/** The theme's up / down / no-change colour for a drawn mark. */
export function themeToneColor(chart: Chart, tone: BarTone): string {
  const bar = chart.getStyles().indicator.bars[0];
  return bar === undefined ? "" : toneColor(bar, tone);
}

/**
 * Draws a "+" mark (Pine `plot.style_cross`) at `valueOf(row)` on every
 * visible bar where it is defined, in `colorOf(row)`.
 */
export function drawCrossMarks<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  valueOf: (row: D) => number | undefined,
  colorOf: (row: D) => string
): void {
  const { ctx, chart, indicator, xAxis, yAxis } = params;
  const { from, to } = chart.getVisibleRange();
  const half = Math.max(3, Math.min(6, chart.getBarSpace().bar / 2));
  ctx.save();
  ctx.lineWidth = 2;
  for (let index = from; index < to; index += 1) {
    const row = indicator.result[index];
    const value = row === undefined ? undefined : valueOf(row);
    if (row !== undefined && value !== undefined) {
      const x = xAxis.convertToPixel(index);
      const y = yAxis.convertToPixel(value);
      ctx.strokeStyle = colorOf(row);
      ctx.beginPath();
      ctx.moveTo(x - half, y);
      ctx.lineTo(x + half, y);
      ctx.moveTo(x, y - half);
      ctx.lineTo(x, y + half);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draws a line through `valueAt(index)` for the bar indexes `from` to `to`
 * (which may run past the last bar, for plots with a positive offset), with
 * a gap wherever the value is undefined.
 */
export function drawIndexedLine<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  valueAt: (index: number) => number | undefined,
  from: number,
  to: number,
  color: string
): void {
  const { ctx, xAxis, yAxis } = params;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  let drawing = false;
  ctx.beginPath();
  for (let index = from; index < to; index += 1) {
    const value = valueAt(index);
    if (value === undefined) {
      drawing = false;
    } else {
      const x = xAxis.convertToPixel(index);
      const y = yAxis.convertToPixel(value);
      if (drawing) {
        ctx.lineTo(x, y);
      } else {
        ctx.moveTo(x, y);
        drawing = true;
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Fills the area between two series (Pine `fill`) for the bar indexes
 * `from` to `to` in `colorAt(index)` at a tenth of its opacity; a bar where
 * either value is undefined ends the filled run.
 */
export function fillBetween<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  upperAt: (index: number) => number | undefined,
  lowerAt: (index: number) => number | undefined,
  from: number,
  to: number,
  colorAt: (index: number) => string
): void {
  const { ctx, xAxis, yAxis } = params;
  ctx.save();
  ctx.globalAlpha = 0.1;
  for (let index = from; index < to - 1; index += 1) {
    const upper = upperAt(index);
    const lower = lowerAt(index);
    const nextUpper = upperAt(index + 1);
    const nextLower = lowerAt(index + 1);
    if (
      upper !== undefined &&
      lower !== undefined &&
      nextUpper !== undefined &&
      nextLower !== undefined
    ) {
      const x = xAxis.convertToPixel(index);
      const nextX = xAxis.convertToPixel(index + 1);
      ctx.fillStyle = colorAt(index);
      ctx.beginPath();
      ctx.moveTo(x, yAxis.convertToPixel(upper));
      ctx.lineTo(nextX, yAxis.convertToPixel(nextUpper));
      ctx.lineTo(nextX, yAxis.convertToPixel(nextLower));
      ctx.lineTo(x, yAxis.convertToPixel(lower));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** The visible bar range of a draw call, widened by `extra` bars on both sides. */
export function visibleIndexes(
  chart: Chart,
  extra: number
): { from: number; to: number } {
  const { from, to } = chart.getVisibleRange();
  return { from: Math.max(0, from - extra), to: to + extra };
}

/**
 * Draws TradingView `hline` levels: dashed horizontal lines across the
 * indicator pane in the theme's neutral colour.
 */
export function drawLevels<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  levels: readonly number[]
): void {
  const { ctx, chart, bounding, yAxis } = params;
  ctx.save();
  ctx.strokeStyle = themeToneColor(chart, "noChange");
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  for (const level of levels) {
    const y = Math.round(yAxis.convertToPixel(level)) + 0.5;
    if (y >= 0 && y <= bounding.height) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(bounding.width, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * TradingView's four-shade histogram columns (MACD, Price oscillator): a
 * value at or above 0 is up, below 0 down; the strong shade (filled) when
 * the column moved away from zero against the previous bar, the light shade
 * (hollow) when it moved back.
 */
export function histogramStyle(
  defaultStyles: IndicatorStyle | undefined,
  previous: number | undefined,
  current: number | undefined
): IndicatorFigureStyle {
  if (current === undefined) {
    return {};
  }
  const rising = previous !== undefined && current > previous;
  const up = current >= 0;
  const strong = up ? rising : !rising;
  return {
    ...barToneStyle(defaultStyles, up ? "up" : "down"),
    style: strong ? "fill" : "stroke",
  };
}

/**
 * Draws a price label (Pine `label.new` with `label.style_label_down` /
 * `label.style_label_up`) above or below the point of bar `index`, in the
 * theme's label colours unless `colors` are given.
 */
export function drawPriceLabel<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  index: number,
  value: number,
  text: string,
  placement: "above" | "below",
  colors?: { background: string; text: string }
): void {
  const { ctx, chart, xAxis, yAxis } = params;
  // The theme's text-box style (the crosshair price label).
  const styles = chart.getStyles().crosshair.horizontal.text;
  const x = xAxis.convertToPixel(index);
  const y = yAxis.convertToPixel(value);
  ctx.save();
  ctx.font = `${styles.weight} ${styles.size}px ${styles.family}`;
  const width =
    ctx.measureText(text).width + styles.paddingLeft + styles.paddingRight;
  const height = styles.size + styles.paddingTop + styles.paddingBottom;
  const top = placement === "above" ? y - height - 6 : y + 6;
  ctx.fillStyle = colors?.background ?? styles.backgroundColor;
  ctx.fillRect(x - width / 2, top, width, height);
  ctx.fillStyle = colors?.text ?? styles.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, top + height / 2);
  ctx.restore();
}

/** Draws a filled triangle mark (Pine `shape.triangleup` / `triangledown`). */
export function drawTriangle<D, E>(
  params: IndicatorDrawParams<D, number, E>,
  index: number,
  value: number,
  pointing: "up" | "down",
  color: string
): void {
  const { ctx, chart, xAxis, yAxis } = params;
  const size = Math.max(3, Math.min(6, chart.getBarSpace().bar / 2));
  const x = xAxis.convertToPixel(index);
  const y = yAxis.convertToPixel(value);
  const tip = pointing === "up" ? y - size - 4 : y + size + 4;
  const base = pointing === "up" ? tip + size * 1.5 : tip - size * 1.5;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, tip);
  ctx.lineTo(x - size, base);
  ctx.lineTo(x + size, base);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Pine `extend`: the ends of a line that run on to the pane edge. */
export type LineExtend = "none" | "left" | "right" | "both";

/** Pine line styles. */
export type LineStyle = "solid" | "dashed" | "dotted";

/** A line through two pixel points, extended as Pine `extend` does. */
export type PixelLine = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extend: LineExtend;
};

/** The drawn ends of `line` in a pane `width` px wide, left end first. */
function pixelLineEnds(
  line: PixelLine,
  width: number
): [{ x: number; y: number }, { x: number; y: number }] {
  if (line.x1 === line.x2) {
    return [
      { x: line.x1, y: line.y1 },
      { x: line.x2, y: line.y2 },
    ];
  }
  const yAt = (x: number) =>
    line.y1 + ((line.y2 - line.y1) * (x - line.x1)) / (line.x2 - line.x1);
  const left = Math.min(line.x1, line.x2);
  const right = Math.max(line.x1, line.x2);
  const from =
    line.extend === "left" || line.extend === "both" ? Math.min(0, left) : left;
  const to =
    line.extend === "right" || line.extend === "both"
      ? Math.max(width, right)
      : right;
  return [
    { x: from, y: yAt(from) },
    { x: to, y: yAt(to) },
  ];
}

const LINE_DASHES: Record<LineStyle, number[]> = {
  solid: [],
  dashed: [4, 4],
  dotted: [1, 3],
};

/** Strokes `line` (Pine `line.new`) in a pane `width` px wide. */
export function strokePixelLine(
  ctx: CanvasRenderingContext2D,
  width: number,
  line: PixelLine,
  color: string,
  options: { lineWidth?: number; style?: LineStyle } = {}
): void {
  const [from, to] = pixelLineEnds(line, width);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = options.lineWidth ?? 1;
  ctx.setLineDash(LINE_DASHES[options.style ?? "solid"]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Fills the area between two lines (Pine `linefill.new`) in `color` at
 * `alpha` opacity, each line drawn with its own extension.
 */
export function fillPixelLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  first: PixelLine,
  second: PixelLine,
  color: string,
  alpha: number
): void {
  const [a1, a2] = pixelLineEnds(first, width);
  const [b1, b2] = pixelLineEnds(second, width);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a1.x, a1.y);
  ctx.lineTo(a2.x, a2.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Fills a box between two pixel corners (Pine `box.new`) and strokes its border. */
export function drawPixelBox(
  ctx: CanvasRenderingContext2D,
  box: { left: number; top: number; right: number; bottom: number },
  fill: { color: string; alpha: number } | undefined,
  border: { color: string; style?: LineStyle } | undefined
): void {
  const x = Math.min(box.left, box.right);
  const y = Math.min(box.top, box.bottom);
  const width = Math.abs(box.right - box.left);
  const height = Math.abs(box.bottom - box.top);
  ctx.save();
  if (fill !== undefined) {
    ctx.globalAlpha = fill.alpha;
    ctx.fillStyle = fill.color;
    ctx.fillRect(x, y, width, height);
    ctx.globalAlpha = 1;
  }
  if (border !== undefined) {
    ctx.strokeStyle = border.color;
    ctx.lineWidth = 1;
    ctx.setLineDash(LINE_DASHES[border.style ?? "solid"]);
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, width, height);
  }
  ctx.restore();
}

/**
 * Draws `text` (lines split at "\n") at pixel (x, y) in `color` with the
 * theme's label font and no background, as a Pine label with a transparent
 * colour: `baseline` "top" writes the lines downwards from y, "bottom"
 * upwards, "middle" centres them on y.
 */
export function drawPlainText(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  x: number,
  y: number,
  text: string,
  color: string,
  align: CanvasTextAlign,
  baseline: "top" | "middle" | "bottom"
): void {
  const styles = chart.getStyles().crosshair.horizontal.text;
  const lines = text.split("\n");
  const lineHeight = styles.size + 2;
  const height = lines.length * lineHeight;
  const top =
    baseline === "top"
      ? y
      : baseline === "bottom"
        ? y - height
        : y - height / 2;
  ctx.save();
  ctx.font = `${styles.weight} ${styles.size}px ${styles.family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  lines.forEach((line, row) => {
    ctx.fillText(line, x, top + row * lineHeight + lineHeight / 2);
  });
  ctx.restore();
}

/** `color` mixed towards `other` by `amount` (0 = `color`, 1 = `other`), at `alpha`. */
export function mixColors(
  color: string,
  other: string,
  amount: number,
  alpha: number
): string {
  const channels = (value: string) =>
    (/\(([^)]*)\)/.exec(colorWithAlpha(value, 1))?.[1] ?? "0, 0, 0")
      .split(",")
      .map((channel) => Number(channel.trim()));
  const from = channels(color);
  const to = channels(other);
  const t = Math.min(1, Math.max(0, amount));
  const mixed = [0, 1, 2].map((index) => {
    const start = from[index] ?? 0;
    const end = to[index] ?? 0;
    return Math.round(start + (end - start) * t);
  });
  return `rgba(${mixed.join(", ")}, ${alpha})`;
}
