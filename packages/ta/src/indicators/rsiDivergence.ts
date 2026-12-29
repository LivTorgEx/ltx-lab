import { SeriesRsi } from "./rollingWindow";

/** A confirmed RSI pivot, `barsBack` bars before the bar that reports it. */
export type RsiDivergencePivot = {
  /** RSI at the pivot. */
  value: number;
  barsBack: number;
  /** The previous pivot of the same kind, counted back from the same bar. */
  previous: { value: number; barsBack: number } | undefined;
  /** Regular divergence: price and RSI move apart (bullish / bearish). */
  regular: boolean;
  /** Hidden divergence: the continuation pattern. */
  hidden: boolean;
};

export type RsiDivergenceOutput = {
  rsi: number | undefined;
  /** Pivot low: regular = bullish, hidden = hidden bullish. */
  low: RsiDivergencePivot | undefined;
  /** Pivot high: regular = bearish, hidden = hidden bearish. */
  high: RsiDivergencePivot | undefined;
};

export type RsiDivergenceOptions = {
  rsiLength: number;
  /** "Pivot lookback right". */
  lookbackRight: number;
  /** "Pivot lookback left". */
  lookbackLeft: number;
  /** "Max of lookback range". */
  rangeUpper: number;
  /** "Min of lookback range". */
  rangeLower: number;
};

type PivotRecord = { bar: number; value: number; price: number };

/**
 * RSI divergence indicator (TradingView built-in): RSI pivots over the
 * left and right lookbacks are compared with the previous pivot of the same
 * kind found `rangeLower` to `rangeUpper` bars earlier. Bullish: price makes
 * a lower low while RSI makes a higher low; hidden bullish the reverse;
 * bearish and hidden bearish the same on highs.
 */
export class RsiDivergence {
  private readonly options: RsiDivergenceOptions;
  private readonly rsi: SeriesRsi;
  private readonly values: (number | undefined)[] = [];
  private readonly highs: number[] = [];
  private readonly lows: number[] = [];
  private lastLow: PivotRecord | undefined;
  private lastHigh: PivotRecord | undefined;
  private index = -1;

  constructor(options: RsiDivergenceOptions) {
    this.options = options;
    this.rsi = new SeriesRsi(options.rsiLength);
  }

  next(source: number, high: number, low: number): RsiDivergenceOutput {
    this.index += 1;
    const { lookbackLeft, lookbackRight } = this.options;
    const rsi = this.rsi.next(source);
    const keep = lookbackLeft + lookbackRight + 1;
    this.values.unshift(rsi);
    this.highs.unshift(high);
    this.lows.unshift(low);
    this.values.length = Math.min(this.values.length, keep);
    this.highs.length = Math.min(this.highs.length, keep);
    this.lows.length = Math.min(this.lows.length, keep);
    const lowPivot = this.pivot(-1);
    const highPivot = this.pivot(1);
    const lowResult = this.compare(lowPivot, this.lastLow, this.lows, -1);
    const highResult = this.compare(highPivot, this.lastHigh, this.highs, 1);
    if (lowResult !== undefined) {
      this.lastLow = lowResult.record;
    }
    if (highResult !== undefined) {
      this.lastHigh = highResult.record;
    }
    return { rsi, low: lowResult?.pivot, high: highResult?.pivot };
  }

  private pivot(direction: 1 | -1): number | undefined {
    const { lookbackLeft, lookbackRight } = this.options;
    if (this.values.length < lookbackLeft + lookbackRight + 1) {
      return undefined;
    }
    const candidate = this.values[lookbackRight];
    if (candidate === undefined) {
      return undefined;
    }
    for (let offset = 0; offset < this.values.length; offset += 1) {
      const value = this.values[offset];
      if (
        offset !== lookbackRight &&
        (value === undefined || direction * (value - candidate) >= 0)
      ) {
        return undefined;
      }
    }
    return candidate;
  }

  private compare(
    value: number | undefined,
    previous: PivotRecord | undefined,
    prices: readonly number[],
    direction: 1 | -1
  ): { pivot: RsiDivergencePivot; record: PivotRecord } | undefined {
    const { lookbackRight, rangeLower, rangeUpper } = this.options;
    const price = prices[lookbackRight];
    if (value === undefined || price === undefined) {
      return undefined;
    }
    // `ta.barssince(found[1])`: bars since the bar after the previous pivot.
    const bars =
      previous === undefined ? undefined : this.index - previous.bar - 1;
    const inRange =
      bars !== undefined && rangeLower <= bars && bars <= rangeUpper;
    let regular = false;
    let hidden = false;
    if (previous !== undefined) {
      // Lows (direction −1): bullish = lower price low and higher RSI low.
      const priceFurther = direction * (price - previous.price) > 0;
      const priceBack = direction * (price - previous.price) < 0;
      const rsiFurther = direction * (value - previous.value) > 0;
      const rsiBack = direction * (value - previous.value) < 0;
      regular = inRange && priceFurther && rsiBack;
      hidden = inRange && priceBack && rsiFurther;
    }
    return {
      pivot: {
        value,
        barsBack: lookbackRight,
        previous:
          previous === undefined
            ? undefined
            : {
                value: previous.value,
                barsBack: this.index - previous.bar + lookbackRight,
              },
        regular,
        hidden,
      },
      record: { bar: this.index, value, price },
    };
  }
}
