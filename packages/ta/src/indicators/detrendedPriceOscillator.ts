import { RollingWindow } from "./rollingWindow";

/**
 * Detrended price oscillator over `period` bars with barsBack =
 * floor(period / 2) + 1:
 *
 * - not centered: close − SMA[barsBack];
 * - centered: close[barsBack] − SMA, which the chart draws `barsBack` bars
 *   to the left.
 */
export class DetrendedPriceOscillator {
  readonly barsBack: number;
  private readonly centered: boolean;
  private readonly window: RollingWindow;
  private readonly closes: RollingWindow;
  private readonly averages: (number | undefined)[] = [];

  constructor(period: number, centered: boolean) {
    this.barsBack = Math.floor(period / 2) + 1;
    this.centered = centered;
    this.window = new RollingWindow(period);
    this.closes = new RollingWindow(this.barsBack + 1);
  }

  next(close: number): number | undefined {
    this.window.push(close);
    this.closes.push(close);
    const average = this.window.mean();
    this.averages.unshift(average);
    if (this.averages.length > this.barsBack + 1) {
      this.averages.pop();
    }
    if (this.centered) {
      const past = this.closes.full ? this.closes.at(this.barsBack) : undefined;
      return past === undefined || average === undefined
        ? undefined
        : past - average;
    }
    const pastAverage = this.averages[this.barsBack];
    return pastAverage === undefined ? undefined : close - pastAverage;
  }
}
