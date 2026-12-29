import type { PriceBar } from "../candle";
import { SeriesEma } from "./rollingWindow";

/** Bull bear power: (high − EMA(close)) + (low − EMA(close)). */
export class BullBearPower {
  private readonly ema: SeriesEma;

  constructor(length: number) {
    this.ema = new SeriesEma(length);
  }

  next(bar: PriceBar): number | undefined {
    const ema = this.ema.next(bar.close);
    return ema === undefined ? undefined : bar.high + bar.low - 2 * ema;
  }
}
