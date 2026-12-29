import type { PriceBar } from "../candle";
import { RollingWindow, SeriesAtr, SeriesEma } from "./rollingWindow";

export type MedianOutput = {
  median: number | undefined;
  upper: number | undefined;
  lower: number | undefined;
  /** EMA of the median over the median length. */
  medianEma: number | undefined;
};

/**
 * `ta.percentile_nearest_rank`: the smallest value of the window such that
 * at least `percentage` % of the values are less than or equal to it.
 */
export function percentileNearestRank(
  values: readonly number[],
  percentage: number
): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((percentage / 100) * sorted.length));
  return sorted[rank - 1];
}

/**
 * Median: the 50th nearest-rank percentile of the source over `length` bars,
 * bands at median ± multiplier × ATR(atrLength), and the median's EMA.
 */
export class Median {
  private readonly window: RollingWindow;
  private readonly atr: SeriesAtr;
  private readonly ema: SeriesEma;
  private readonly multiplier: number;

  constructor(length: number, atrLength: number, multiplier: number) {
    this.window = new RollingWindow(length);
    this.atr = new SeriesAtr(atrLength);
    this.ema = new SeriesEma(length);
    this.multiplier = multiplier;
  }

  next(source: number, bar: PriceBar): MedianOutput {
    this.window.push(source);
    const { atr } = this.atr.next(bar);
    const median = this.window.full
      ? percentileNearestRank(this.window.toArray(), 50)
      : undefined;
    const medianEma = this.ema.next(median);
    const band = atr === undefined ? undefined : this.multiplier * atr;
    return {
      median,
      upper:
        median === undefined || band === undefined ? undefined : median + band,
      lower:
        median === undefined || band === undefined ? undefined : median - band,
      medianEma,
    };
  }
}
