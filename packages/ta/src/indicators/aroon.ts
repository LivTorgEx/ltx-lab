import type { HighBar, LowBar } from "../candle";
import { RollingWindow } from "./rollingWindow";

export type AroonOutput = {
  up: number | undefined;
  down: number | undefined;
};

/**
 * Aroon: how recently the window of `length + 1` bars made its high (up) and
 * its low (down), 100 × (length − bars since) / length.
 */
export class Aroon {
  private readonly length: number;
  private readonly highs: RollingWindow;
  private readonly lows: RollingWindow;

  constructor(length: number) {
    this.length = Math.max(1, length);
    this.highs = new RollingWindow(this.length + 1);
    this.lows = new RollingWindow(this.length + 1);
  }

  next(bar: HighBar & LowBar): AroonOutput {
    this.highs.push(bar.high);
    this.lows.push(bar.low);
    const sinceHigh = this.highs.highestOffset();
    const sinceLow = this.lows.lowestOffset();
    return {
      up:
        sinceHigh === undefined
          ? undefined
          : (100 * (this.length - sinceHigh)) / this.length,
      down:
        sinceLow === undefined
          ? undefined
          : (100 * (this.length - sinceLow)) / this.length,
    };
  }
}
