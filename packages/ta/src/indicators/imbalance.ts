import type { TimedBar } from "../candle";

export type ImbalanceType = "Bullish" | "Bearish";

/** A price gap between bar t−2 and bar t that is not yet filled. */
export type Imbalance = {
  /** Open time of the first bar of the gap. */
  timestamp: number;
  high: number;
  low: number;
  type: ImbalanceType;
};

/** Gaps smaller than this percentage of their low are ignored. */
const MIN_IMBALANCE_PERCENT = 0.8;

function measurePercent(prevPrice: number, price: number): number {
  return ((price - prevPrice) * 100) / prevPrice;
}

/**
 * Open price imbalances (fair value gaps) of the last bars. An imbalance is
 * removed once a later bar fills it; at most `maxImbalances` are kept.
 */
export class ImbalanceIndicator {
  private readonly windowSize = 2;
  private readonly maxImbalances: number;
  private readonly priceHistory: TimedBar[] = [];
  private imbalances: Imbalance[] = [];

  constructor(maxImbalances: number = 10) {
    this.maxImbalances = maxImbalances;
  }

  getImbalances(): Imbalance[] {
    return this.imbalances;
  }

  next(input: TimedBar): void {
    const candle1 = this.priceHistory[0];
    if (this.priceHistory.length < this.windowSize || candle1 === undefined) {
      this.priceHistory.push(input);
      return;
    }

    let imbalance: Imbalance | undefined = undefined;

    if (candle1.low > input.high) {
      imbalance = {
        timestamp: candle1.timestamp,
        high: candle1.low,
        low: input.high,
        type: "Bullish",
      };
    } else if (candle1.high < input.low) {
      imbalance = {
        timestamp: candle1.timestamp,
        high: input.low,
        low: candle1.high,
        type: "Bearish",
      };
    }

    this.priceHistory.push(input);
    if (this.priceHistory.length > this.windowSize) {
      this.priceHistory.shift();
    }

    this.imbalances = this.imbalances.filter((item) =>
      item.type === "Bearish" ? item.low < input.low : item.high > input.high
    );

    if (!imbalance) {
      return;
    }

    if (measurePercent(imbalance.low, imbalance.high) < MIN_IMBALANCE_PERCENT) {
      return;
    }

    this.imbalances.push(imbalance);
    if (this.imbalances.length > this.maxImbalances) {
      this.imbalances.shift();
    }
  }
}
