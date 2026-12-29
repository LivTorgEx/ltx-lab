import { RollingWindow, pearsonCorrelation } from "./rollingWindow";

/**
 * Trend strength index: the correlation of the close with the bar index over
 * `length` bars (`ta.correlation(close, bar_index, length)`).
 */
export class TrendStrengthIndex {
  private readonly window: RollingWindow;
  private readonly times: number[];

  constructor(length: number) {
    this.window = new RollingWindow(length);
    this.times = Array.from(
      { length: this.window.length },
      (_, index) => index
    );
  }

  next(close: number): number | undefined {
    this.window.push(close);
    if (!this.window.full) {
      return undefined;
    }
    return pearsonCorrelation([...this.window.toArray()].reverse(), this.times);
  }
}
