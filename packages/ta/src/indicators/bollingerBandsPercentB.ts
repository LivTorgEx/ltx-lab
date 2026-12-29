import { RollingWindow } from "./rollingWindow";

/**
 * Bollinger Bands %b: (source − lower) / (upper − lower) for the bands
 * SMA ± multiplier × stdev over `length` bars; bands without width give
 * `undefined`.
 */
export class BollingerBandsPercentB {
  private readonly window: RollingWindow;
  private readonly multiplier: number;

  constructor(length: number, multiplier: number) {
    this.window = new RollingWindow(length);
    this.multiplier = multiplier;
  }

  next(value: number): number | undefined {
    this.window.push(value);
    const basis = this.window.mean();
    const stdev = this.window.stdev();
    if (basis === undefined || stdev === undefined || stdev === 0) {
      return undefined;
    }
    const lower = basis - this.multiplier * stdev;
    return (value - lower) / (2 * this.multiplier * stdev);
  }
}
