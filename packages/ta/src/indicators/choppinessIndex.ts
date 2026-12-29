import type { PriceBar } from "../candle";
import { RollingWindow, SeriesAtr, WindowSum } from "./rollingWindow";

/**
 * Choppiness index: 100 × log10(Σ ATR(1) / (highest high − lowest low)) /
 * log10(length) over `length` bars.
 */
export class ChoppinessIndex {
  private readonly length: number;
  private readonly trueRange = new SeriesAtr(1);
  private readonly ranges: WindowSum;
  private readonly highs: RollingWindow;
  private readonly lows: RollingWindow;

  constructor(length: number) {
    this.length = length;
    this.ranges = new WindowSum(length);
    this.highs = new RollingWindow(length);
    this.lows = new RollingWindow(length);
  }

  next(bar: PriceBar): number | undefined {
    const sum = this.ranges.next(this.trueRange.next(bar).trueRange);
    this.highs.push(bar.high);
    this.lows.push(bar.low);
    const highest = this.highs.highest();
    const lowest = this.lows.lowest();
    const scale = Math.log10(this.length);
    if (
      sum === undefined ||
      highest === undefined ||
      lowest === undefined ||
      highest === lowest ||
      scale === 0
    ) {
      return undefined;
    }
    return (100 * Math.log10(sum / (highest - lowest))) / scale;
  }
}
