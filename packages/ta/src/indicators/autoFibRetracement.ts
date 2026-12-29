import type { PriceBar } from "../candle";
import { SeriesAtr } from "./rollingWindow";
import { ZigZagPivots, type ZigZagPivot } from "./zigZagPivots";

/**
 * TradingView's Auto fib retracement levels and their default visibility, in
 * the order the built-in draws and fills them (−0.65 first, 4.618 last).
 */
export const AUTO_FIB_LEVELS: readonly { value: number; shown: boolean }[] = [
  { value: -0.65, shown: false },
  { value: -0.618, shown: false },
  { value: -0.382, shown: false },
  { value: -0.236, shown: false },
  { value: 0, shown: true },
  { value: 0.236, shown: true },
  { value: 0.382, shown: true },
  { value: 0.5, shown: true },
  { value: 0.618, shown: true },
  { value: 0.65, shown: false },
  { value: 0.786, shown: true },
  { value: 1, shown: true },
  { value: 1.272, shown: false },
  { value: 1.414, shown: false },
  { value: 1.618, shown: true },
  { value: 1.65, shown: false },
  { value: 2.618, shown: true },
  { value: 2.65, shown: false },
  { value: 3.618, shown: true },
  { value: 3.65, shown: false },
  { value: 4.236, shown: true },
  { value: 4.618, shown: false },
];

/**
 * Auto fib retracement: the last zig-zag leg of TradingView's ZigZag library,
 * where a new leg needs a move of `deviation` × ATR(10) / close in percent
 * (the threshold is read again on every bar) and a swing is confirmed after
 * `⌊depth / 2⌋` bars.
 */
export class AutoFibRetracement {
  private readonly zigZag: ZigZagPivots;
  private readonly atr = new SeriesAtr(10);
  private readonly deviation: number;
  private last: ZigZagPivot | undefined;

  constructor(deviation: number, depth: number) {
    this.deviation = deviation;
    this.zigZag = new ZigZagPivots(depth, deviation);
  }

  /** Reads one bar and returns the leg the levels are drawn on. */
  next(bar: PriceBar): ZigZagPivot | undefined {
    const { atr } = this.atr.next(bar);
    this.zigZag.deviation =
      atr === undefined ? undefined : (atr / bar.close) * 100 * this.deviation;
    if (this.zigZag.next(bar)) {
      const last = this.zigZag.lastPivot();
      this.last =
        last === undefined
          ? undefined
          : { isHigh: last.isHigh, start: last.start, end: last.end };
    }
    return this.last;
  }
}

/**
 * The price of retracement `level` on `leg`: level 0 is the end of the leg,
 * level 1 its start; `reverse` swaps the two.
 */
export function autoFibRetracementPrice(
  leg: ZigZagPivot,
  level: number,
  reverse: boolean
): number {
  const startPrice = reverse ? leg.start.price : leg.end.price;
  const endPrice = reverse ? leg.end.price : leg.start.price;
  const height =
    (startPrice > endPrice ? -1 : 1) * Math.abs(startPrice - endPrice);
  return startPrice + height * level;
}
