import type { CloseBar } from "../candle";
import { RelativeMovingAverage } from "./relativeMovingAverage";

/**
 * Relative strength index with RMA (Wilder) smoothing of up and down moves:
 * 100 × up / (up + down). The first bar has no change (up = down = 0), so
 * its value, like any bar without movement in the smoothed history, is NaN.
 */
export class RelativeStrengthIndex {
  private readonly up: RelativeMovingAverage;
  private readonly down: RelativeMovingAverage;
  private prevValue: number | undefined;

  constructor(period: number) {
    this.up = new RelativeMovingAverage(period);
    this.down = new RelativeMovingAverage(period);
  }

  next(input: CloseBar): number {
    let change = 0;
    if (this.prevValue === undefined) {
      this.prevValue = input.close;
    } else {
      change = input.close - this.prevValue;
    }

    const up = this.up.next(Math.max(change, 0));
    const down = this.down.next(-Math.min(change, 0));

    this.prevValue = input.close;
    return (100.0 * up) / (up + down);
  }
}
