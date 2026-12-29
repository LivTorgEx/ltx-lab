import { RollingWindow, SeriesChange, SeriesEma } from "./rollingWindow";

/** EMA length of the up and down deviations (fixed at 14). */
const DEVIATION_EMA_LENGTH = 14;

/**
 * Relative volatility index: 100 × up / (up + down), where up is the EMA14
 * of the `length`-bar standard deviation on bars that did not close lower
 * (0 otherwise) and down the EMA14 of it on bars that did not close higher.
 * A bar without a previous close counts on both sides.
 */
export class RelativeVolatilityIndex {
  private readonly window: RollingWindow;
  private readonly change = new SeriesChange(1);
  private readonly up = new SeriesEma(DEVIATION_EMA_LENGTH);
  private readonly down = new SeriesEma(DEVIATION_EMA_LENGTH);

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(value: number): number | undefined {
    this.window.push(value);
    const stdev = this.window.stdev();
    const change = this.change.next(value);
    const up = this.up.next(change !== undefined && change <= 0 ? 0 : stdev);
    const down = this.down.next(change !== undefined && change > 0 ? 0 : stdev);
    if (up === undefined || down === undefined || up + down === 0) {
      return undefined;
    }
    return (100 * up) / (up + down);
  }
}
