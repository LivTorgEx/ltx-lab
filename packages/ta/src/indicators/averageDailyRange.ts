import type { HighBar, LowBar } from "../candle";
import { RollingWindow } from "./rollingWindow";

/** Average daily range: SMA of high − low over `length` bars. */
export class AverageDailyRange {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(bar: HighBar & LowBar): number | undefined {
    this.window.push(bar.high - bar.low);
    return this.window.mean();
  }
}
