import { RollingWindow } from "./rollingWindow";

export type WoodiesCciTrend = "up" | "down";

export type WoodiesCciOutput = {
  turbo: number | undefined;
  cci: number | undefined;
  /**
   * Histogram colour side: up when the five previous CCI values were all
   * above 0, down when all below 0, otherwise up for a CCI below 0 and down
   * for one at or above 0 (TradingView's rule).
   */
  trend: WoodiesCciTrend;
};

/** CCI constant of `ta.cci`. */
const CCI_CONSTANT = 0.015;
/** Previous CCI values the histogram colour reads. */
const TREND_BARS = 5;

class CloseCci {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  /** `ta.cci(close, length)`: (x − SMA) / (0.015 × mean deviation). */
  next(close: number): number | undefined {
    this.window.push(close);
    const mean = this.window.mean();
    const deviation = this.window.meanDeviation();
    if (mean === undefined || deviation === undefined || deviation === 0) {
      return undefined;
    }
    return (close - mean) / (CCI_CONSTANT * deviation);
  }
}

/** Woodies CCI: the CCI turbo and CCI 14 of the close with the trend histogram. */
export class WoodiesCci {
  private readonly turbo: CloseCci;
  private readonly cci: CloseCci;
  private readonly previous: (number | undefined)[] = [];

  constructor(turboLength: number, cciLength: number) {
    this.turbo = new CloseCci(turboLength);
    this.cci = new CloseCci(cciLength);
  }

  next(close: number): WoodiesCciOutput {
    const turbo = this.turbo.next(close);
    const cci = this.cci.next(close);
    const lastFive = this.previous.slice(0, TREND_BARS);
    const full = lastFive.length === TREND_BARS;
    const allUp =
      full && lastFive.every((value) => value !== undefined && value > 0);
    const allDown =
      full && lastFive.every((value) => value !== undefined && value < 0);
    const trend: WoodiesCciTrend = allUp
      ? "up"
      : allDown
        ? "down"
        : cci !== undefined && cci < 0
          ? "up"
          : "down";
    this.previous.unshift(cci);
    if (this.previous.length > TREND_BARS) {
      this.previous.pop();
    }
    return { turbo, cci, trend };
  }
}
