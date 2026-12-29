// Bar replay start point "Select the first available day": pages back through the
// symbol's day bars until a short page; the day of the oldest bar is the start.

import type { KLineData } from "klinecharts";

import { SOURCE_BARS_LIMIT } from "../data/customIntervals";
import type { KLineQueryParams } from "../data/klineQuery";

/** Day bars per request: the most one request returns. */
export const FIRST_DAY_PAGE_SIZE = SOURCE_BARS_LIMIT;

/** Requests before the search stops at the oldest bar found. */
export const FIRST_DAY_MAX_PAGES = 3;

/** Loads bars of `params.timeframe` that open in `[timeStart, timeEnd)`, oldest first. */
export type FirstDayLoad = (
  params: KLineQueryParams
) => Promise<readonly KLineData[]>;

export type FirstAvailableDayOptions = {
  load: FirstDayLoad;
  /** The interval (s) of the bars paged: 1D, or the one the symbol builds days from. */
  timeframe: number;
  /** Current time (ms): the first page ends here. */
  now: number;
  pageSize?: number;
  maxPages?: number;
};

/**
 * The open (ms) of the oldest bar of the symbol: pages of `pageSize` bars back from `now`,
 * each ending at the oldest bar of the one before, until a page holds fewer bars (the start of
 * the history) or `maxPages` pages were read; `null` without any bar. A failed request ends
 * the search at the bars found before it.
 */
export async function firstAvailableDay({
  load,
  timeframe,
  now,
  pageSize = FIRST_DAY_PAGE_SIZE,
  maxPages = FIRST_DAY_MAX_PAGES,
}: FirstAvailableDayOptions): Promise<number | null> {
  let end = now + 1;
  let oldest: number | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    let bars: readonly KLineData[];
    try {
      bars = await load({
        timeStart: end - pageSize * timeframe * 1_000,
        timeEnd: end,
        timeframe,
        limit: pageSize,
      });
    } catch {
      break;
    }
    const before = end;
    const opens = bars
      .map((bar) => bar.timestamp)
      .filter((open) => open < before);
    if (opens.length === 0) {
      break;
    }
    const first = Math.min(...opens);
    oldest = first;
    if (opens.length < pageSize) {
      break;
    }
    end = first;
  }
  return oldest;
}
