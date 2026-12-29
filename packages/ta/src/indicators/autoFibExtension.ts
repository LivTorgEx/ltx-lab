import type { HighBar, LowBar } from "../candle";
import type { ZigZagPivotPoint } from "./zigZagPivots";

/** The two legs an Auto fib extension is measured on and its level base. */
export type AutoFibExtensionOutput = {
  /** First leg: the swing before the middle swing, to the middle swing. */
  firstLeg: { start: ZigZagPivotPoint; end: ZigZagPivotPoint };
  /** Second leg: the middle swing to the last swing; the levels span it. */
  secondLeg: { start: ZigZagPivotPoint; end: ZigZagPivotPoint };
  /** Level 0 (the end of the second leg). */
  base: number;
  /** Signed height of the first leg (negative when the last swing is a high). */
  height: number;
};

// The second leg must retrace between 23.6 % and 100 % of the first.
const UPPER_THRESHOLD = 0.236;
const LOWER_THRESHOLD = 1.0;

/**
 * Auto fib extension (TradingView built-in): swing highs and lows over
 * `⌊depth / 2⌋` bars on each side (a swing no other bar of the window
 * exceeds), merged so that highs and lows alternate. On the last bar the
 * newest high–low–high or low–high–low swings whose second leg retraces
 * 23.6 % to 100 % of the first give the extension; older swings are tried
 * until one qualifies.
 */
export class AutoFibExtension {
  private readonly length: number;
  private readonly highs: (number | undefined)[] = [];
  private readonly lows: (number | undefined)[] = [];
  private readonly pivotsHigh: ZigZagPivotPoint[] = [];
  private readonly pivotsLow: ZigZagPivotPoint[] = [];
  private isHighLast = false;
  private index = -1;

  constructor(depth: number) {
    this.length = Math.floor(depth / 2);
  }

  /** Reads one bar. */
  next(bar: HighBar & LowBar): void {
    this.index += 1;
    this.highs.unshift(bar.high);
    this.lows.unshift(bar.low);
    const keep = 2 * this.length + 1;
    this.highs.length = Math.min(this.highs.length, keep);
    this.lows.length = Math.min(this.lows.length, keep);
    let high = this.pivotAt(this.highs, true);
    let low = this.pivotAt(this.lows, false);
    const lastHigh = this.pivotsHigh[this.pivotsHigh.length - 1];
    const lastLow = this.pivotsLow[this.pivotsLow.length - 1];
    if (lastHigh !== undefined && lastLow !== undefined) {
      this.isHighLast = lastHigh.index > lastLow.index;
      if (this.isHighLast) {
        if (high !== undefined) {
          if (high.price > lastHigh.price) {
            this.pivotsHigh[this.pivotsHigh.length - 1] = high;
          }
          high = undefined;
        }
      } else if (low !== undefined) {
        if (low.price < lastLow.price) {
          this.pivotsLow[this.pivotsLow.length - 1] = low;
        }
        low = undefined;
      }
    }
    if (high !== undefined) {
      this.pivotsHigh.push(high);
    }
    if (low !== undefined) {
      this.pivotsLow.push(low);
    }
  }

  /** The extension as of the last bar read; `undefined` while none qualifies. */
  result(): AutoFibExtensionOutput | undefined {
    const highs = [...this.pivotsHigh];
    const lows = [...this.pivotsLow];
    let isHighLast = this.isHighLast;
    let startPrice: number | undefined;
    let endPrice: number | undefined;
    let legs:
      | {
          first: { start: ZigZagPivotPoint; end: ZigZagPivotPoint };
          second: { start: ZigZagPivotPoint; end: ZigZagPivotPoint };
        }
      | undefined;
    while (highs.length > 0 && lows.length > 0) {
      let lastHigh = highs.pop();
      const lastLow = lows.pop();
      if (lastHigh === undefined || lastLow === undefined) {
        break;
      }
      isHighLast = lastHigh.index > lastLow.index;
      const newer = isHighLast ? highs : lows;
      for (
        let candidate = newer[newer.length - 1];
        candidate !== undefined && candidate.index >= lastLow.index;
        candidate = newer[newer.length - 1]
      ) {
        const popped = newer.pop();
        if (popped !== undefined && candidate.price > lastHigh.price) {
          lastHigh = popped;
        }
      }
      if (highs.length === 0 || lows.length === 0) {
        break;
      }
      isHighLast = lastHigh.index > lastLow.index;
      const before = isHighLast ? highs : lows;
      const previous = before[before.length - 1];
      if (previous === undefined) {
        break;
      }
      startPrice = previous.price;
      if (isHighLast) {
        endPrice = lastLow.price;
        const range = Math.abs(startPrice - endPrice);
        if (
          lastHigh.price > endPrice + range * LOWER_THRESHOLD ||
          lastHigh.price < endPrice + range * UPPER_THRESHOLD
        ) {
          lows.push(lastLow);
          continue;
        }
        legs = {
          first: { start: previous, end: lastLow },
          second: { start: lastLow, end: lastHigh },
        };
      } else {
        endPrice = lastHigh.price;
        const range = Math.abs(startPrice - endPrice);
        if (
          lastLow.price < endPrice - range * LOWER_THRESHOLD ||
          lastLow.price > endPrice - range * UPPER_THRESHOLD
        ) {
          highs.push(lastHigh);
          continue;
        }
        legs = {
          first: { start: previous, end: lastHigh },
          second: { start: lastHigh, end: lastLow },
        };
      }
      break;
    }
    if (
      legs === undefined ||
      startPrice === undefined ||
      endPrice === undefined
    ) {
      return undefined;
    }
    const sign = isHighLast ? -1 : 1;
    const offset =
      sign * Math.abs(legs.second.start.price - legs.second.end.price);
    return {
      firstLeg: legs.first,
      secondLeg: legs.second,
      base: endPrice - offset,
      height: sign * Math.abs(startPrice - endPrice),
    };
  }

  private pivotAt(
    newestFirst: readonly (number | undefined)[],
    isHigh: boolean
  ): ZigZagPivotPoint | undefined {
    const length = this.length;
    if (this.index < length) {
      return undefined;
    }
    const price = newestFirst[length] ?? 0;
    for (let offset = 0; offset <= 2 * length; offset += 1) {
      const value = newestFirst[offset];
      if (value !== undefined && (isHigh ? value > price : value < price)) {
        return undefined;
      }
    }
    return { index: this.index - length, price };
  }
}

/**
 * The price of extension `level`: the base (level 0, the end of the second
 * leg) plus `level` × the first leg's height; `reverse` flips the direction.
 */
export function autoFibExtensionPrice(
  extension: AutoFibExtensionOutput,
  level: number,
  reverse: boolean
): number {
  return extension.base + (reverse ? -1 : 1) * extension.height * level;
}
