import type { VolumeBar } from "../candle";
import { AccumulationDistribution } from "./accumulationDistribution";
import { SeriesEma } from "./rollingWindow";

/** Chaikin oscillator: EMA(accdist, fast) − EMA(accdist, slow). */
export class ChaikinOscillator {
  private readonly accumulation = new AccumulationDistribution();
  private readonly fast: SeriesEma;
  private readonly slow: SeriesEma;

  constructor(fastLength: number, slowLength: number) {
    this.fast = new SeriesEma(fastLength);
    this.slow = new SeriesEma(slowLength);
  }

  next(bar: VolumeBar): number | undefined {
    const ad = this.accumulation.next(bar);
    const fast = this.fast.next(ad);
    const slow = this.slow.next(ad);
    return fast === undefined || slow === undefined ? undefined : fast - slow;
  }
}
