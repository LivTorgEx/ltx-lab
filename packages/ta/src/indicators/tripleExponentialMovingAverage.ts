import { SeriesEma } from "./rollingWindow";

/** Triple exponential moving average: 3 × (EMA1 − EMA2) + EMA3. */
export class TripleExponentialMovingAverage {
  private readonly ema1: SeriesEma;
  private readonly ema2: SeriesEma;
  private readonly ema3: SeriesEma;

  constructor(length: number) {
    this.ema1 = new SeriesEma(length);
    this.ema2 = new SeriesEma(length);
    this.ema3 = new SeriesEma(length);
  }

  next(value: number): number | undefined {
    const e1 = this.ema1.next(value);
    const e2 = this.ema2.next(e1);
    const e3 = this.ema3.next(e2);
    return e1 === undefined || e2 === undefined || e3 === undefined
      ? undefined
      : 3 * (e1 - e2) + e3;
  }
}
