import type { PriceBar } from "../candle";
import { Supersmoother } from "./supersmoother";
import { TrueRange } from "./trueRange";

export type MeanReversionChannelValue = {
  meanLine: number;
  upInner: number;
  upSmall: number;
  upOuter: number;
  upBig: number;
  downInner: number;
  downSmall: number;
  downOuter: number;
  downBig: number;
};

/** Band multipliers of the mean reversion channel (each is scaled by π). */
export const MEAN_REVERSION_CHANNEL_BANDS = {
  inner: 1,
  small: 1.77,
  outer: 2.415,
  big: 3.04,
} as const;

/**
 * Mean reversion channel: a super-smoothed typical price (the mean line) and
 * bands at mean ± super-smoothed true range × multiplier × π.
 */
export class MeanReversionChannel {
  private readonly ss: Supersmoother;
  private readonly tr: TrueRange;
  private readonly meanRange: Supersmoother;
  private readonly inner: number;
  private readonly small: number;
  private readonly outer: number;
  private readonly big: number;

  constructor(
    period: number,
    inner: number,
    small: number,
    outer: number,
    big: number
  ) {
    this.ss = new Supersmoother(period);
    this.tr = new TrueRange();
    this.meanRange = new Supersmoother(period);
    this.inner = inner * Math.PI;
    this.small = small * Math.PI;
    this.outer = outer * Math.PI;
    this.big = big * Math.PI;
  }

  next(input: PriceBar): MeanReversionChannelValue {
    const source = (input.high + input.low + input.close) / 3;
    const meanLine = this.ss.next(source);
    const meanRange = this.meanRange.next(this.tr.next(input));

    return {
      meanLine,
      upInner: meanLine + meanRange * this.inner,
      upSmall: meanLine + meanRange * this.small,
      upOuter: meanLine + meanRange * this.outer,
      upBig: meanLine + meanRange * this.big,
      downInner: meanLine - meanRange * this.inner,
      downSmall: meanLine - meanRange * this.small,
      downOuter: meanLine - meanRange * this.outer,
      downBig: meanLine - meanRange * this.big,
    };
  }
}
