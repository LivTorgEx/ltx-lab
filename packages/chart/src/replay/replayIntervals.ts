// Bar replay intervals: the update intervals the replay panel offers besides
// "Same as chart", the end of a bar, and where the replay cursor stands for a start point.

import { bucketShift, bucketStart } from "../data/aggregateBars";
import {
  SOURCE_BARS_LIMIT,
  intervalMonths,
  sourceBarsPerBucket,
} from "../data/customIntervals";
import { normalizeTimeframes } from "../utils/timeframe";

const MINUTE = 60;
const DAY = 86_400;
const WEEK = 604_800;

/**
 * The smallest update interval of a chart interval (TradingView Bar replay help): 1 minute on
 * intraday and daily charts, 1 day on weekly and monthly charts (the chart has no seconds
 * intervals).
 */
export function minimumUpdateInterval(chartTimeframe: number): number {
  return chartTimeframe < WEEK ? MINUTE : DAY;
}

/**
 * Whether bars of `update` seconds fill bars of `chart` seconds exactly: a smaller interval
 * that divides it; for months, a dividing number of months or an interval that divides a day
 * (no update bar straddles a calendar month).
 */
export function updateIntervalDivides(chart: number, update: number): boolean {
  if (!(update > 0) || update >= chart) {
    return false;
  }
  const months = intervalMonths(chart);
  if (months === null) {
    return chart % update === 0;
  }
  const updateMonths = intervalMonths(update);
  return updateMonths === null
    ? DAY % update === 0
    : months % updateMonths === 0;
}

/**
 * Whether a replay on `chart` can step by `update` bars: it divides the chart interval, is not
 * below the minimum and one chart bar holds no more update bars than one request returns.
 */
export function updateIntervalFits(chart: number, update: number): boolean {
  return (
    update >= minimumUpdateInterval(chart) &&
    updateIntervalDivides(chart, update) &&
    sourceBarsPerBucket(chart, update) <= SOURCE_BARS_LIMIT
  );
}

/**
 * The update intervals (s, ascending) the replay panel offers besides "Same as chart": the
 * symbol's supported intervals that fit the chart interval. A bounded source (backtest
 * replay) serves its own bars only: "Same as chart" only.
 */
export function replayUpdateIntervals(
  chartTimeframe: number,
  supportedTimeframes: readonly number[],
  bounded: boolean
): number[] {
  if (bounded) {
    return [];
  }
  return normalizeTimeframes(supportedTimeframes).filter((update) =>
    updateIntervalFits(chartTimeframe, update)
  );
}

/**
 * The update interval a replay keeps on `chartTimeframe`: `update` while it still fits,
 * otherwise "Same as chart" (`null`).
 */
export function keptUpdateInterval(
  chartTimeframe: number,
  update: number | null
): number | null {
  return update !== null && updateIntervalFits(chartTimeframe, update)
    ? update
    : null;
}

/** End (ms, exclusive) of the bar of `timeframe` seconds that opens at `open`; months are calendar months. */
export function replayBarEnd(open: number, timeframe: number): number {
  return bucketShift(open, timeframe, 1);
}

/**
 * Where a replay starts:
 * - `bar`: a bar of the chart (Select bar, Random bar), shown complete.
 * - `time`: a date (Select date, Select the first available day, Continue): what opened by
 *   then.
 * - `edge`: what closed by `edge` (ms), the cursor of another chart of the layout (Replay on
 *   all charts); `marker` is that chart's start point.
 */
export type ReplayStartPoint =
  | { kind: "bar"; open: number }
  | { kind: "time"; time: number }
  | { kind: "edge"; edge: number; marker: number };

/**
 * The replay cursor of a start point: the open (ms) of the newest step bar it reveals. A step
 * bar is a chart bar ("Same as chart", `update` `null`) or an update bar.
 */
export function replayStartCursor(
  point: ReplayStartPoint,
  chartTimeframe: number,
  update: number | null
): number {
  switch (point.kind) {
    case "bar":
      return update === null
        ? point.open
        : bucketShift(replayBarEnd(point.open, chartTimeframe), update, -1);
    case "time":
      return update === null ? point.time : bucketStart(point.time, update);
    case "edge":
      return bucketShift(point.edge, update ?? chartTimeframe, -1);
  }
}

/** The time (ms) the start point's line marks on the chart. */
export function replayStartMarker(point: ReplayStartPoint): number {
  switch (point.kind) {
    case "bar":
      return point.open;
    case "time":
      return point.time;
    case "edge":
      return point.marker;
  }
}
