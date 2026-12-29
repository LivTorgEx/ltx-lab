import type {
  DataLoaderGetBarsParams,
  DataLoadType,
  KLineData,
} from "klinecharts";
import type { QueryClient } from "@tanstack/react-query";
import type {
  KLineChartBar,
  KLineChartDataAdapter,
  KLineChartLoadBarsParams,
} from "../types/client/dataAdapter";
import { roundToNearestDate } from "../utils/date";
import { aggregateBars, bucketShift, bucketStart } from "./aggregateBars";
import {
  SOURCE_BARS_LIMIT,
  sourceBarsPerBucket,
  type IntervalPlan,
} from "./customIntervals";

/** Bars per request. */
export const KLINE_PAGE_SIZE = 500;

/** A bars request without its symbol key: the third part of the query key. */
export type KLineQueryParams = Omit<KLineChartLoadBarsParams, "symbolKey">;

/** What klinecharts asks for: the load type and the timestamp of the edge bar. */
export type KLineQueryRequest = Pick<
  DataLoaderGetBarsParams,
  "type" | "timestamp"
>;

/**
 * The bars request for a klinecharts load, or `undefined` when there is
 * nothing to request.
 * - `init`: the `KLINE_PAGE_SIZE` bars up to `timeEndLoader` (else `now`),
 *   plus two bars after it.
 * - `backward` (newer bars, appended): the page after `timestamp`.
 * - `forward` (older bars, prepended): the page before `timestamp`.
 * `timeframe` is in seconds; times are in milliseconds.
 */
export function getParams(
  timeframe: number,
  { type, timestamp }: KLineQueryRequest,
  timeEndLoader: number | undefined,
  now: number
): KLineQueryParams | undefined {
  if (type === "init") {
    const initDateTime = timeEndLoader || now;
    const nearestCurrentTime = roundToNearestDate(initDateTime, timeframe);

    return {
      timeStart: nearestCurrentTime - timeframe * KLINE_PAGE_SIZE * 1_000,
      timeEnd: nearestCurrentTime + timeframe * 2_000,
      timeframe,
      limit: KLINE_PAGE_SIZE,
    };
  }

  if (type === "backward" && timestamp) {
    return {
      timeStart: timestamp + timeframe * 1_000,
      timeEnd: timestamp + timeframe * KLINE_PAGE_SIZE * 1_000,
      timeframe,
      limit: KLINE_PAGE_SIZE,
    };
  }

  if (type === "forward" && timestamp) {
    return {
      timeStart: timestamp - timeframe * (KLINE_PAGE_SIZE + 1) * 1_000,
      timeEnd: timestamp - 1,
      timeframe,
      limit: KLINE_PAGE_SIZE,
    };
  }

  return undefined;
}

/**
 * Buckets per page of an interval built from lower bars: the page size, fewer when the
 * source bars of a page would pass one request's limit.
 */
export function aggregatePageBuckets(
  plan: Extract<IntervalPlan, { kind: "aggregate" }>
): number {
  const perBucket = sourceBarsPerBucket(plan.timeframe, plan.source);
  return Math.min(
    KLINE_PAGE_SIZE,
    Math.max(1, Math.floor(SOURCE_BARS_LIMIT / perBucket))
  );
}

/**
 * The bars request of a klinecharts load for an interval plan. A native interval is
 * `getParams`. A built interval requests the source bars of whole buckets, so every bucket
 * of a page is complete: `init` the buckets up to the one holding `timeEndLoader` (else
 * `now`), `backward` the buckets after the bucket of `timestamp`, `forward` the buckets
 * before it. `timestamp` is a bar time of the interval (its bucket's open time).
 */
export function getIntervalParams(
  plan: IntervalPlan,
  { type, timestamp }: KLineQueryRequest,
  timeEndLoader: number | undefined,
  now: number
): KLineQueryParams | undefined {
  if (plan.kind === "native") {
    return getParams(plan.timeframe, { type, timestamp }, timeEndLoader, now);
  }
  const { timeframe: interval, source } = plan;
  const buckets = aggregatePageBuckets(plan);
  const limit = buckets * sourceBarsPerBucket(interval, source);

  if (type === "init") {
    const current = bucketStart(timeEndLoader || now, interval);
    return {
      timeStart: bucketShift(current, interval, 1 - buckets),
      timeEnd: bucketShift(current, interval, 1) - 1,
      timeframe: source,
      limit,
    };
  }

  if (type === "backward" && timestamp) {
    const last = bucketStart(timestamp, interval);
    return {
      timeStart: bucketShift(last, interval, 1),
      timeEnd: bucketShift(last, interval, buckets + 1) - 1,
      timeframe: source,
      limit,
    };
  }

  if (type === "forward" && timestamp) {
    const first = bucketStart(timestamp, interval);
    return {
      timeStart: bucketShift(first, interval, -buckets),
      timeEnd: first - 1,
      timeframe: source,
      limit,
    };
  }

  return undefined;
}

/** The react-query key of a bars request. Every chart bars query uses it. */
export function klinesQueryKey(symbolKey: string, params: KLineQueryParams) {
  return ["Klines", symbolKey, params] as const;
}

/** A bar of the data adapter as klinecharts data. */
export function toKLineData(bar: KLineChartBar): KLineData {
  return {
    timestamp: bar.time,
    open: bar.open,
    close: bar.close,
    high: bar.high,
    low: bar.low,
    buy: bar.qty_buy,
    sell: bar.qty_sell,
    volume: bar.qty_buy + Math.abs(bar.qty_sell),
  };
}

/** Loads the bars through the query cache (`klinesQueryKey`). */
export function fetchKLines(
  queryClient: QueryClient,
  loadBars: KLineChartDataAdapter["loadBars"],
  symbolKey: string,
  params: KLineQueryParams
): Promise<KLineData[]> {
  return queryClient
    .fetchQuery({
      queryKey: klinesQueryKey(symbolKey, params),
      queryFn: () => loadBars({ symbolKey, ...params }),
    })
    .then((bars) => bars.map(toKLineData));
}

/**
 * Loads the bars of an interval plan: the source bars through the query cache
 * (`fetchKLines`), built into the plan's interval by `aggregateBars` when the source lacks it.
 */
export function fetchIntervalKLines(
  queryClient: QueryClient,
  loadBars: KLineChartDataAdapter["loadBars"],
  symbolKey: string,
  plan: IntervalPlan,
  params: KLineQueryParams
): Promise<KLineData[]> {
  const bars = fetchKLines(queryClient, loadBars, symbolKey, params);
  switch (plan.kind) {
    case "native":
      return bars;
    case "aggregate":
      return bars.then((loaded) => aggregateBars(loaded, plan.timeframe));
  }
}

/**
 * Drops the results of loads that are no longer wanted. klinecharts starts a
 * new `init` load on every reset (symbol, period or loader change) while an
 * older load may still be in flight; that older result must not reach the
 * chart.
 */
export type LoadGenerationGuard = {
  /** Registers a load and returns its generation. An `init` load starts a new generation. */
  begin: (type: DataLoadType) => number;
  /** Whether a load of `generation` may still deliver its bars. */
  isCurrent: (generation: number) => boolean;
  /** Ends the loader: no load delivers its bars any more. */
  dispose: () => void;
};

export function createLoadGenerationGuard(): LoadGenerationGuard {
  let generation = 0;
  let disposed = false;

  return {
    begin: (type) => {
      if (type === "init") {
        generation += 1;
      }
      return generation;
    },
    isCurrent: (value) => !disposed && value === generation,
    dispose: () => {
      disposed = true;
    },
  };
}
