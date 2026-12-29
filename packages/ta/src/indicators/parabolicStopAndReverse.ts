import type { PriceBar } from "../candle";

/**
 * Parabolic stop and reverse.
 *
 * Feed the first bar to `initializeWithCandle` and every later bar to `next`.
 * Both return the SAR of that bar. `uptrend`, `extremePrice` and `nextSar`
 * describe the state after the last bar.
 */
export class ParabolicStopAndReverse {
  private readonly start: number;
  private readonly afStep: number;
  private readonly maxAf: number;
  private af: number;
  private isUptrend = true;
  private sar = 0.0;
  private ep = 0.0;

  /**
   * @param start initial acceleration factor (also used after a reversal)
   * @param increment acceleration step on every new extreme point
   * @param maximum cap of the acceleration factor
   */
  constructor(start: number, increment: number, maximum: number) {
    this.start = start;
    this.af = start;
    this.afStep = increment;
    this.maxAf = maximum;
  }

  /** `true` while the SAR trails below the price (long side). */
  get uptrend(): boolean {
    return this.isUptrend;
  }

  /** Highest high of an uptrend or lowest low of a downtrend. */
  get extremePrice(): number {
    return this.ep;
  }

  /** Current acceleration factor. */
  get accelerationFactor(): number {
    return this.af;
  }

  /** SAR projected for the next bar before that bar is known. */
  get nextSar(): number {
    return this.sar + this.af * (this.ep - this.sar);
  }

  initializeWithCandle(input: PriceBar): number {
    // Uptrend when the close is above the midpoint of the bar range.
    this.isUptrend = input.close > (input.high + input.low) / 2.0;

    if (this.isUptrend) {
      this.sar = input.low;
      this.ep = input.high;
    } else {
      this.sar = input.high;
      this.ep = input.low;
    }

    return this.sar;
  }

  next(input: PriceBar): number {
    if (this.isUptrend) {
      this.sar = this.sar + this.af * (this.ep - this.sar);

      if (input.high > this.ep) {
        this.ep = input.high;
        this.af = Math.min(this.af + this.afStep, this.maxAf);
      }

      // The price breaks below the SAR: switch to a downtrend.
      if (input.low < this.sar) {
        this.isUptrend = false;
        this.sar = this.ep;
        this.af = this.start;
        this.ep = input.low;
      } else {
        this.sar = Math.min(this.sar, input.low);
      }
    } else {
      this.sar = this.sar + this.af * (this.ep - this.sar);

      if (input.low < this.ep) {
        this.ep = input.low;
        this.af = Math.min(this.af + this.afStep, this.maxAf);
      }

      // The price breaks above the SAR: switch to an uptrend.
      if (input.high > this.sar) {
        this.isUptrend = true;
        this.sar = this.ep;
        this.af = this.start;
        this.ep = input.high;
      } else {
        this.sar = Math.max(this.sar, input.high);
      }
    }

    return this.sar;
  }
}
