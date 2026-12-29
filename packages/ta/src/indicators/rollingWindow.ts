/**
 * The last `length` values of a series, newest first, with the window
 * statistics TradingView's built-in indicators use. A statistic over a window
 * that is not full yet is `undefined` (Pine `na`), as `ta.sma`, `ta.stdev`,
 * `ta.highest` and their siblings return.
 */
export class RollingWindow {
  readonly length: number;
  private readonly values: number[] = [];

  constructor(length: number) {
    this.length = Math.max(1, Math.floor(length));
  }

  push(value: number): void {
    this.values.unshift(value);
    if (this.values.length > this.length) {
      this.values.pop();
    }
  }

  get full(): boolean {
    return this.values.length === this.length;
  }

  get size(): number {
    return this.values.length;
  }

  /** Value `offset` bars back (0 = newest). */
  at(offset: number): number | undefined {
    return this.values[offset];
  }

  /** Values newest first. */
  toArray(): readonly number[] {
    return this.values;
  }

  /** `math.sum(x, length)`. */
  sum(): number | undefined {
    if (!this.full) {
      return undefined;
    }
    let total = 0;
    for (const value of this.values) {
      total += value;
    }
    return total;
  }

  /** `ta.sma(x, length)`. */
  mean(): number | undefined {
    const total = this.sum();
    return total === undefined ? undefined : total / this.length;
  }

  /** `ta.stdev(x, length)`: population (biased) standard deviation. */
  stdev(): number | undefined {
    const mean = this.mean();
    if (mean === undefined) {
      return undefined;
    }
    let squares = 0;
    for (const value of this.values) {
      squares += (value - mean) * (value - mean);
    }
    return Math.sqrt(squares / this.length);
  }

  /** `ta.dev(x, length)`: mean absolute deviation from the mean. */
  meanDeviation(): number | undefined {
    const mean = this.mean();
    if (mean === undefined) {
      return undefined;
    }
    let total = 0;
    for (const value of this.values) {
      total += Math.abs(value - mean);
    }
    return total / this.length;
  }

  /** `ta.highest(x, length)`. */
  highest(): number | undefined {
    const offset = this.highestOffset();
    return offset === undefined ? undefined : this.values[offset];
  }

  /** `ta.lowest(x, length)`. */
  lowest(): number | undefined {
    const offset = this.lowestOffset();
    return offset === undefined ? undefined : this.values[offset];
  }

  /**
   * Bars back to the highest value (`-ta.highestbars`). On a tie the newest
   * bar wins.
   */
  highestOffset(): number | undefined {
    if (!this.full) {
      return undefined;
    }
    let best = 0;
    for (let offset = 1; offset < this.values.length; offset += 1) {
      const value = this.values[offset];
      const bestValue = this.values[best];
      if (value !== undefined && bestValue !== undefined && value > bestValue) {
        best = offset;
      }
    }
    return best;
  }

  /** Bars back to the lowest value (`-ta.lowestbars`); the newest wins a tie. */
  lowestOffset(): number | undefined {
    if (!this.full) {
      return undefined;
    }
    let best = 0;
    for (let offset = 1; offset < this.values.length; offset += 1) {
      const value = this.values[offset];
      const bestValue = this.values[best];
      if (value !== undefined && bestValue !== undefined && value < bestValue) {
        best = offset;
      }
    }
    return best;
  }
}

/**
 * Feeds a defined value into a window and returns `true`; an undefined or
 * non-finite value is skipped (`false`). Pine's window functions ignore `na`
 * values, so a series that is `na` during its warm-up starts filling the
 * windows that read it only from its first value.
 */
export function pushDefined(
  window: RollingWindow,
  value: number | undefined
): boolean {
  if (value === undefined || !Number.isFinite(value)) {
    return false;
  }
  window.push(value);
  return true;
}

/** `ta.sma` of a series that may be `na` during its warm-up. */
export class WindowMean {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(value: number | undefined): number | undefined {
    if (!pushDefined(this.window, value)) {
      return undefined;
    }
    return this.window.mean();
  }
}

/** `math.sum` of a series that may be `na` during its warm-up. */
export class WindowSum {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length);
  }

  next(value: number | undefined): number | undefined {
    if (!pushDefined(this.window, value)) {
      return undefined;
    }
    return this.window.sum();
  }
}

/**
 * `ta.ema` as TradingView documents it: alpha = 2 / (length + 1), seeded with
 * the first defined value; `na` inputs are skipped.
 */
export class SeriesEma {
  private readonly alpha: number;
  private current: number | undefined;

  constructor(length: number) {
    this.alpha = 2 / (length + 1);
  }

  next(value: number | undefined): number | undefined {
    if (value === undefined || !Number.isFinite(value)) {
      return this.current;
    }
    this.current =
      this.current === undefined
        ? value
        : this.alpha * value + (1 - this.alpha) * this.current;
    return this.current;
  }
}

/**
 * TradingView's `ewma` (ta library): alpha × x + (1 − alpha) × previous,
 * where the previous value of the first defined input is the input itself.
 */
export class SeriesEwma {
  private readonly alpha: number;
  private current: number | undefined;

  constructor(alpha: number) {
    this.alpha = alpha;
  }

  next(value: number | undefined): number | undefined {
    if (value === undefined || !Number.isFinite(value)) {
      return undefined;
    }
    const previous = this.current ?? value;
    this.current = this.alpha * value + (1 - this.alpha) * previous;
    return this.current;
  }
}

/**
 * `ta.rma` as TradingView documents it: alpha = 1 / length, seeded with the
 * simple average of the first `length` defined values (`na` before).
 */
export class SeriesRma {
  private readonly length: number;
  private readonly seed: RollingWindow;
  private current: number | undefined;

  constructor(length: number) {
    this.length = Math.max(1, length);
    this.seed = new RollingWindow(length);
  }

  next(value: number | undefined): number | undefined {
    if (value === undefined || !Number.isFinite(value)) {
      return this.current;
    }
    if (this.current === undefined) {
      this.seed.push(value);
      this.current = this.seed.mean();
      return this.current;
    }
    this.current = (value + (this.length - 1) * this.current) / this.length;
    return this.current;
  }
}

/** `ta.change(x, length)`: x − x[length]; `na` until `length` values exist. */
export class SeriesChange {
  private readonly window: RollingWindow;

  constructor(length = 1) {
    this.window = new RollingWindow(length + 1);
  }

  next(value: number | undefined): number | undefined {
    if (!pushDefined(this.window, value)) {
      return undefined;
    }
    const oldest = this.window.at(this.window.length - 1);
    return this.window.full && oldest !== undefined && value !== undefined
      ? value - oldest
      : undefined;
  }
}

/** `ta.roc(x, length)`: 100 × (x − x[length]) / x[length]. */
export class SeriesRoc {
  private readonly window: RollingWindow;

  constructor(length: number) {
    this.window = new RollingWindow(length + 1);
  }

  next(value: number | undefined): number | undefined {
    if (!pushDefined(this.window, value)) {
      return undefined;
    }
    const oldest = this.window.at(this.window.length - 1);
    if (!this.window.full || oldest === undefined || value === undefined) {
      return undefined;
    }
    return (100 * (value - oldest)) / oldest;
  }
}

/**
 * `ta.atr(length)`: `ta.rma` of the true range, where the first bar's true
 * range is its high − low (`ta.tr(true)`).
 */
export class SeriesAtr {
  private readonly rma: SeriesRma;
  private prevClose: number | undefined;

  constructor(length: number) {
    this.rma = new SeriesRma(length);
  }

  /** The bar's true range (`ta.tr(true)`), then the ATR. */
  next(bar: { high: number; low: number; close: number }): {
    trueRange: number;
    atr: number | undefined;
  } {
    const trueRange =
      this.prevClose === undefined
        ? bar.high - bar.low
        : Math.max(
            bar.high - bar.low,
            Math.abs(bar.high - this.prevClose),
            Math.abs(bar.low - this.prevClose)
          );
    this.prevClose = bar.close;
    return { trueRange, atr: this.rma.next(trueRange) };
  }
}

/**
 * `ta.rsi(x, length)`: RMA of the gains over RMA of the losses; 100 when
 * there are no losses, 0 when there are no gains.
 */
export class SeriesRsi {
  private readonly change = new SeriesChange(1);
  private readonly gains: SeriesRma;
  private readonly losses: SeriesRma;

  constructor(length: number) {
    this.gains = new SeriesRma(length);
    this.losses = new SeriesRma(length);
  }

  next(value: number | undefined): number | undefined {
    const change = this.change.next(value);
    if (change === undefined) {
      return undefined;
    }
    const gain = this.gains.next(Math.max(change, 0));
    const loss = this.losses.next(Math.max(-change, 0));
    if (gain === undefined || loss === undefined) {
      return undefined;
    }
    if (loss === 0) {
      return 100;
    }
    if (gain === 0) {
      return 0;
    }
    return 100 - 100 / (1 + gain / loss);
  }
}

/**
 * `ta.stoch(source, high, low, length)`: where the source sits between the
 * lowest low and the highest high of the window, in percent. A flat window
 * gives `undefined`.
 */
export class SeriesStoch {
  private readonly highs: RollingWindow;
  private readonly lows: RollingWindow;

  constructor(length: number) {
    this.highs = new RollingWindow(length);
    this.lows = new RollingWindow(length);
  }

  next(
    source: number | undefined,
    high: number | undefined,
    low: number | undefined
  ): number | undefined {
    if (source === undefined || high === undefined || low === undefined) {
      return undefined;
    }
    this.highs.push(high);
    this.lows.push(low);
    const highest = this.highs.highest();
    const lowest = this.lows.lowest();
    if (highest === undefined || lowest === undefined || highest === lowest) {
      return undefined;
    }
    return (100 * (source - lowest)) / (highest - lowest);
  }
}

/**
 * Pearson correlation of two equally long series (`ta.correlation`); a
 * series without variance gives `undefined`.
 */
export function pearsonCorrelation(
  xs: readonly number[],
  ys: readonly number[]
): number | undefined {
  const count = Math.min(xs.length, ys.length);
  if (count === 0) {
    return undefined;
  }
  let meanX = 0;
  let meanY = 0;
  for (let index = 0; index < count; index += 1) {
    meanX += xs[index] ?? 0;
    meanY += ys[index] ?? 0;
  }
  meanX /= count;
  meanY /= count;
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let index = 0; index < count; index += 1) {
    const dx = (xs[index] ?? 0) - meanX;
    const dy = (ys[index] ?? 0) - meanY;
    covariance += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  if (varianceX === 0 || varianceY === 0) {
    return undefined;
  }
  return covariance / Math.sqrt(varianceX * varianceY);
}
