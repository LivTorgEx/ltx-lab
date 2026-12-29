import { SeriesEma } from "./rollingWindow";

/** Double exponential moving average: 2 × EMA − EMA(EMA). */
export class DoubleExponentialMovingAverage {
  private readonly ema1: SeriesEma;
  private readonly ema2: SeriesEma;

  constructor(length: number) {
    this.ema1 = new SeriesEma(length);
    this.ema2 = new SeriesEma(length);
  }

  next(value: number): number | undefined {
    const e1 = this.ema1.next(value);
    const e2 = this.ema2.next(e1);
    return e1 === undefined || e2 === undefined ? undefined : 2 * e1 - e2;
  }
}
