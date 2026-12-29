// The one helper that builds bars of an interval the source lacks from the bars of a lower
// supported timeframe: the main loader, compare, the query helper and the replay
// loader call it. Built buckets are epoch-aligned for seconds to weeks and calendar months
// (quarters from January, halves, years) for months; the realtime merge of a native interval
// of a fixed length follows the source's own bars instead (`applyPlanTrade`).

import type { KLineData } from "klinecharts";

import {
  applyRealtimeTradeUpdate,
  type RealtimeCandleUpdate,
  type RealtimeKLineData,
} from "../helpers/realtimeCandle";
import type { WebsocketTradeEvent } from "../types/client/websocket";
import { intervalMonths, type IntervalPlan } from "./customIntervals";

/** Open time (ms, UTC) of the bucket of `interval` seconds that holds `time`. */
export function bucketStart(time: number, interval: number): number {
  const months = intervalMonths(interval);
  if (months === null) {
    const size = interval * 1_000;
    return Math.floor(time / size) * size;
  }
  const date = new Date(time);
  const index = date.getUTCFullYear() * 12 + date.getUTCMonth();
  const first = Math.floor(index / months) * months;
  return Date.UTC(Math.floor(first / 12), first % 12, 1);
}

/** Open time of the bucket `count` buckets after (negative: before) the bucket at `start`. */
export function bucketShift(
  start: number,
  interval: number,
  count: number
): number {
  const months = intervalMonths(interval);
  if (months === null) {
    return start + count * interval * 1_000;
  }
  const date = new Date(start);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + count * months,
    1
  );
}

/**
 * Bars of `interval` seconds from `bars` (ascending, of a timeframe that builds it): per
 * bucket the first open, the highest high, the lowest low, the last close and the summed
 * volume, buy and sell, at the bucket's open time. The newest bucket may still be forming.
 * `bucketOf` gives the open time of the bucket that holds a bar's time (default the
 * epoch-aligned `bucketStart`).
 */
export function aggregateBars(
  bars: readonly RealtimeKLineData[],
  interval: number,
  bucketOf: (time: number) => number = (time) => bucketStart(time, interval)
): KLineData[] {
  const result: RealtimeKLineData[] = [];
  let current: RealtimeKLineData | null = null;
  for (const bar of bars) {
    const start = bucketOf(bar.timestamp);
    if (current === null || current.timestamp !== start) {
      current = {
        timestamp: start,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume ?? 0,
        buy: bar.buy ?? 0,
        sell: bar.sell ?? 0,
      };
      result.push(current);
      continue;
    }
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    current.volume = (current.volume ?? 0) + (bar.volume ?? 0);
    current.buy = (current.buy ?? 0) + (bar.buy ?? 0);
    current.sell = (current.sell ?? 0) + (bar.sell ?? 0);
  }
  return result;
}

/**
 * A live trade merged into the bar of its `interval` bucket: the realtime merge of the chart
 * timeframe, with the trade placed at its bucket's open time. A trade in the bucket of
 * `lastBar` continues that bar (the live last bucket); a later bucket starts a new bar.
 */
export function applyIntervalTrade({
  currentCandle,
  trade,
  interval,
  symbolKey,
  lastBar,
}: {
  currentCandle: RealtimeKLineData | null;
  trade: WebsocketTradeEvent;
  interval: number;
  symbolKey?: string;
  lastBar?: RealtimeKLineData;
}): RealtimeCandleUpdate {
  return applyRealtimeTradeUpdate({
    currentCandle,
    trade: { ...trade, trade_time: bucketStart(trade.trade_time, interval) },
    // The bucket's open time is whole seconds, so the merge keeps it.
    timeframe: 1,
    symbolKey,
    lastBar,
  });
}

/**
 * A live trade merged into the newest bar of a plan: a native interval of a fixed length on
 * the grid of the source's newest bar (`applyRealtimeTradeUpdate`), so a week continues the
 * source's week; a native month interval and a built interval by their buckets
 * (`applyIntervalTrade`), as months have no fixed length.
 */
export function applyPlanTrade({
  plan,
  ...update
}: {
  plan: IntervalPlan;
  currentCandle: RealtimeKLineData | null;
  trade: WebsocketTradeEvent;
  symbolKey?: string;
  lastBar?: RealtimeKLineData;
}): RealtimeCandleUpdate {
  switch (plan.kind) {
    case "native":
      return intervalMonths(plan.timeframe) === null
        ? applyRealtimeTradeUpdate({ ...update, timeframe: plan.timeframe })
        : applyIntervalTrade({ ...update, interval: plan.timeframe });
    case "aggregate":
      return applyIntervalTrade({ ...update, interval: plan.timeframe });
  }
}

/** End (ms, exclusive) of the plan's bar that opens at `timestamp`. */
export function planBarEnd(plan: IntervalPlan, timestamp: number): number {
  switch (plan.kind) {
    case "native":
      return timestamp + plan.timeframe * 1_000;
    case "aggregate":
      return bucketShift(timestamp, plan.timeframe, 1);
  }
}
