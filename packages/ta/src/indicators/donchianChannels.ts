import type { HighBar, LowBar } from "../candle";
import { RollingWindow } from "./rollingWindow";

export type DonchianChannelsOutput = {
  upper: number | undefined;
  lower: number | undefined;
  basis: number | undefined;
};

/** Donchian channels: highest high, lowest low and their average over `length` bars. */
export class DonchianChannels {
  private readonly highs: RollingWindow;
  private readonly lows: RollingWindow;

  constructor(length: number) {
    this.highs = new RollingWindow(length);
    this.lows = new RollingWindow(length);
  }

  next(bar: HighBar & LowBar): DonchianChannelsOutput {
    this.highs.push(bar.high);
    this.lows.push(bar.low);
    const upper = this.highs.highest();
    const lower = this.lows.lowest();
    return {
      upper,
      lower,
      basis:
        upper === undefined || lower === undefined
          ? undefined
          : (upper + lower) / 2,
    };
  }
}
