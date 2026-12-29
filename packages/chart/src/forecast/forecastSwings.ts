import { forecastSwingSizeChoice, forecastWavePivots } from "@ltx-lab/backtest";
import type { KLineData } from "klinecharts";

import { ONE_MINUTE_MS, type ForecastPathPoint } from "./forecastAnchors";
import { forecastDisplayTimestamp } from "./forecastDisplayBars";
import type {
  ForecastAnchor,
  ForecastOrigin,
  ForecastSwingSize,
} from "./types";

/**
 * The swing line of one segment of the forecast path: from a knot (T0 or a point) to the next
 * point, through the ends of the waves between them.
 */
export type ForecastSwingSegment = {
  readonly from: ForecastAnchor;
  readonly to: ForecastAnchor;
  /**
   * The wave ends between the two knots, in time order: the open time of a 1m bar and the
   * price the bar closes at without noise.
   */
  readonly pivots: readonly ForecastAnchor[];
};

/**
 * The swing line of the forecast: per segment of the path (from (T0, P0) through the points),
 * the ends of its 5-wave groups, from the generator's own wave rule (`forecastWavePivots`), so
 * the line and the path's synthetic bars agree: the bars follow it, and with Volatility 0×
 * each wave end is a bar's close. `[]` with Swings 0; a segment too short for a wave end
 * between its knots has no swing line. An earlier swing size (1×, 2×, 3×) draws the size it
 * maps to (`forecastSwingSizeChoice`), as the bars do.
 */
export function forecastSwingSegments(
  origin: ForecastOrigin,
  anchors: readonly ForecastAnchor[],
  swings: number,
  swingSize: ForecastSwingSize
): ForecastSwingSegment[] {
  if (!Number.isInteger(swings) || swings <= 0) {
    return [];
  }
  const size = forecastSwingSizeChoice(swingSize);
  const segments: ForecastSwingSegment[] = [];
  let from: ForecastAnchor = { time: origin.time, price: origin.price };
  for (const to of anchors) {
    const count = (to.time - from.time) / ONE_MINUTE_MS;
    if (Number.isInteger(count) && count > 1) {
      const start = from;
      const pivots = forecastWavePivots(
        start.price,
        to.price,
        count,
        swings,
        size
      )
        .filter((pivot) => pivot.step < count)
        .map((pivot) => ({
          time: start.time + pivot.step * ONE_MINUTE_MS,
          price: pivot.price,
        }));
      if (pivots.length > 0) {
        segments.push({ from: start, to, pivots });
      }
    }
    from = to;
  }
  return segments;
}

/** Whether the overlay point `point` draws `knot` (its slot and price). */
function drawsKnot(
  point: ForecastPathPoint | undefined,
  knot: ForecastAnchor,
  dataList: readonly Pick<KLineData, "timestamp">[]
): boolean {
  return (
    point !== undefined &&
    point.value === knot.price &&
    point.timestamp === forecastDisplayTimestamp(knot.time, dataList)
  );
}

/**
 * The swing lines to draw on the path's line: `start` and the overlay's `points` are the
 * line's knots (T0 and the points in their slots). A segment of `segments` is drawn, from its
 * knot through its pivots to its point, only where two neighbouring knots are its two ends,
 * so a point being dragged, or a point being dragged out of the line, shows the straight line
 * there until the new path is emitted. A segment's knot is looked up by its slot and price, so
 * the work grows with the number of points, not with its square.
 */
export function forecastSwingLines(
  segments: readonly ForecastSwingSegment[],
  start: ForecastPathPoint,
  points: readonly ForecastPathPoint[],
  dataList: readonly Pick<KLineData, "timestamp">[]
): ForecastAnchor[][] {
  const knots = [start, ...points];
  // The first knot at each slot and price.
  const knotIndex = new Map<string, number>();
  knots.forEach(({ timestamp, value }, index) => {
    const key = `${timestamp}:${value}`;
    if (!knotIndex.has(key)) {
      knotIndex.set(key, index);
    }
  });
  const lines: ForecastAnchor[][] = [];
  for (const segment of segments) {
    const { time, price } = segment.from;
    const index = knotIndex.get(
      `${forecastDisplayTimestamp(time, dataList)}:${price}`
    );
    if (
      index !== undefined &&
      drawsKnot(knots[index + 1], segment.to, dataList)
    ) {
      lines.push([segment.from, ...segment.pivots, segment.to]);
    }
  }
  return lines;
}
