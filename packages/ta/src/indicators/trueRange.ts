import type { PriceBar } from "../candle";

/**
 * The range of a bar is simply high − low. The true range extends it to the
 * previous close when that close was outside the bar's range:
 *
 * TR = max(high − low, |high − close_prev|, |low − close_prev|)
 *
 * The first bar has no previous close, so its TR is high − low. A plain
 * number input gives |input − previous input| (0 for the first input).
 */
export class TrueRange {
  private prevClose: number | undefined;

  private nextDistance(input: number | PriceBar): number {
    if (typeof input === "number") {
      return this.prevClose ? Math.abs(input - this.prevClose) : 0;
    }

    if (this.prevClose === undefined) {
      return input.high - input.low;
    }

    return Math.max(
      input.high - input.low,
      Math.abs(input.high - this.prevClose),
      Math.abs(input.low - this.prevClose)
    );
  }

  next(input: number | PriceBar): number {
    const distance = this.nextDistance(input);

    this.prevClose = typeof input === "number" ? input : input.close;

    return distance;
  }
}
