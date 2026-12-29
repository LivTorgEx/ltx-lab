import type { Indicator, KLineData, VisibleRange } from "klinecharts";

import type { ChartComparePriceSource } from "../types/client/chart";

/** The bar fields the main series of a compare reads. */
export type CompareMainBar = Pick<
  KLineData,
  "timestamp" | "close" | "forecast"
>;

/** The bar fields a compared symbol's series reads (its price source). */
export type CompareBar = Pick<
  KLineData,
  "timestamp" | "open" | "high" | "low" | "close"
>;

/** How the series of a compared symbol is computed. */
export type CompareSeriesOptions = {
  /** The bar value the series draws. */
  source: ChartComparePriceSource;
  /**
   * Rebased onto the main price at the base bar (Same % scale), so the main percent axis
   * reads the compare's own change; else the compare's own prices (New price scale, New pane).
   */
  rebase: boolean;
};

/** The compare symbol at one main bar. */
export type CompareValue = {
  /**
   * The value drawn: the rebased price (Same % scale) or the compare's own price. `null`
   * before the compare's first bar, and for a rebased series without a base bar.
   */
  value: number | null;
  /** The compare price at the main bar (the last one at or before it); `null` before its first bar. */
  price: number | null;
  /** The change in percent since the base bar; `null` without a base bar. */
  percent: number | null;
};

/**
 * Where the compare series is rebased: the visible main bars, by time. `from` is the bar the
 * percent axis is based on (klinecharts uses the close at the visible range's `from`), `to`
 * the last visible bar (inclusive).
 */
export type CompareBase = {
  from: number;
  to: number;
};

/** The main bars a compare reads: the loaded span (for the compare requests) and the base. */
export type CompareRange = CompareBase & {
  /** Time of the first loaded main bar. */
  first: number;
  /** Time of the last loaded main bar. */
  last: number;
};

function validPrice(price: number): boolean {
  return Number.isFinite(price) && price > 0;
}

/** The value of `bar` a series on `source` draws. */
export function comparePrice(
  bar: CompareBar,
  source: ChartComparePriceSource
): number {
  switch (source) {
    case "open":
      return bar.open;
    case "high":
      return bar.high;
    case "low":
      return bar.low;
    case "close":
      return bar.close;
  }
}

/**
 * The compare price on `source` at each main bar: joined by exact time, forward-filled from
 * the last compare bar at or before the main bar, and `null` before the compare's first bar.
 * Compare bars without a positive price are skipped, and a forecast candle has no compare
 * price. Both lists are in ascending time.
 */
export function joinComparePrices(
  main: readonly CompareMainBar[],
  compare: readonly CompareBar[],
  source: ChartComparePriceSource
): (number | null)[] {
  const prices: (number | null)[] = [];
  let next = 0;
  let last: number | null = null;
  for (const bar of main) {
    if (bar.forecast === true) {
      prices.push(null);
      continue;
    }
    let item = compare[next];
    while (item !== undefined && item.timestamp <= bar.timestamp) {
      const price = comparePrice(item, source);
      if (validPrice(price)) {
        last = price;
      }
      next += 1;
      item = compare[next];
    }
    prices.push(last);
  }
  return prices;
}

/**
 * The base bar: the first main bar in `[base.from, base.to]` where the main close is finite
 * and the compare has a price. `null` when the visible bars have no compare data.
 */
export function compareBaseIndex(
  main: readonly CompareMainBar[],
  prices: readonly (number | null)[],
  base: CompareBase
): number | null {
  for (let index = 0; index < main.length; index += 1) {
    const bar = main[index];
    if (bar === undefined || bar.timestamp > base.to) {
      return null;
    }
    const price = prices[index];
    if (
      bar.timestamp >= base.from &&
      Number.isFinite(bar.close) &&
      price !== null &&
      price !== undefined
    ) {
      return index;
    }
  }
  return null;
}

/**
 * The compare series over the main bars. Rebased at the base bar k (Same % scale):
 * `value_i = mainClose_k × price_i / price_k`, so with k at the percent axis base both series
 * read 0 % there and a symbol listed later starts on the main line at its first visible bar;
 * without a base bar every value is `null`. Not rebased: `value_i = price_i`. `percent` is
 * the change since the base bar in both cases.
 */
export function compareSeries(
  main: readonly CompareMainBar[],
  compare: readonly CompareBar[],
  base: CompareBase | null,
  { source, rebase }: CompareSeriesOptions
): CompareValue[] {
  const prices = joinComparePrices(main, compare, source);
  const baseIndex = base === null ? null : compareBaseIndex(main, prices, base);
  const baseBar = baseIndex === null ? undefined : main[baseIndex];
  const basePrice = baseIndex === null ? null : (prices[baseIndex] ?? null);
  return prices.map((price) => {
    const percent =
      basePrice === null || price === null
        ? null
        : (price / basePrice - 1) * 100;
    if (!rebase) {
      return { value: price, price, percent };
    }
    return {
      value:
        baseBar === undefined || basePrice === null || price === null
          ? null
          : (baseBar.close * price) / basePrice,
      price,
      percent,
    };
  });
}

/**
 * Whether the visible main bars have compare data, the same rule as `compareBaseIndex`: the
 * compare's first bar with a positive price on `source` is at or before the last visible bar.
 */
export function compareInRange(
  compare: readonly CompareBar[],
  base: CompareBase,
  source: ChartComparePriceSource
): boolean {
  const first = compare.find((bar) => validPrice(comparePrice(bar, source)));
  return first !== undefined && first.timestamp <= base.to;
}

/**
 * The base the chart passes in the compare indicator's `calcParams` (`[from, to]`), or `null`
 * when they are not two finite times.
 */
export function compareBaseFromParams(
  params: Indicator["calcParams"]
): CompareBase | null {
  const [from, to] = params;
  if (
    typeof from !== "number" ||
    typeof to !== "number" ||
    !Number.isFinite(from) ||
    !Number.isFinite(to)
  ) {
    return null;
  }
  return { from, to };
}

/**
 * The compare range of the chart's first `count` bars (the real ones while forecast candles
 * follow them): the loaded span and the visible base (`from` is the percent axis base bar,
 * `to` the last visible bar). `null` without bars.
 */
export function compareRange(
  visible: Pick<VisibleRange, "from" | "to">,
  bars: readonly Pick<KLineData, "timestamp">[],
  count: number = bars.length
): CompareRange | null {
  const first = bars[0];
  const last = bars[count - 1];
  if (first === undefined || last === undefined) {
    return null;
  }
  const fromIndex = Math.min(Math.max(visible.from, 0), count - 1);
  const toIndex = Math.min(Math.max(visible.to - 1, fromIndex), count - 1);
  const from = bars[fromIndex];
  const to = bars[toIndex];
  if (from === undefined || to === undefined) {
    return null;
  }
  return {
    first: first.timestamp,
    last: last.timestamp,
    from: from.timestamp,
    to: to.timestamp,
  };
}

export function sameCompareRange(
  a: CompareRange | null,
  b: CompareRange | null
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.first === b.first &&
    a.last === b.last &&
    a.from === b.from &&
    a.to === b.to
  );
}
