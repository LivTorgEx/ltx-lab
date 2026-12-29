import { WeightedMovingAverage } from "./weightedMovingAverage";

/**
 * Hull moving average: WMA(2 × WMA(x, ⌊length / 2⌋) − WMA(x, length),
 * ⌊√length⌋).
 */
export class HullMovingAverage {
  private readonly half: WeightedMovingAverage;
  private readonly full: WeightedMovingAverage;
  private readonly smooth: WeightedMovingAverage;

  constructor(length: number) {
    this.half = new WeightedMovingAverage(Math.floor(length / 2));
    this.full = new WeightedMovingAverage(length);
    this.smooth = new WeightedMovingAverage(Math.floor(Math.sqrt(length)));
  }

  next(value: number): number | undefined {
    const half = this.half.next(value);
    const full = this.full.next(value);
    return this.smooth.next(
      half === undefined || full === undefined ? undefined : 2 * half - full
    );
  }
}
