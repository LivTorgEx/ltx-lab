// Which lower timeframe each volume-based chart type and volume profile indicator reads, by
// TradingView's documented rules, the range it is loaded for, and the frame their painters
// draw on. Timeframes are in seconds, times in milliseconds. The chart reads no seconds bars:
// TradingView's 1-second steps start at 1 minute here.
import type { Bounding, Chart, KLineData, XAxis, YAxis } from "klinecharts";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;

/** Whether the symbol has bars of `timeframe`; an empty list means every timeframe. */
export function supportsTimeframe(
  supported: readonly number[],
  timeframe: number
): boolean {
  return supported.length === 0 || supported.includes(timeframe);
}

/**
 * Whether bars of `lower` split the bars of `chart` exactly: not longer, and a whole number
 * of them per chart bar (bars of a day or longer split by any timeframe dividing a day).
 */
export function splitsTimeframe(lower: number, chart: number): boolean {
  if (lower <= 0 || lower > chart) {
    return false;
  }
  return chart >= DAY
    ? DAY % lower === 0 || chart % lower === 0
    : chart % lower === 0;
}

/**
 * Volume footprint intrabars (TradingView help 43000726164): "Intraday charts use 1 second, then 1
 * minute, then 60 minutes. Daily charts use 1 minute, then 60 minutes. Weekly and monthly
 * charts use 60 minutes." Without seconds bars intraday charts start at 1 minute. The next
 * one is used for the older bars when the history (or the request budget) of the previous one
 * ends.
 */
function footprintSequence(chartTimeframe: number): readonly number[] {
  return chartTimeframe < WEEK ? [MINUTE, HOUR] : [HOUR];
}

/**
 * The footprint's intrabar timeframes for a chart of `chartTimeframe`, newest data first:
 * TradingView's sequence without the timeframes the symbol lacks or that do not split the
 * chart bars. With none left, the chart's own bars (one intrabar per bar).
 */
export function footprintTimeframes(
  chartTimeframe: number,
  supported: readonly number[]
): number[] {
  const timeframes = footprintSequence(chartTimeframe).filter(
    (timeframe) =>
      supportsTimeframe(supported, timeframe) &&
      splitsTimeframe(timeframe, chartTimeframe)
  );
  return timeframes.length > 0 ? timeframes : [chartTimeframe];
}

/**
 * Session and Periodic volume profile (TradingView help 43000703072, 43000703071): the lower
 * timeframe by chart resolution (the rows of seconds charts left out). `upTo` is the longest
 * chart timeframe of the table row.
 */
export const SESSION_PROFILE_TIMEFRAMES: readonly {
  upTo: number;
  lower: number;
}[] = [
  { upTo: 4 * MINUTE, lower: MINUTE },
  { upTo: 15 * MINUTE, lower: MINUTE },
  { upTo: 30 * MINUTE, lower: 5 * MINUTE },
  { upTo: 60 * MINUTE, lower: 10 * MINUTE },
  { upTo: 120 * MINUTE, lower: 15 * MINUTE },
  { upTo: 240 * MINUTE, lower: 30 * MINUTE },
  { upTo: Number.POSITIVE_INFINITY, lower: 60 * MINUTE },
];

/**
 * Smallest timeframe at least `wanted` and at most the chart's that the symbol has and that
 * splits a day (a session is the UTC day, so its bars line up with the session edges); the
 * chart's own timeframe when there is none ("if nothing finer exists, it uses the chart's
 * own bars", charting library Session volume profile).
 */
function nearestLargerTimeframe(
  wanted: number,
  chartTimeframe: number,
  supported: readonly number[]
): number {
  const candidates =
    supported.length === 0 ? [wanted] : supported.filter((tf) => tf >= wanted);
  const fitting = candidates
    .filter((timeframe) => timeframe <= chartTimeframe && DAY % timeframe === 0)
    .sort((left, right) => left - right);
  return fitting[0] ?? chartTimeframe;
}

/**
 * The lower timeframe of the session profiles (Session volume profile type and indicator,
 * Periodic volume profile, Session volume profile HD): the table row of the chart
 * timeframe, stepped to the nearest larger timeframe the symbol supports.
 */
export function sessionProfileTimeframe(
  chartTimeframe: number,
  supported: readonly number[]
): number {
  const row = SESSION_PROFILE_TIMEFRAMES.find(
    ({ upTo }) => chartTimeframe <= upTo
  );
  return nearestLargerTimeframe(row?.lower ?? HOUR, chartTimeframe, supported);
}

/**
 * Visible range, Auto anchored and Fixed range volume profile (TradingView help 43000703076,
 * 43000703077, 43000480324): "1, 5, 15, 30, 60, 240, 1D until the number of bars in the
 * time interval for which VP is calculated will be fewer than 5000".
 */
export const RANGE_PROFILE_TIMEFRAMES: readonly number[] = [
  MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  4 * HOUR,
  DAY,
];

/** Bars of the range a range profile timeframe has to stay under. */
export const RANGE_PROFILE_MAX_BARS = 5_000;

export type RangeProfileTimeframeInput = {
  /** Range start and end, ms. */
  from: number;
  to: number;
  chartTimeframe: number;
  supported: readonly number[];
};

/**
 * The lower timeframe of a range profile: the first timeframe of the sequence with fewer than
 * 5 000 bars in the range, else the longest the symbol has. Timeframes the symbol lacks are
 * skipped; without any, the chart's own bars. (TradingView's 1 s bars for seconds charts and
 * short fixed ranges are left out: the chart reads no seconds bars.)
 */
export function rangeProfileTimeframe({
  from,
  to,
  chartTimeframe,
  supported,
}: RangeProfileTimeframeInput): number {
  const span = Math.max(0, to - from);
  const available = RANGE_PROFILE_TIMEFRAMES.filter((timeframe) =>
    supportsTimeframe(supported, timeframe)
  );
  const fewer = available.find(
    (timeframe) => span / (timeframe * 1_000) < RANGE_PROFILE_MAX_BARS
  );
  return fewer ?? available[available.length - 1] ?? chartTimeframe;
}

/**
 * The bars a Time price opportunity profile reads: its block size, or the longest timeframe
 * the symbol has that splits the block; `null` when none does.
 */
export function tpoBlockTimeframe(
  blockSize: number,
  supported: readonly number[]
): number | null {
  if (supportsTimeframe(supported, blockSize)) {
    return blockSize;
  }
  const dividing = supported
    .filter((timeframe) => timeframe < blockSize && blockSize % timeframe === 0)
    .sort((left, right) => right - left);
  return dividing[0] ?? null;
}

/**
 * The intrabar timeframe of Volume delta and Cumulative volume delta: `wanted` (seconds,
 * from `volumeDeltaTimeframe`; below a minute it is 1 minute, the chart reads no seconds
 * bars) or the nearest larger one the symbol has that still splits the chart bars; `null`
 * when none does (the indicator then draws no candles).
 */
export function volumeDeltaIntrabarTimeframe(
  requested: number,
  chartTimeframe: number,
  supported: readonly number[]
): number | null {
  const wanted = Math.max(MINUTE, requested);
  if (wanted > chartTimeframe) {
    return null;
  }
  const candidates =
    supported.length === 0
      ? [wanted]
      : supported.filter(
          (timeframe) =>
            timeframe >= wanted &&
            (timeframe < chartTimeframe || timeframe === wanted)
        );
  const fitting = candidates
    .filter((timeframe) => splitsTimeframe(timeframe, chartTimeframe))
    .sort((left, right) => left - right);
  return fitting[0] ?? null;
}

/** One chart bar a volume-based painter draws: its x centre, its time and prices. */
export type IntrabarFrameBar = {
  x: number;
  /** Index in the chart's data list. */
  index: number;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

/** What a volume-based painter draws on: the visible bars and the pixel mappings. */
export type IntrabarFrame = {
  /** Visible bars, oldest first, with one bar beyond each edge when there is one. */
  bars: readonly IntrabarFrameBar[];
  /** Bar width (klinecharts `gapBar`) and half of it. */
  gapBar: number;
  halfGapBar: number;
  /** Pane width and height in px. */
  width: number;
  height: number;
  toY: (price: number) => number;
  /** x of a time (bar positions between bars are interpolated by the axis). */
  timeToX: (timestamp: number) => number;
  formatPrice: (price: number) => string;
};

/** A volume as TradingView prints it in profiles and footprints: 950, 1.25 K, 3.4 M, 2.1 B. */
export function formatProfileVolume(volume: number): string {
  const value = Math.abs(volume);
  const sign = volume < 0 ? "−" : "";
  const scaled = (divisor: number, suffix: string) =>
    `${sign}${trimZeros((value / divisor).toFixed(2))} ${suffix}`;
  if (value >= 1e9) {
    return scaled(1e9, "B");
  }
  if (value >= 1e6) {
    return scaled(1e6, "M");
  }
  if (value >= 1e3) {
    return scaled(1e3, "K");
  }
  return `${sign}${trimZeros(value.toFixed(value >= 100 ? 0 : value >= 1 ? 2 : 4))}`;
}

function trimZeros(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/** What a lower-timeframe request is planned from: the chart's bars and view. */
export type IntrabarView = {
  /** Chart timeframe, seconds. */
  timeframe: number;
  /** The chart's real bars, oldest first (forecast candles left out). */
  bars: readonly KLineData[];
  /** First visible bar index and the index after the last visible bar. */
  from: number;
  to: number;
  /** End of the data (ms, exclusive): the last bar's end, or the replay or backtest end. */
  end: number;
};

/** The lower-timeframe bars a chart type or indicator needs: what to try, over which range. */
export type IntrabarRequest = {
  /** Timeframes to try, the preferred one first (older bars fall back to the next). */
  timeframes: readonly number[];
  /** Range, ms; `to` exclusive. */
  from: number;
  to: number;
};

/**
 * The visible bars plus one screen on each side, inside the loaded bars (the footprint's
 * fetch range); `null` without bars.
 */
export function intrabarWindow(
  view: IntrabarView
): { from: number; to: number } | null {
  const count = Math.max(1, view.to - view.from);
  const first = view.bars[Math.max(0, view.from - count)];
  const last =
    view.bars[Math.min(view.bars.length, view.to + count) - 1] ??
    view.bars[view.bars.length - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  return {
    from: first.timestamp,
    to: Math.min(view.end, last.timestamp + view.timeframe * 1_000),
  };
}

/** The frame of a chart pane's draw call (main series painter or indicator `draw`). */
export function chartIntrabarFrame(
  chart: Chart,
  bounding: Bounding,
  xAxis: XAxis,
  yAxis: YAxis
): IntrabarFrame {
  const dataList = chart.getDataList();
  const { from, to } = chart.getVisibleRange();
  const { gapBar, halfGapBar } = chart.getBarSpace();
  const precision = chart.getSymbol()?.pricePrecision ?? 2;
  const bars: IntrabarFrameBar[] = [];
  for (
    let index = Math.max(0, from - 1);
    index < Math.min(dataList.length, to + 1);
    index += 1
  ) {
    const bar = dataList[index];
    if (bar !== undefined) {
      bars.push({
        x: xAxis.convertToPixel(index),
        index,
        timestamp: bar.timestamp,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume ?? 0,
      });
    }
  }
  return {
    bars,
    gapBar,
    halfGapBar,
    width: bounding.width,
    height: bounding.height,
    toY: (price) => yAxis.convertToPixel(price),
    timeToX: (timestamp) => xAxis.convertTimestampToPixel(timestamp),
    formatPrice: (price) => price.toFixed(precision),
  };
}
