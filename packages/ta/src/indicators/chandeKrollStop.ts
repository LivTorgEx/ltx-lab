import type { PriceBar } from "../candle";
import { RollingWindow, SeriesAtr, pushDefined } from "./rollingWindow";

export type ChandeKrollStopOutput = {
  stopLong: number | undefined;
  stopShort: number | undefined;
};

/**
 * Chande Kroll stop: first stops highest(high, p) − x × ATR(p) and
 * lowest(low, p) + x × ATR(p); stop short = highest first high stop and stop
 * long = lowest first low stop over q bars.
 */
export class ChandeKrollStop {
  private readonly coefficient: number;
  private readonly atr: SeriesAtr;
  private readonly highs: RollingWindow;
  private readonly lows: RollingWindow;
  private readonly highStops: RollingWindow;
  private readonly lowStops: RollingWindow;

  constructor(atrLength: number, coefficient: number, stopLength: number) {
    this.coefficient = coefficient;
    this.atr = new SeriesAtr(atrLength);
    this.highs = new RollingWindow(atrLength);
    this.lows = new RollingWindow(atrLength);
    this.highStops = new RollingWindow(stopLength);
    this.lowStops = new RollingWindow(stopLength);
  }

  next(bar: PriceBar): ChandeKrollStopOutput {
    const { atr } = this.atr.next(bar);
    this.highs.push(bar.high);
    this.lows.push(bar.low);
    const highest = this.highs.highest();
    const lowest = this.lows.lowest();
    if (atr === undefined || highest === undefined || lowest === undefined) {
      return { stopLong: undefined, stopShort: undefined };
    }
    pushDefined(this.highStops, highest - this.coefficient * atr);
    pushDefined(this.lowStops, lowest + this.coefficient * atr);
    return {
      stopLong: this.lowStops.lowest(),
      stopShort: this.highStops.highest(),
    };
  }
}
