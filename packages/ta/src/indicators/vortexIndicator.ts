import type { PriceBar } from "../candle";
import { SeriesAtr, WindowSum } from "./rollingWindow";

export type VortexIndicatorOutput = {
  plus: number | undefined;
  minus: number | undefined;
};

/**
 * Vortex indicator over `length` bars: VI+ = Σ|high − low[1]| / Σ ATR(1) and
 * VI− = Σ|low − high[1]| / Σ ATR(1). The first bar has no previous bar.
 */
export class VortexIndicator {
  private readonly trueRange = new SeriesAtr(1);
  private readonly plusMoves: WindowSum;
  private readonly minusMoves: WindowSum;
  private readonly ranges: WindowSum;
  private previous: PriceBar | undefined;

  constructor(length: number) {
    this.plusMoves = new WindowSum(length);
    this.minusMoves = new WindowSum(length);
    this.ranges = new WindowSum(length);
  }

  next(bar: PriceBar): VortexIndicatorOutput {
    const previous = this.previous;
    this.previous = bar;
    const ranges = this.ranges.next(this.trueRange.next(bar).trueRange);
    const plus = this.plusMoves.next(
      previous === undefined ? undefined : Math.abs(bar.high - previous.low)
    );
    const minus = this.minusMoves.next(
      previous === undefined ? undefined : Math.abs(bar.low - previous.high)
    );
    if (ranges === undefined || ranges === 0) {
      return { plus: undefined, minus: undefined };
    }
    return {
      plus: plus === undefined ? undefined : plus / ranges,
      minus: minus === undefined ? undefined : minus / ranges,
    };
  }
}
