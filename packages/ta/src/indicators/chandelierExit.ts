import type { PriceBar } from "../candle";
import { AverageTrueRange } from "./averageTrueRange";
import { Maximum } from "./maximum";
import { Minimum } from "./minimum";

export type ChandelierExitOutput = {
  /** Highest high of `period` bars − ATR × multiplier. */
  long: number;
  /** Lowest low of `period` bars + ATR × multiplier. */
  short: number;
};

/** Chandelier exit stops from the ATR (RMA) and the `period` high/low. */
export class ChandelierExit {
  private readonly multiplier: number;
  private readonly atr: AverageTrueRange;
  private readonly min: Minimum;
  private readonly max: Maximum;

  constructor(period: number, multiplier: number) {
    this.multiplier = multiplier;
    this.atr = new AverageTrueRange(period);
    this.min = new Minimum(period);
    this.max = new Maximum(period);
  }

  next(input: PriceBar): ChandelierExitOutput {
    const atr = this.atr.next(input) * this.multiplier;
    const min = this.min.next(input);
    const max = this.max.next(input);

    return {
      long: max - atr,
      short: min + atr,
    };
  }
}
