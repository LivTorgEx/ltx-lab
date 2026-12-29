import type { PriceBar } from "../candle";
import { WindowSum } from "./rollingWindow";

/**
 * Ultimate oscillator: 100 × (4 × avg(fast) + 2 × avg(middle) + avg(slow)) / 7
 * where avg(n) = Σ buying pressure / Σ true range over n bars, buying
 * pressure = close − min(low, close[1]) and true range =
 * max(high, close[1]) − min(low, close[1]). The first bar has no previous
 * close.
 */
export class UltimateOscillator {
  private readonly pressures: WindowSum[];
  private readonly ranges: WindowSum[];
  private previousClose: number | undefined;

  constructor(fastLength: number, middleLength: number, slowLength: number) {
    const lengths = [fastLength, middleLength, slowLength];
    this.pressures = lengths.map((length) => new WindowSum(length));
    this.ranges = lengths.map((length) => new WindowSum(length));
  }

  next(bar: PriceBar): number | undefined {
    const previous = this.previousClose;
    this.previousClose = bar.close;
    if (previous === undefined) {
      return undefined;
    }
    const low = Math.min(bar.low, previous);
    const pressure = bar.close - low;
    const range = Math.max(bar.high, previous) - low;
    const averages = this.pressures.map((sums, index) => {
      const pressureSum = sums.next(pressure);
      const rangeSum = this.ranges[index]?.next(range);
      return pressureSum === undefined ||
        rangeSum === undefined ||
        rangeSum === 0
        ? undefined
        : pressureSum / rangeSum;
    });
    const [fast, middle, slow] = averages;
    if (fast === undefined || middle === undefined || slow === undefined) {
      return undefined;
    }
    return (100 * (4 * fast + 2 * middle + slow)) / 7;
  }
}
