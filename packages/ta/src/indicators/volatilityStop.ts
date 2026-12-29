import type { PriceBar } from "../candle";
import { SeriesAtr } from "./rollingWindow";

export type VolatilityStopOutput = {
  stop: number;
  uptrend: boolean;
};

/**
 * Volatility stop: a stop trailing the source by multiplier × ATR(length)
 * (the true range before the ATR exists). In an uptrend it follows
 * max(source) − ATR × multiplier, in a downtrend min(source) + ATR ×
 * multiplier; when the source crosses the stop the trend flips and the
 * stop restarts from the source.
 */
export class VolatilityStop {
  private readonly atr: SeriesAtr;
  private readonly multiplier: number;
  private max: number | undefined;
  private min: number | undefined;
  private uptrend = true;
  private stop: number | undefined;
  private first = true;

  constructor(length: number, multiplier: number) {
    this.atr = new SeriesAtr(length);
    this.multiplier = multiplier;
  }

  next(source: number, bar: PriceBar): VolatilityStopOutput {
    const first = this.first;
    this.first = false;
    const { trueRange, atr } = this.atr.next(bar);
    // Before the ATR exists the plain true range stands in (none on the
    // first bar, which has no previous close).
    const atrM =
      atr !== undefined ? atr * this.multiplier : first ? undefined : trueRange;
    const max = Math.max(this.max ?? source, source);
    const min = Math.min(this.min ?? source, source);
    const stop =
      atrM === undefined || this.stop === undefined
        ? source
        : this.uptrend
          ? Math.max(this.stop, max - atrM)
          : Math.min(this.stop, min + atrM);
    const uptrend = source - stop >= 0;
    if (uptrend !== this.uptrend && !first && atrM !== undefined) {
      this.max = source;
      this.min = source;
      this.stop = uptrend ? source - atrM : source + atrM;
    } else {
      this.max = max;
      this.min = min;
      this.stop = stop;
    }
    this.uptrend = uptrend;
    return { stop: this.stop, uptrend };
  }
}
