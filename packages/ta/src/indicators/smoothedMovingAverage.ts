import { SeriesRma } from "./rollingWindow";

/**
 * Smoothed moving average (SMMA, Wilder's RMA): the simple average of the
 * first `length` values, then (previous × (length − 1) + value) / length.
 */
export class SmoothedMovingAverage {
  private readonly rma: SeriesRma;

  constructor(length: number) {
    this.rma = new SeriesRma(length);
  }

  next(value: number | undefined): number | undefined {
    return this.rma.next(value);
  }
}
