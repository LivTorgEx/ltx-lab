import type { KLineData } from "klinecharts";

import { toHeikinAshi } from "../display/heikinAshi";

// The chart data while a Simulation forecast is in it: the real bars, then the forecast
// candles (`forecast: true`), always as the list's suffix. Older pages are only ever
// prepended, so the real part keeps its indexes.

/** The number of real bars in `list`: the index of its first forecast candle. */
export function realBarCount(
  list: readonly Pick<KLineData, "forecast">[]
): number {
  const last = list[list.length - 1];
  if (last === undefined || last.forecast !== true) {
    return list.length;
  }
  let low = 0;
  let high = list.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (list[middle]?.forecast === true) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/** The newest real bar of `list`; `undefined` without one. */
export function lastRealBar<T extends Pick<KLineData, "forecast">>(
  list: readonly T[]
): T | undefined {
  return list[realBarCount(list) - 1];
}

/**
 * The bar a legend shows without a crosshair: `null` (the last bar) without forecast candles,
 * else the newest real bar's index.
 */
export function restIndex(
  list: readonly Pick<KLineData, "forecast">[]
): number | null {
  const real = realBarCount(list);
  return real === list.length ? null : real - 1;
}

/** The open time of the first forecast candle in `list`; `null` without one. */
export function forecastStart(
  list: readonly Pick<KLineData, "forecast" | "timestamp">[]
): number | null {
  return list[realBarCount(list)]?.timestamp ?? null;
}

/**
 * `held` with the live bar `bar`, by klinecharts' own rules for one bar: a bar with the time of
 * the last one replaces it, a newer one is added, an older one is dropped.
 */
export function withHeldBar(
  held: readonly KLineData[],
  bar: KLineData
): KLineData[] {
  const last = held[held.length - 1];
  if (last === undefined || bar.timestamp > last.timestamp) {
    return [...held, bar];
  }
  if (bar.timestamp === last.timestamp) {
    return [...held.slice(0, -1), bar];
  }
  return [...held];
}

/** `bars` as the chart draws them after `prefix`: Heikin Ashi continues its chain. */
function drawnAfter(
  prefix: readonly KLineData[],
  bars: readonly KLineData[],
  heikinAshi: boolean
): KLineData[] {
  return heikinAshi ? toHeikinAshi(bars, prefix[prefix.length - 1]) : [...bars];
}

/** The chart list once the forecast leaves, and how many bars of the real part it keeps. */
export type RestoredBars = {
  /** The real bars, then the held live bars as the chart draws them. */
  list: KLineData[];
  /** The bars of `prefix` that stay as they are: the bars at the same indexes in both lists. */
  kept: number;
};

/**
 * The real part `prefix` followed by the live bars `held` (real prices) held out while the
 * forecast was in the data, as the chart would hold them had they never been held: a held bar
 * at the time of the last real bar replaces it, and older ones are dropped, as klinecharts
 * treats one bar. With Heikin Ashi the held bars continue the chain.
 */
export function restoredBars(
  prefix: readonly KLineData[],
  held: readonly KLineData[],
  heikinAshi: boolean
): RestoredBars {
  const last = prefix[prefix.length - 1];
  const newer =
    last === undefined
      ? held
      : held.filter(({ timestamp }) => timestamp >= last.timestamp);
  const first = newer[0];
  const kept =
    last !== undefined &&
    first !== undefined &&
    first.timestamp === last.timestamp
      ? prefix.length - 1
      : prefix.length;
  const base = kept === prefix.length ? prefix : prefix.slice(0, kept);
  return { list: [...base, ...drawnAfter(base, newer, heikinAshi)], kept };
}

/** The forecast candles `bars` as the chart draws them after the real part `prefix`. */
export function forecastDataList(
  prefix: readonly KLineData[],
  bars: readonly KLineData[],
  heikinAshi: boolean
): KLineData[] {
  return drawnAfter(prefix, bars, heikinAshi);
}
