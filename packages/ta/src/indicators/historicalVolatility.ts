import { RollingWindow } from "./rollingWindow";

/** Days per year of the annualisation. */
const ANNUAL = 365;

/**
 * Historical volatility: 100 × stdev(ln(close / close[1]), length) ×
 * sqrt(365 / per), where `per` is 1 on intraday and 1-day charts and 7 on
 * longer ones (TradingView's rule).
 */
export class HistoricalVolatility {
  private readonly window: RollingWindow;
  private readonly scale: number;
  private previousClose: number | undefined;

  constructor(length: number, per: number) {
    this.window = new RollingWindow(length);
    this.scale = Math.sqrt(ANNUAL / per);
  }

  /** `per` of a chart interval: 1 up to one day, 7 above. */
  static perOfInterval(intervalMs: number): number {
    return intervalMs <= 86_400_000 ? 1 : 7;
  }

  next(close: number): number | undefined {
    const previous = this.previousClose;
    this.previousClose = close;
    if (previous === undefined || previous <= 0 || close <= 0) {
      return undefined;
    }
    this.window.push(Math.log(close / previous));
    const stdev = this.window.stdev();
    return stdev === undefined ? undefined : 100 * stdev * this.scale;
  }
}
