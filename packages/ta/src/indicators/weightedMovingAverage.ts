import { RollingWindow, pushDefined } from "./rollingWindow";

/**
 * Weighted moving average (`ta.wma`): the newest of `length` values weighs
 * `length`, the oldest 1; the sum is divided by length × (length + 1) / 2.
 */
export class WeightedMovingAverage {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(value: number | undefined): number | undefined {
    if (!pushDefined(this.window, value) || !this.window.full) {
      return undefined;
    }
    const length = this.window.length;
    let total = 0;
    this.window.toArray().forEach((item, offset) => {
      total += item * (length - offset);
    });
    return total / ((length * (length + 1)) / 2);
  }
}
