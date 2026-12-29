import type { PriceBar } from "../candle";
import { ExponentialMovingAverage } from "./exponentialMovingAverage";
import { Maximum } from "./maximum";
import { Minimum } from "./minimum";

export type StochasticMomentumIndexValue = {
  smi: number;
  smiBasedEma: number;
};

/** Stochastic momentum index with double EMA smoothing and a signal EMA. */
export class StochasticMomentumIndex {
  private readonly smoothK: ExponentialMovingAverage;
  private readonly smoothD: ExponentialMovingAverage;
  private readonly doubleSmoothK: ExponentialMovingAverage;
  private readonly doubleSmoothD: ExponentialMovingAverage;
  private readonly smiBasedEma: ExponentialMovingAverage;
  private readonly high: Maximum;
  private readonly low: Minimum;

  constructor(periodK: number, periodD: number, periodEMA: number) {
    this.smoothK = new ExponentialMovingAverage(periodD);
    this.smoothD = new ExponentialMovingAverage(periodD);
    this.doubleSmoothK = new ExponentialMovingAverage(periodD);
    this.doubleSmoothD = new ExponentialMovingAverage(periodD);
    this.smiBasedEma = new ExponentialMovingAverage(periodEMA);
    this.high = new Maximum(periodK);
    this.low = new Minimum(periodK);
  }

  next(input: PriceBar): StochasticMomentumIndexValue {
    const high = this.high.next(input.high);
    const low = this.low.next(input.low);

    const highestLowestRange = high - low;
    const relativeRange = input.close - (high + low) / 2;

    const dsc = this.doubleSmoothK.next(this.smoothK.next(relativeRange));
    const dsr = this.doubleSmoothD.next(this.smoothD.next(highestLowestRange));

    // SMI calculation: avoid division by zero.
    const smi = dsr !== 0.0 ? 200.0 * (dsc / dsr) : 0.0;
    const smiBasedEma = this.smiBasedEma.next(smi);

    return {
      smi,
      smiBasedEma,
    };
  }
}
