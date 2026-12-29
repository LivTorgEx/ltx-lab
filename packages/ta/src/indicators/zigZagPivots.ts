import type { HighBar, LowBar } from "../candle";

/** A zig-zag point: the bar index and the price of a confirmed swing. */
export type ZigZagPivotPoint = { index: number; price: number };

/**
 * One zig-zag leg: from the previous swing (`start`) to the swing it ends at
 * (`end`). `isHigh` tells whether `end` is a swing high.
 */
export type ZigZagPivot = {
  isHigh: boolean;
  start: ZigZagPivotPoint;
  end: ZigZagPivotPoint;
};

/**
 * The swing legs of TradingView's ZigZag library (`TradingView/ZigZag`),
 * which the Auto fib retracement and Auto pitchfork built-ins read, without
 * projected pivots (both call it with "projection" off).
 *
 * A bar is a swing high (low) when its high (low) is not exceeded by the
 * `⌊depth / 2⌋` (at least 2) bars after it and is strictly above (below) the
 * same number of bars before it. A swing in the direction of the last leg
 * extends that leg when it goes further; a swing in the other direction
 * starts a new leg once it moves at least `deviation` percent from the end
 * of the last leg. `deviation` may change between bars (Auto fib retracement
 * sets it from the ATR on every bar); while it is `undefined` (Pine `na`) no
 * new leg starts.
 */
export class ZigZagPivots {
  /** The deviation threshold in percent read by the next `next` call. */
  deviation: number | undefined;
  /** The legs found so far, oldest first. */
  readonly pivots: ZigZagPivot[] = [];
  private readonly length: number;
  private readonly allowZigZagOnOneBar: boolean;
  private readonly highs: number[] = [];
  private readonly lows: number[] = [];
  private index = -1;

  constructor(
    depth: number,
    deviation: number | undefined,
    allowZigZagOnOneBar = true
  ) {
    this.length = Math.max(2, Math.floor(depth / 2));
    this.deviation = deviation;
    this.allowZigZagOnOneBar = allowZigZagOnOneBar;
  }

  /** The last leg (Pine `lastPivot()`). */
  lastPivot(): ZigZagPivot | undefined {
    return this.pivots[this.pivots.length - 1];
  }

  /** Reads one bar; `true` when a leg was added or its end moved. */
  next(bar: HighBar & LowBar): boolean {
    this.index += 1;
    this.highs.unshift(bar.high);
    this.lows.unshift(bar.low);
    const keep = 2 * this.length + 1;
    this.highs.length = Math.min(this.highs.length, keep);
    this.lows.length = Math.min(this.lows.length, keep);
    const newHigh = this.tryFindPivot(this.highs, true, true);
    const newLow = this.tryFindPivot(
      this.lows,
      false,
      this.allowZigZagOnOneBar || !newHigh
    );
    return newHigh || newLow;
  }

  private tryFindPivot(
    newestFirst: readonly number[],
    isHigh: boolean,
    register: boolean
  ): boolean {
    const point = this.findPivotPoint(newestFirst, isHigh);
    return point !== undefined && register
      ? this.newPivotPointFound(isHigh, point)
      : false;
  }

  private findPivotPoint(
    newestFirst: readonly number[],
    isHigh: boolean
  ): ZigZagPivotPoint | undefined {
    const depth = this.length;
    if (depth * 2 > this.index) {
      return undefined;
    }
    const pivotPrice = newestFirst[depth] ?? 0;
    for (let offset = 0; offset < depth; offset += 1) {
      const value = newestFirst[offset];
      if (
        value !== undefined &&
        (isHigh ? value > pivotPrice : value < pivotPrice)
      ) {
        return undefined;
      }
    }
    for (let offset = depth + 1; offset <= 2 * depth; offset += 1) {
      const value = newestFirst[offset];
      if (
        value !== undefined &&
        (isHigh ? value >= pivotPrice : value <= pivotPrice)
      ) {
        return undefined;
      }
    }
    return { index: this.index - depth, price: pivotPrice };
  }

  private newPivotPointFound(
    isHigh: boolean,
    point: ZigZagPivotPoint
  ): boolean {
    const last = this.lastPivot();
    if (last === undefined) {
      this.pivots.push({ isHigh, start: point, end: point });
      return true;
    }
    if (last.isHigh === isHigh) {
      const direction = last.isHigh ? 1 : -1;
      if (point.price * direction > last.end.price * direction) {
        if (this.pivots.length === 1) {
          last.start = point;
        }
        last.end = point;
        return true;
      }
      return false;
    }
    const deviation = this.deviation;
    if (deviation === undefined) {
      return false;
    }
    const move =
      (100 * (point.price - last.end.price)) / Math.abs(last.end.price);
    if (
      (!last.isHigh && move >= deviation) ||
      (last.isHigh && move <= -deviation)
    ) {
      this.pivots.push({ isHigh, start: last.end, end: point });
      return true;
    }
    return false;
  }
}
