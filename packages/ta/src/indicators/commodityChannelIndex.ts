import type { PriceBar } from "../candle";

/** Lambert's constant: scales CCI so most values fall within ±100. */
const CCI_CONSTANT = 0.015;

/**
 * Commodity channel index over the typical price tp = (high + low + close) / 3:
 *
 * CCI = (tp − SMA(tp)) / (0.015 × mean absolute deviation of tp)
 *
 * The mean and the deviation cover the last `period` bars (the bars seen so
 * far before the first full window). A window whose typical prices are all
 * equal gives 0.
 */
export class CommodityChannelIndex {
  private readonly period: number;
  private readonly window: number[] = [];
  private index = 0;

  constructor(period: number) {
    this.period = period;
  }

  next(input: PriceBar): number {
    const tp = (input.high + input.low + input.close) / 3;

    this.window[this.index] = tp;
    this.index = this.index + 1 < this.period ? this.index + 1 : 0;

    let sum = 0;
    let min = tp;
    let max = tp;
    for (const value of this.window) {
      sum += value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    // Checked exactly: rounding in the mean must not turn a flat window
    // into a tiny deviation and a large index.
    if (min === max) {
      return 0;
    }

    const count = this.window.length;
    const mean = sum / count;
    let deviation = 0;
    for (const value of this.window) {
      deviation += Math.abs(value - mean);
    }
    deviation /= count;

    return (tp - mean) / (CCI_CONSTANT * deviation);
  }
}
