import { barIndexOf, timestampAtBarIndex } from "./constraints";
import type { ChartDrawingPoint } from "./types";

/** The loaded bars of the chart as the Coordinates tab counts them. */
export type BarTimeline = {
  /** Open times of the loaded bars (ms), ascending. */
  times: readonly number[];
  /** One bar (ms): the steps before the first and after the last bar. */
  barMs: number;
};

/** One row of the Coordinates tab: a point's price and bar number. */
export type DrawingCoordinate = {
  price: number;
  /** Index of the point's bar among the loaded bars (0 is the first; past the last too). */
  bar: number;
};

/**
 * The timeline of the loaded bars: one bar is the chart's timeframe, or the spacing of the
 * last two bars without one. `null` when neither gives a step.
 */
export function barTimeline(
  bars: readonly { timestamp: number }[],
  timeframeMs: number | null
): BarTimeline | null {
  const times = bars.map(({ timestamp }) => timestamp);
  if (timeframeMs !== null && timeframeMs > 0) {
    return { times, barMs: timeframeMs };
  }
  const last = times[times.length - 1];
  const previous = times[times.length - 2];
  return last === undefined || previous === undefined || last <= previous
    ? null
    : { times, barMs: last - previous };
}

/** The Coordinates rows of `points`: the price, and the bar number of the timestamp. */
export function drawingCoordinates(
  points: readonly ChartDrawingPoint[],
  timeline: BarTimeline
): DrawingCoordinate[] {
  return points.map(({ timestamp, value }) => ({
    price: value,
    bar: Math.round(barIndexOf(timestamp, timeline.times, timeline.barMs)),
  }));
}

/**
 * The points after the Coordinates tab: each takes its row's price; a point whose bar number
 * changed goes to the open time of that bar (extrapolated by one bar per step before the
 * first and past the last loaded bar), the others keep their exact timestamp.
 */
export function pointsAtCoordinates(
  points: readonly ChartDrawingPoint[],
  coordinates: readonly DrawingCoordinate[],
  timeline: BarTimeline
): ChartDrawingPoint[] {
  const before = drawingCoordinates(points, timeline);
  return points.map((point, index) => {
    const row = coordinates[index];
    const shown = before[index];
    if (row === undefined || shown === undefined) {
      return point;
    }
    const timestamp =
      row.bar === shown.bar
        ? point.timestamp
        : timestampAtBarIndex(row.bar, timeline.times, timeline.barMs);
    return { timestamp, value: row.price };
  });
}
