import type { SourceBar } from "./priceSource";

export type BollingerBarsOutput = {
  /** The full-range bar: high to low. */
  high: number;
  low: number;
  /** The body: open to close, rising when close > open. */
  open: number;
  close: number;
  rising: boolean;
};

/**
 * Bollinger Bars repaint each candle as a high-to-low range bar with the
 * open-to-close body on top, the body rising when close > open (falling
 * otherwise).
 */
export class BollingerBars {
  next(bar: SourceBar): BollingerBarsOutput {
    return {
      high: bar.high,
      low: bar.low,
      open: bar.open,
      close: bar.close,
      rising: bar.close > bar.open,
    };
  }
}
