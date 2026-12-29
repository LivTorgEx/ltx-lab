import type { PriceBar } from "../candle";
import { AverageTrueRange } from "./averageTrueRange";
import { Maximum } from "./maximum";
import { Minimum } from "./minimum";

export type NormalizedAverageTrueRangeValue = {
  /** ATR / close × 100. */
  natr: number;
  /** Relative drop of `natr` from its highest value of the last `period` bars. */
  drop: number;
  /** Relative gain of `natr` over its lowest value of the last `period` bars. */
  gain: number;
  /** The underlying average true range. */
  atr: number;
};

/** Normalized average true range (ATR as a percentage of the close). */
export class NormalizedAverageTrueRange {
  private readonly atr: AverageTrueRange;
  private readonly max: Maximum;
  private readonly min: Minimum;

  constructor(period: number) {
    this.atr = new AverageTrueRange(period);
    this.max = new Maximum(period);
    this.min = new Minimum(period);
  }

  next(input: number | PriceBar): NormalizedAverageTrueRangeValue {
    const atr = this.atr.next(input);
    const close = typeof input === "number" ? input : input.close;
    const natr = (atr / close) * 100.0;
    const max = this.max.next(natr);
    const min = this.min.next(natr);
    const drop = (max - natr) / max;
    const gain = (natr - min) / min;

    return { natr, drop, gain, atr };
  }
}
