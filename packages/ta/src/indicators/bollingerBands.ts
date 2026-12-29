export type BollingerBandsOutput = {
  /** Mean of the last `period` inputs. */
  average: number;
  /** average + multiplier × standard deviation. */
  upper: number;
  /** average − multiplier × standard deviation. */
  lower: number;
  /** Population standard deviation of the last `period` inputs. */
  deviation: number;
};

/**
 * Bollinger bands over the last `period` inputs: mean ± multiplier × population
 * standard deviation. Before the first full window the statistics cover the
 * inputs seen so far.
 *
 * Mean and variance are updated in O(1) per input with Welford's update,
 * extended to a sliding window (the oldest input leaves as the newest one
 * enters). Every full turn of the window they are recomputed exactly, so
 * rounding errors cannot build up over long series.
 */
export class BollingerBands {
  private readonly period: number;
  private readonly multiplier: number;
  private readonly window: number[];
  private index = 0;
  private count = 0;
  private mean = 0;
  /** Sum of squared deviations from the mean. */
  private m2 = 0;

  constructor(period: number, multiplier: number) {
    this.period = period;
    this.multiplier = multiplier;
    this.window = new Array<number>(period).fill(0);
  }

  next(input: number): BollingerBandsOutput {
    const oldest = this.window[this.index] ?? 0;
    this.window[this.index] = input;
    this.index = this.index + 1 < this.period ? this.index + 1 : 0;

    if (this.count < this.period) {
      this.count += 1;
      const delta = input - this.mean;
      this.mean += delta / this.count;
      this.m2 += delta * (input - this.mean);
    } else if (this.index === 0) {
      this.recompute();
    } else {
      const previousMean = this.mean;
      const delta = input - oldest;
      this.mean += delta / this.period;
      this.m2 += delta * (input - this.mean + oldest - previousMean);
    }
    // Rounding can push a nearly flat window slightly below zero.
    if (this.m2 < 0) {
      this.m2 = 0;
    }

    const deviation = Math.sqrt(this.m2 / this.count);

    return {
      average: this.mean,
      upper: this.mean + deviation * this.multiplier,
      lower: this.mean - deviation * this.multiplier,
      deviation,
    };
  }

  /** Exact two-pass mean and squared deviations of the full window. */
  private recompute(): void {
    let sum = 0;
    for (const value of this.window) {
      sum += value;
    }
    const mean = sum / this.period;

    let m2 = 0;
    for (const value of this.window) {
      m2 += (value - mean) * (value - mean);
    }

    this.mean = mean;
    this.m2 = m2;
  }
}
