import { RollingWindow, WindowSum } from "./rollingWindow";

/**
 * Ulcer index: the root mean square over `length` bars of the percent
 * drawdown from the highest source of the last `length` bars.
 */
export class UlcerIndex {
  private readonly length: number;
  private readonly window: RollingWindow;
  private readonly squares: WindowSum;

  constructor(length: number) {
    this.length = Math.max(1, length);
    this.window = new RollingWindow(this.length);
    this.squares = new WindowSum(this.length);
  }

  next(value: number): number | undefined {
    this.window.push(value);
    const highest = this.window.highest();
    const drawdown =
      highest === undefined || highest === 0
        ? undefined
        : (100 * (value - highest)) / highest;
    const sum = this.squares.next(
      drawdown === undefined ? undefined : drawdown * drawdown
    );
    return sum === undefined ? undefined : Math.sqrt(sum / this.length);
  }
}
