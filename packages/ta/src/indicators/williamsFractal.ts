import type { HighBar, LowBar } from "../candle";

export type WilliamsFractalOutput = {
  /** The bar `periods` bars back is an up fractal. */
  up: boolean;
  /** The bar `periods` bars back is a down fractal. */
  down: boolean;
};

/**
 * Williams fractal (TradingView ta library `williamsFractal`): the bar
 * `periods` bars back is an up fractal when its high is above the `periods`
 * highs after it and above the `periods` highs before it, where up to four
 * equal highs directly before it are skipped. Down fractals mirror it on the
 * lows. Comparisons with missing bars are false.
 */
export class WilliamsFractal {
  private readonly periods: number;
  private readonly highs: number[] = [];
  private readonly lows: number[] = [];

  constructor(periods: number) {
    this.periods = Math.max(1, Math.floor(periods));
  }

  next(bar: HighBar & LowBar): WilliamsFractalOutput {
    this.highs.unshift(bar.high);
    this.lows.unshift(bar.low);
    const keep = 2 * this.periods + 5;
    this.highs.length = Math.min(this.highs.length, keep);
    this.lows.length = Math.min(this.lows.length, keep);
    return {
      up: fractal(this.highs, this.periods, 1),
      down: fractal(this.lows, this.periods, -1),
    };
  }
}

/** Pine's `flag(source, n, direction)` on a newest-first series. */
function fractal(
  newestFirst: readonly number[],
  n: number,
  direction: 1 | -1
): boolean {
  const at = (offset: number) => {
    const value = newestFirst[offset];
    return value === undefined ? undefined : value * direction;
  };
  const center = at(n);
  if (center === undefined) {
    return false;
  }
  const below = (offset: number) => {
    const value = at(offset);
    return value !== undefined && value < center;
  };
  const notAbove = (offset: number) => {
    const value = at(offset);
    return value !== undefined && value <= center;
  };
  let after = true;
  const before = [true, true, true, true, true];
  for (let i = 1; i <= n; i += 1) {
    after = after && below(n - i);
    for (let skip = 0; skip < before.length; skip += 1) {
      let equalRun = true;
      for (let k = 1; k <= skip; k += 1) {
        equalRun = equalRun && notAbove(n + k);
      }
      before[skip] = (before[skip] ?? false) && equalRun && below(n + i + skip);
    }
  }
  return after && before.some((flag) => flag);
}
