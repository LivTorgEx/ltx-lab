import type { PriceBar } from "../candle";
import {
  RollingWindow,
  SeriesAtr,
  SeriesEma,
  SeriesRma,
} from "./rollingWindow";

/** The "Bands style" options of Keltner channels, in input order. */
export const KELTNER_BANDS_STYLES = [
  "Average True Range",
  "True Range",
  "Range",
] as const;

export type KeltnerBandsStyle = (typeof KELTNER_BANDS_STYLES)[number];

export type KeltnerChannelsOutput = {
  upper: number | undefined;
  basis: number | undefined;
  lower: number | undefined;
};

export type KeltnerChannelsOptions = {
  length: number;
  multiplier: number;
  exponential: boolean;
  bandsStyle: KeltnerBandsStyle;
  atrLength: number;
};

/**
 * Keltner channels: basis = EMA (or SMA) of the source, bands at
 * basis ± multiplier × range, where the range is ATR(atrLength), the true
 * range, or RMA(high − low, length) by the bands style.
 */
export class KeltnerChannels {
  private readonly options: KeltnerChannelsOptions;
  private readonly window: RollingWindow;
  private readonly ema: SeriesEma;
  private readonly atr: SeriesAtr;
  private readonly rangeRma: SeriesRma;

  constructor(options: KeltnerChannelsOptions) {
    this.options = options;
    this.window = new RollingWindow(options.length);
    this.ema = new SeriesEma(options.length);
    this.atr = new SeriesAtr(options.atrLength);
    this.rangeRma = new SeriesRma(options.length);
  }

  next(source: number, bar: PriceBar): KeltnerChannelsOutput {
    this.window.push(source);
    const ema = this.ema.next(source);
    const basis = this.options.exponential ? ema : this.window.mean();
    const { trueRange, atr } = this.atr.next(bar);
    const rangeRma = this.rangeRma.next(bar.high - bar.low);
    const range = this.rangeOf(trueRange, atr, rangeRma);
    if (basis === undefined || range === undefined) {
      return { upper: undefined, basis, lower: undefined };
    }
    const band = range * this.options.multiplier;
    return { upper: basis + band, basis, lower: basis - band };
  }

  private rangeOf(
    trueRange: number,
    atr: number | undefined,
    rangeRma: number | undefined
  ): number | undefined {
    switch (this.options.bandsStyle) {
      case "Average True Range":
        return atr;
      case "True Range":
        return trueRange;
      case "Range":
        return rangeRma;
    }
  }
}
