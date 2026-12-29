import type { QueryClient } from "@tanstack/react-query";
import type { KLineData } from "klinecharts";

import type { KLineChartDataAdapter } from "../types/client/dataAdapter";
import {
  klinesQueryKey,
  toKLineData,
  type KLineQueryParams,
} from "./klineQuery";

/** Bars per lower-timeframe request (the bars endpoint returns at most 5 000). */
export const LOWER_TIMEFRAME_PAGE_SIZE = 5_000;

/**
 * Requests per timeframe and view (our own limit): when they are used up, or the history of
 * the timeframe ends, the next timeframe of the sequence loads the older bars.
 */
export const LOWER_TIMEFRAME_REQUEST_BUDGET = 20;

/**
 * The request windows covering `from` to `to` (ms, `to` exclusive) at `timeframe`
 * (seconds), newest first. Windows sit on multiples of the page span, so a view that moves a
 * little asks for the same windows again (and gets them from the query cache).
 */
export function lowerTimeframePages(
  timeframe: number,
  from: number,
  to: number,
  pageSize: number = LOWER_TIMEFRAME_PAGE_SIZE
): KLineQueryParams[] {
  const span = timeframe * 1_000 * pageSize;
  if (span <= 0 || to <= from) {
    return [];
  }
  const pages: KLineQueryParams[] = [];
  for (
    let index = Math.floor((to - 1) / span);
    index >= Math.floor(from / span);
    index -= 1
  ) {
    pages.push({
      timeStart: index * span,
      timeEnd: (index + 1) * span - 1,
      timeframe,
      limit: pageSize,
    });
  }
  return pages;
}

/** The bars one timeframe of the sequence gave for a part of the range. */
export type LowerTimeframeSegment = {
  timeframe: number;
  /** Covered part of the range, ms; `to` exclusive. */
  from: number;
  to: number;
  /** Bars inside the part, oldest first. */
  bars: KLineData[];
};

export type LowerTimeframeLoad = {
  /** Newest part first: the first timeframe of the sequence, then the fallbacks. */
  segments: LowerTimeframeSegment[];
  /** Every segment's bars, oldest first, without overlaps. */
  bars: KLineData[];
  /** Whether the segments cover the whole range. */
  complete: boolean;
  /** Whether a request failed (the segments hold what was loaded before it). */
  failed: boolean;
};

/** Loads one request window (through the bars query cache, `fetchKLines`). */
export type LowerTimeframeFetch = (
  params: KLineQueryParams
) => Promise<KLineData[]>;

/**
 * The request windows of `symbolKey` through the bars query cache (`klinesQueryKey`). A closed
 * window never changes, so it stays fresh; the newest one gains bars, so it is fresh for one
 * bar of its timeframe.
 */
export function cachedBarsFetch(
  queryClient: QueryClient,
  loadBars: KLineChartDataAdapter["loadBars"],
  symbolKey: string
): LowerTimeframeFetch {
  return (params) =>
    queryClient
      .fetchQuery({
        queryKey: klinesQueryKey(symbolKey, params),
        queryFn: () => loadBars({ symbolKey, ...params }),
        staleTime:
          (params.timeEnd ?? 0) < Date.now()
            ? Number.POSITIVE_INFINITY
            : params.timeframe * 1_000,
      })
      .then((bars) => bars.map(toKLineData));
}

export type LowerTimeframeLoadInput = {
  fetchPage: LowerTimeframeFetch;
  /** Timeframes to try, the preferred one first (`chartTypes/lowerTimeframes.ts`). */
  timeframes: readonly number[];
  from: number;
  to: number;
  /** Requests per timeframe (default `LOWER_TIMEFRAME_REQUEST_BUDGET`). */
  budget?: number;
  pageSize?: number;
  /** Stops before the next request (the view changed or the loader ended). */
  isCancelled?: () => boolean;
};

/**
 * The lower-timeframe bars of a range, newest first: windows of the first timeframe back
 * from `to` until the range start, an empty window (the history of the timeframe ended) or
 * the request budget; the older part then comes from the next timeframe, and so on.
 */
export async function loadLowerTimeframeBars({
  fetchPage,
  timeframes,
  from,
  to,
  budget = LOWER_TIMEFRAME_REQUEST_BUDGET,
  pageSize = LOWER_TIMEFRAME_PAGE_SIZE,
  isCancelled = () => false,
}: LowerTimeframeLoadInput): Promise<LowerTimeframeLoad> {
  const segments: LowerTimeframeSegment[] = [];
  let end = to;
  let failed = false;

  for (const timeframe of timeframes) {
    if (end <= from || failed || isCancelled()) {
      break;
    }
    const pages = lowerTimeframePages(timeframe, from, end, pageSize);
    const pageBars: KLineData[][] = [];
    let covered = end;
    let requests = 0;
    for (const page of pages) {
      if (requests >= budget || isCancelled()) {
        break;
      }
      requests += 1;
      let loaded: KLineData[];
      try {
        loaded = await fetchPage(page);
      } catch {
        failed = true;
        break;
      }
      if (loaded.length === 0) {
        break;
      }
      const segmentEnd = end;
      pageBars.push(
        loaded.filter(
          ({ timestamp }) => timestamp >= from && timestamp < segmentEnd
        )
      );
      covered = Math.max(from, page.timeStart ?? from);
    }
    if (covered < end) {
      segments.push({
        timeframe,
        from: covered,
        to: end,
        bars: sortedUnique(pageBars.flat()),
      });
      end = covered;
    }
  }

  return {
    segments,
    bars: segments
      .slice()
      .reverse()
      .flatMap(({ bars }) => bars),
    complete: end <= from,
    failed,
  };
}

function sortedUnique(bars: readonly KLineData[]): KLineData[] {
  const byTime = new Map<number, KLineData>();
  for (const bar of bars) {
    byTime.set(bar.timestamp, bar);
  }
  return [...byTime.values()].sort(
    (left, right) => left.timestamp - right.timestamp
  );
}

/**
 * `bars` with `live` merged in (bars built from the trades since the load): a live bar
 * replaces a loaded bar of the same time and adds the newer ones. Both oldest first.
 */
export function mergeLiveBars(
  bars: readonly KLineData[],
  live: readonly KLineData[]
): KLineData[] {
  if (live.length === 0) {
    return [...bars];
  }
  const first = live[0]?.timestamp ?? Number.POSITIVE_INFINITY;
  return [...bars.filter(({ timestamp }) => timestamp < first), ...live];
}
