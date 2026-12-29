/**
 * The price path a bar is assumed to take, and where on that path a price
 * level is first reached (server backtest `trade.rs` `order_fill_priority`).
 *
 * A candle only tells open, high, low and close. The fill model assumes the
 * price moved open → low → high → close when the bar closed at or above its
 * open, and open → high → low → close otherwise. Every trigger (limit, stop,
 * take-profit, stop-loss) is a level the price reaches either moving down or
 * moving up:
 *
 * | Trigger | Direction |
 * |---|---|
 * | buy limit, sell stop, long stop-loss, short take-profit | `down` |
 * | sell limit, buy stop, long take-profit, short stop-loss | `up` |
 *
 * A level is reached in a bar when the low is at or below it (`down`) or the
 * high is at or above it (`up`). It fills at the level, or at the open when
 * the bar already opened through it (the gap rule): `min(open, level)` for
 * `down`, `max(open, level)` for `up`.
 */
import type { Candle } from "@ltx-lab/ta";

/** The bar fields the fill model reads; `timestamp` is the bar open time (ms). */
export type SimBar = Pick<
  Candle,
  "timestamp" | "open" | "high" | "low" | "close"
>;

/** The four path points of a bar: open, first extreme, second extreme, close. */
export type PricePath = readonly [number, number, number, number];

/** The way the price must move to reach a level. */
export type CrossDirection = "down" | "up";

/**
 * Where on the path a level is first reached. Segment 0 means the bar opened
 * at or through the level; segments 1–3 are the path legs open→first
 * extreme, first→second extreme and second extreme→close, and `progress`
 * (0–1] is the fraction of that leg travelled when the level is reached.
 */
export type PathPoint = {
  readonly segment: number;
  readonly progress: number;
};

/** The point of a level the bar opened at or through. */
export const AT_OPEN: PathPoint = { segment: 0, progress: 0 };

/** A point on the path and the price there. */
export type PathPosition = {
  readonly point: PathPoint;
  readonly price: number;
};

/** The start of the path: the open. */
export function pathStart(bar: SimBar): PathPosition {
  return { point: AT_OPEN, price: bar.open };
}

/** O-L-H-C when the bar closed at or above its open, else O-H-L-C. */
export function barPath(bar: SimBar): PricePath {
  return bar.close >= bar.open
    ? [bar.open, bar.low, bar.high, bar.close]
    : [bar.open, bar.high, bar.low, bar.close];
}

/** Whether the bar reaches `level` moving in `direction`. */
export function reaches(
  bar: SimBar,
  level: number,
  direction: CrossDirection
): boolean {
  return direction === "down" ? bar.low <= level : bar.high >= level;
}

/** Whether the bar opened at or through `level` for `direction`. */
export function opensThrough(
  bar: SimBar,
  level: number,
  direction: CrossDirection
): boolean {
  return direction === "down" ? bar.open <= level : bar.open >= level;
}

/**
 * The first point of the path where the price reaches `level` moving in
 * `direction`; null when the bar never reaches it.
 */
export function firstTouch(
  bar: SimBar,
  level: number,
  direction: CrossDirection
): PathPoint | null {
  if (opensThrough(bar, level, direction)) {
    return AT_OPEN;
  }
  const path = barPath(bar);
  for (let segment = 1; segment < path.length; segment += 1) {
    const start = path[segment - 1];
    const end = path[segment];
    if (start === undefined || end === undefined) {
      return null;
    }
    const crossed =
      direction === "down"
        ? start > level && end <= level
        : start < level && end >= level;
    if (crossed) {
      return { segment, progress: (level - start) / (end - start) };
    }
  }
  return null;
}

/**
 * Where the price first reaches `level` moving in `direction` on the rest of
 * the path, from `from` on; null when it never does. When the price at
 * `from` is already at or through the level, that is `from` itself at its
 * price (the gap rule; from the open this is `touchPrice`). Otherwise it is
 * the crossing point at the level price. Points keep the `firstTouch`
 * measure: `progress` is the fraction of the whole leg.
 */
export function touchFrom(
  bar: SimBar,
  level: number,
  direction: CrossDirection,
  from: PathPosition
): PathPosition | null {
  const through =
    direction === "down" ? from.price <= level : from.price >= level;
  if (through) {
    return from;
  }
  const path = barPath(bar);
  for (
    let segment = Math.max(1, from.point.segment);
    segment < path.length;
    segment += 1
  ) {
    const start = path[segment - 1];
    const end = path[segment];
    if (start === undefined || end === undefined) {
      return null;
    }
    // On the leg of `from` the price starts where `from` is.
    const begin = segment === from.point.segment ? from.price : start;
    const crossed =
      direction === "down"
        ? begin > level && end <= level
        : begin < level && end >= level;
    if (crossed) {
      return {
        point: { segment, progress: (level - start) / (end - start) },
        price: level,
      };
    }
  }
  return null;
}

/** Path order: earlier segment first, then less progress along it. */
export function comparePathPoints(left: PathPoint, right: PathPoint): number {
  if (left.segment !== right.segment) {
    return left.segment - right.segment;
  }
  return left.progress - right.progress;
}

/**
 * The fill price of a level reached moving in `direction` (gap rule): the
 * level, or the open when the bar opened through it.
 */
export function touchPrice(
  open: number,
  level: number,
  direction: CrossDirection
): number {
  return direction === "down" ? Math.min(open, level) : Math.max(open, level);
}
