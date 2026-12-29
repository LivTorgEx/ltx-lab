import { test } from "node:test";
import assert from "node:assert/strict";
import type { KLineData } from "klinecharts";
import { QueryClient } from "@tanstack/react-query";

import { aggregateBars } from "../data/aggregateBars";
import { intervalPlan, type IntervalPlan } from "../data/customIntervals";
import {
  fetchIntervalKLines,
  getParams,
  KLINE_PAGE_SIZE,
  klinesQueryKey,
} from "../data/klineQuery";
import type {
  KLineChartBar,
  KLineChartLoadBarsParams,
} from "../types/client/dataAdapter";
import {
  compareAnchor,
  compareWindowKey,
  compareWindows,
  mergeCompareBars,
} from "./compareBars";

const TIMEFRAME = 60;
const STEP = TIMEFRAME * 1_000;
const NOW = Date.UTC(2026, 11, 22, 12, 0, 30);
const NATIVE: IntervalPlan = { kind: "native", timeframe: TIMEFRAME };

function anchorAt(now: number) {
  const anchor = compareAnchor(NATIVE, undefined, now);
  assert.ok(anchor);
  return anchor;
}

function bar(timestamp: number, close: number): KLineData {
  return { timestamp, open: close, high: close, low: close, close };
}

test("the first compare request is the chart's first page", () => {
  assert.deepEqual(
    anchorAt(NOW),
    getParams(TIMEFRAME, { type: "init", timestamp: null }, undefined, NOW)
  );
  const end = Date.UTC(2026, 10, 30);
  assert.deepEqual(
    compareAnchor(NATIVE, end, NOW),
    getParams(TIMEFRAME, { type: "init", timestamp: null }, end, NOW)
  );
});

test("a span inside the first page needs only that page", () => {
  const anchor = anchorAt(NOW);
  const span = {
    first: (anchor.timeStart ?? 0) + STEP,
    last: (anchor.timeEnd ?? 0) - STEP,
  };

  assert.deepEqual(compareWindows(NATIVE, anchor, span), [anchor]);
});

test("older bars add the chart's older pages, oldest first and without gaps", () => {
  const anchor = anchorAt(NOW);
  const start = anchor.timeStart ?? 0;
  // Two and a half pages older than the first page.
  const span = { first: start - 2.5 * KLINE_PAGE_SIZE * STEP, last: NOW };

  const windows = compareWindows(NATIVE, anchor, span);

  assert.equal(windows.length, 4);
  assert.deepEqual(windows[3], anchor);
  const older = getParams(
    TIMEFRAME,
    { type: "forward", timestamp: start },
    undefined,
    0
  );
  assert.deepEqual(windows[2], older);
  // Each page ends right before the next one starts, on the main loader's query keys.
  for (let index = 0; index < windows.length - 1; index += 1) {
    const page = windows[index];
    const next = windows[index + 1];
    assert.ok(page && next);
    assert.equal(page.timeEnd, (next.timeStart ?? 0) - 1);
    assert.equal(page.limit, KLINE_PAGE_SIZE);
    assert.equal(page.timeframe, TIMEFRAME);
  }
  const first = windows[0];
  assert.ok(first && (first.timeStart ?? 0) <= span.first);
  assert.deepEqual(
    klinesQueryKey("EXCHANGE#BASE-QUOTE#SWAP", windows[2] ?? anchor),
    ["Klines", "EXCHANGE#BASE-QUOTE#SWAP", older]
  );
});

test("newer bars add the chart's newer pages after the first page", () => {
  const end = Date.UTC(2026, 10, 1);
  const anchor = compareAnchor(NATIVE, end, NOW);
  assert.ok(anchor);
  const anchorEnd = anchor.timeEnd ?? 0;
  const span = {
    first: anchor.timeStart ?? 0,
    last: anchorEnd + 1.5 * KLINE_PAGE_SIZE * STEP,
  };

  const windows = compareWindows(NATIVE, anchor, span);

  assert.equal(windows.length, 3);
  assert.deepEqual(windows[0], anchor);
  assert.deepEqual(
    windows[1],
    getParams(
      TIMEFRAME,
      { type: "backward", timestamp: anchorEnd },
      undefined,
      0
    )
  );
  assert.equal(windows[1]?.timeStart, anchorEnd + STEP);
  assert.equal(windows[2]?.timeStart, (windows[1]?.timeEnd ?? 0) + STEP);
  assert.ok((windows[2]?.timeEnd ?? 0) >= span.last);
});

test("request keys tell the pages apart", () => {
  const anchor = anchorAt(NOW);
  const windows = compareWindows(NATIVE, anchor, {
    first: (anchor.timeStart ?? 0) - 3 * KLINE_PAGE_SIZE * STEP,
    last: NOW,
  });
  const keys = new Set(windows.map(compareWindowKey));

  assert.equal(keys.size, windows.length);
  assert.equal(compareWindowKey(anchor), compareWindowKey({ ...anchor }));
});

test("merged bars are ascending, one per time, and a later source wins", () => {
  const pageA = [bar(3 * STEP, 3), bar(4 * STEP, 4)];
  const pageB = [bar(STEP, 1), bar(2 * STEP, 2)];
  const live = [bar(4 * STEP, 40), bar(5 * STEP, 50)];

  const merged = mergeCompareBars([pageA, pageB, live]);

  assert.deepEqual(
    merged.map((item) => [item.timestamp, item.close]),
    [
      [STEP, 1],
      [2 * STEP, 2],
      [3 * STEP, 3],
      [4 * STEP, 40],
      [5 * STEP, 50],
    ]
  );
  assert.deepEqual(mergeCompareBars([]), []);
});

const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;
const TWO_HOURS_S = 7_200;
const TWO_HOURS_MS = 7_200_000;

/** 1h bars of every hour in a request (the newest `limit`), as a provider returns them. */
async function hourBars({
  timeStart = 0,
  timeEnd = 0,
  limit = KLINE_PAGE_SIZE,
}: KLineChartLoadBarsParams): Promise<KLineChartBar[]> {
  const bars: KLineChartBar[] = [];
  for (
    let time = Math.ceil(timeStart / HOUR_MS) * HOUR_MS;
    time <= timeEnd;
    time += HOUR_MS
  ) {
    const price = 100 + ((time / HOUR_MS) % 17);
    bars.push({
      time,
      open: price,
      high: price + 2,
      low: price - 1,
      close: price + 1,
      qty_buy: 1,
      qty_sell: 1,
    });
  }
  return bars.slice(-limit);
}

test("compare on 2H built from 1H bars falls on the main series' 2H buckets", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  // The chart symbol has 2H bars; the compare symbol only 1H.
  const mainParams = getParams(
    TWO_HOURS_S,
    { type: "init", timestamp: null },
    undefined,
    NOW
  );
  assert.ok(mainParams);
  const mainTimes: number[] = [];
  for (
    let time = mainParams.timeStart ?? 0;
    time <= Math.min(mainParams.timeEnd ?? 0, NOW);
    time += TWO_HOURS_MS
  ) {
    mainTimes.push(time);
  }
  const first = mainTimes[0] ?? 0;
  const last = mainTimes[mainTimes.length - 1] ?? 0;

  const plan = intervalPlan(TWO_HOURS_S, [60, HOUR_S]);
  assert.deepEqual(plan, {
    kind: "aggregate",
    timeframe: TWO_HOURS_S,
    source: HOUR_S,
  });
  assert.ok(plan);
  const anchor = compareAnchor(plan, undefined, NOW);
  assert.ok(anchor);
  // Older main bars than the first page: the compare needs one older page.
  const span = { first: first - 300 * TWO_HOURS_MS, last };
  const windows = compareWindows(plan, anchor, span);

  assert.equal(windows.length, 2);
  for (let index = 0; index < windows.length - 1; index += 1) {
    const page = windows[index];
    const next = windows[index + 1];
    assert.ok(page && next);
    assert.equal(page.timeEnd, (next.timeStart ?? 0) - 1);
    assert.equal(page.timeframe, HOUR_S);
    assert.equal((page.timeStart ?? 0) % TWO_HOURS_MS, 0);
  }

  const pages = await Promise.all(
    windows.map((params) =>
      fetchIntervalKLines(queryClient, hourBars, "B", plan, params)
    )
  );
  const compare = mergeCompareBars(pages);
  const compareTimes = new Set(compare.map((item) => item.timestamp));

  // Every main bar has its compare bar at the same time, and each one holds two 1H bars.
  for (const time of mainTimes) {
    assert.ok(compareTimes.has(time), `no compare bar at ${time}`);
  }
  assert.ok(compare.every((item) => item.timestamp % TWO_HOURS_MS === 0));
  const sample = compare.find((item) => item.timestamp === first);
  const sourceHours = await hourBars({
    symbolKey: "B",
    timeStart: first,
    timeEnd: first + TWO_HOURS_MS - 1,
    timeframe: HOUR_S,
    limit: 2,
  });
  assert.deepEqual(
    sample,
    aggregateBars(
      sourceHours.map((item) => ({
        timestamp: item.time,
        open: item.open,
        high: item.high,
        low: item.low,
        close: item.close,
        volume: item.qty_buy + Math.abs(item.qty_sell),
        buy: item.qty_buy,
        sell: item.qty_sell,
      })),
      TWO_HOURS_S
    )[0]
  );
  queryClient.clear();
});

test("newer compare pages of a built interval follow the bucket the page ends in", () => {
  const plan: IntervalPlan = {
    kind: "aggregate",
    timeframe: TWO_HOURS_S,
    source: HOUR_S,
  };
  const end = Date.UTC(2026, 10, 1, 9, 30);
  const anchor = compareAnchor(plan, end, NOW);
  assert.ok(anchor);
  assert.equal(anchor.timeEnd, Date.UTC(2026, 10, 1, 10) - 1);

  const windows = compareWindows(plan, anchor, {
    first: anchor.timeStart ?? 0,
    last: (anchor.timeEnd ?? 0) + 600 * TWO_HOURS_MS,
  });

  assert.equal(windows.length, 3);
  assert.equal(windows[1]?.timeStart, Date.UTC(2026, 10, 1, 10));
  assert.equal(windows[2]?.timeStart, (windows[1]?.timeEnd ?? 0) + 1);
});
