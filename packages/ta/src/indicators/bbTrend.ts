import { RollingWindow } from "./rollingWindow";

/**
 * BBTrend: 100 × (|short lower − long lower| − |short upper − long upper|) /
 * short middle, for Bollinger Bands of the close over the short and the long
 * length with the same multiplier.
 */
export class BbTrend {
  private readonly short: RollingWindow;
  private readonly long: RollingWindow;
  private readonly multiplier: number;

  constructor(shortLength: number, longLength: number, multiplier: number) {
    this.short = new RollingWindow(shortLength);
    this.long = new RollingWindow(longLength);
    this.multiplier = multiplier;
  }

  next(close: number): number | undefined {
    this.short.push(close);
    this.long.push(close);
    const shortMiddle = this.short.mean();
    const shortDev = this.short.stdev();
    const longMiddle = this.long.mean();
    const longDev = this.long.stdev();
    if (
      shortMiddle === undefined ||
      shortDev === undefined ||
      longMiddle === undefined ||
      longDev === undefined ||
      shortMiddle === 0
    ) {
      return undefined;
    }
    const k = this.multiplier;
    const lowerGap = Math.abs(
      shortMiddle - k * shortDev - (longMiddle - k * longDev)
    );
    const upperGap = Math.abs(
      shortMiddle + k * shortDev - (longMiddle + k * longDev)
    );
    return (100 * (lowerGap - upperGap)) / shortMiddle;
  }
}
