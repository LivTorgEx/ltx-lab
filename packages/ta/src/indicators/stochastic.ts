import type { PriceBar } from "../candle";
import { Maximum } from "./maximum";
import { Minimum } from "./minimum";
import { SimpleMovingAverage } from "./simpleMovingAverage";

export type StochasticOutput = {
  k: number;
  d: number;
};

/**
 * Stochastic oscillator: fast %K over the highest high / lowest low of
 * `period` bars, %K = SMA(smoothK) of fast %K, %D = SMA(smoothD) of %K.
 *
 * A window without range (highest = lowest) gives a fast %K of 50. (The
 * chart's original 0 / 0 produced NaN, which stayed in the SMA sums and
 * blanked every later value.)
 */
export class Stochastic {
  private readonly lowest: Minimum;
  private readonly highest: Maximum;
  private readonly smoothK: SimpleMovingAverage;
  private readonly smoothD: SimpleMovingAverage;

  constructor(period: number, smoothK: number, smoothD: number) {
    this.lowest = new Minimum(period);
    this.highest = new Maximum(period);
    this.smoothK = new SimpleMovingAverage(smoothK);
    this.smoothD = new SimpleMovingAverage(smoothD);
  }

  next(input: PriceBar): StochasticOutput {
    const lowest = this.lowest.next(input.low);
    const highest = this.highest.next(input.high);

    const range = highest - lowest;
    const stoch = range === 0 ? 50 : (100 * (input.close - lowest)) / range;
    const k = this.smoothK.next(stoch);

    return {
      k,
      d: this.smoothD.next(k),
    };
  }
}
