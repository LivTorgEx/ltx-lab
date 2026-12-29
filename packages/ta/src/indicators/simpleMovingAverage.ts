import { Accumulator } from "./accumulator";

/**
 * Simple moving average. The rolling sum is always divided by `period`, so
 * values before the first full window are scaled down (warm-up).
 */
export class SimpleMovingAverage {
  private readonly period: number;
  private readonly acc: Accumulator;

  constructor(period: number) {
    this.period = period;
    this.acc = new Accumulator(period);
  }

  next(input: number): number {
    const acc = this.acc.next(input);

    return acc / this.period;
  }
}
