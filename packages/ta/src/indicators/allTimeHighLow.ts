import type { HighBar, LowBar } from "../candle";

export type AllTimeHighLowOutput = {
  high: number;
  low: number;
};

/** All-time high/low: the highest high and lowest low of all bars so far. */
export class AllTimeHighLow {
  private high = Number.NEGATIVE_INFINITY;
  private low = Number.POSITIVE_INFINITY;

  next(bar: HighBar & LowBar): AllTimeHighLowOutput {
    this.high = Math.max(this.high, bar.high);
    this.low = Math.min(this.low, bar.low);
    return { high: this.high, low: this.low };
  }
}
