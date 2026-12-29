import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { KLineQueryParams } from "./klineQuery";
import {
  LOWER_TIMEFRAME_REQUEST_BUDGET,
  loadLowerTimeframeBars,
  lowerTimeframePages,
  mergeLiveBars,
} from "./lowerTimeframeBars";

const T0 = Date.UTC(2026, 11, 21);
const PAGE = 10;

function bar(timestamp: number, close: number = 1): KLineData {
  return { timestamp, open: 1, high: close, low: 1, close, volume: 1 };
}

/**
 * A bars endpoint: bars of each timeframe from its history start (ms) to `T0 + 1 day`,
 * at most `limit` per request; `failAt` page starts throw.
 */
function source(history: Record<number, number>, failAt: number[] = []) {
  const requests: KLineQueryParams[] = [];
  const fetchPage = async (params: KLineQueryParams): Promise<KLineData[]> => {
    requests.push(params);
    if (failAt.includes(params.timeStart ?? 0)) {
      throw new Error("bars request failed");
    }
    const step = params.timeframe * 1_000;
    const start = Math.max(
      history[params.timeframe] ?? Infinity,
      params.timeStart ?? 0
    );
    const bars: KLineData[] = [];
    for (
      let time = Math.ceil(start / step) * step;
      time <= (params.timeEnd ?? 0) && time < T0 + 86_400_000;
      time += step
    ) {
      bars.push(bar(time));
    }
    return bars.slice(0, params.limit);
  };
  return { requests, fetchPage };
}

test("pages sit on multiples of the page span, newest first", () => {
  const span = 60_000 * PAGE;
  assert.deepEqual(
    lowerTimeframePages(60, span + 50_000, 3 * span + 100_000, PAGE),
    [3, 2, 1].map((index) => ({
      timeStart: index * span,
      timeEnd: (index + 1) * span - 1,
      timeframe: 60,
      limit: PAGE,
    }))
  );
  assert.deepEqual(lowerTimeframePages(60, 5, 5, PAGE), []);
});

test("the first timeframe loads the whole range when its history and budget allow", async () => {
  const { requests, fetchPage } = source({ 1: T0 - 3_600_000 });
  const from = T0 + 5_000;
  const to = T0 + 45_000;
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [1, 60],
    from,
    to,
    pageSize: PAGE,
  });
  assert.equal(load.complete, true);
  assert.equal(load.failed, false);
  assert.deepEqual(
    load.segments.map(({ timeframe, from, to }) => ({ timeframe, from, to })),
    [{ timeframe: 1, from, to }]
  );
  assert.equal(load.bars.length, 40);
  assert.equal(load.bars[0]?.timestamp, from);
  assert.equal(load.bars[39]?.timestamp, to - 1_000);
  assert.equal(requests.length, 5);
});

test("the next timeframe loads the older part when the request budget runs out", async () => {
  const { requests, fetchPage } = source({
    1: T0 - 3_600_000,
    60: T0 - 86_400_000,
  });
  const from = T0 - 600_000;
  const to = T0 + 60_000;
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [1, 60],
    from,
    to,
    pageSize: PAGE,
    budget: 3,
  });
  // Three 10 s pages of 1 s bars back from `to`, the rest from 1 min bars.
  const covered = T0 + 30_000;
  assert.deepEqual(
    load.segments.map(({ timeframe, from, to }) => ({ timeframe, from, to })),
    [
      { timeframe: 1, from: covered, to },
      { timeframe: 60, from, to: covered },
    ]
  );
  assert.equal(load.complete, true);
  assert.equal(requests.filter(({ timeframe }) => timeframe === 1).length, 3);
  // Oldest first, no overlap: 10 one-minute bars before T0 + 30 s, then 30 one-second bars.
  const times = load.bars.map(({ timestamp }) => timestamp);
  assert.equal(times[0], from);
  assert.equal(times.filter((time) => time < covered).length, 11);
  assert.equal(times.filter((time) => time >= covered).length, 30);
  assert.deepEqual(
    times,
    [...times].sort((left, right) => left - right)
  );
});

test("the next timeframe takes over where the history of a timeframe ends", async () => {
  // 1 s bars exist only from T0 + 20 s.
  const { fetchPage } = source({ 1: T0 + 20_000, 60: T0 - 86_400_000 });
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [1, 60],
    from: T0 - 120_000,
    to: T0 + 40_000,
    pageSize: PAGE,
  });
  assert.deepEqual(
    load.segments.map(({ timeframe, from, to }) => ({ timeframe, from, to })),
    [
      { timeframe: 1, from: T0 + 20_000, to: T0 + 40_000 },
      { timeframe: 60, from: T0 - 120_000, to: T0 + 20_000 },
    ]
  );
  assert.equal(load.complete, true);
});

test("a range older than every history is left incomplete", async () => {
  const { fetchPage } = source({ 60: T0 });
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [60],
    from: T0 - 1_200_000,
    to: T0 + 600_000,
    pageSize: PAGE,
  });
  assert.equal(load.complete, false);
  assert.equal(load.segments[0]?.from, T0);
  assert.equal(load.bars.length, 10);
});

test("a failed request stops the load and keeps what came before it", async () => {
  const { fetchPage } = source({ 1: T0 - 3_600_000 }, [T0 + 20_000]);
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [1, 60],
    from: T0,
    to: T0 + 40_000,
    pageSize: PAGE,
  });
  assert.equal(load.failed, true);
  assert.equal(load.complete, false);
  assert.deepEqual(
    load.segments.map(({ timeframe, from, to }) => ({ timeframe, from, to })),
    [{ timeframe: 1, from: T0 + 30_000, to: T0 + 40_000 }]
  );
});

test("a cancelled load sends no further request", async () => {
  const { requests, fetchPage } = source({ 1: T0 - 3_600_000 });
  let cancelled = false;
  const load = await loadLowerTimeframeBars({
    fetchPage: async (params) => {
      cancelled = true;
      return fetchPage(params);
    },
    timeframes: [1],
    from: T0,
    to: T0 + 40_000,
    pageSize: PAGE,
    isCancelled: () => cancelled,
  });
  assert.equal(requests.length, 1);
  assert.equal(load.complete, false);
});

test("by default a timeframe sends its budget of requests before the next one takes over", async () => {
  const { requests, fetchPage } = source({
    1: T0 - 3_600_000,
    60: T0 - 3_600_000,
  });
  const load = await loadLowerTimeframeBars({
    fetchPage,
    timeframes: [1, 60],
    from: T0,
    to: T0 + 25_000,
    pageSize: 1,
  });
  assert.equal(
    requests.filter(({ timeframe }) => timeframe === 1).length,
    LOWER_TIMEFRAME_REQUEST_BUDGET
  );
  assert.deepEqual(
    load.segments.map(({ timeframe, from, to }) => ({ timeframe, from, to })),
    [
      { timeframe: 1, from: T0 + 5_000, to: T0 + 25_000 },
      { timeframe: 60, from: T0, to: T0 + 5_000 },
    ]
  );
  assert.equal(load.complete, true);
});

test("live bars replace the loaded bar of their time and add the newer ones", () => {
  const loaded = [bar(T0), bar(T0 + 1_000), bar(T0 + 2_000, 5)];
  const live = [bar(T0 + 2_000, 7), bar(T0 + 3_000, 8)];
  assert.deepEqual(
    mergeLiveBars(loaded, live).map(({ timestamp, close }) => [
      timestamp,
      close,
    ]),
    [
      [T0, 1],
      [T0 + 1_000, 1],
      [T0 + 2_000, 7],
      [T0 + 3_000, 8],
    ]
  );
  assert.deepEqual(mergeLiveBars(loaded, []), loaded);
});
