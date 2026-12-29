import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient } from "@tanstack/react-query";

import type {
  KLineChartBar,
  KLineChartLoadBarsParams,
} from "../types/client/dataAdapter";
import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import type { IntervalPlan } from "./customIntervals";
import {
  KLINE_PAGE_SIZE,
  aggregatePageBuckets,
  createLoadGenerationGuard,
  fetchIntervalKLines,
  fetchKLines,
  getIntervalParams,
  getParams,
  klinesQueryKey,
  toKLineData,
} from "./klineQuery";

const SYMBOL_KEY = "EXCHANGE#BASE-QUOTE#SWAP";
const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;
const BAR_OPEN = Date.UTC(2026, 11, 22, 10);
const NOW = BAR_OPEN + 17 * 60_000 + 5_000;

test("init loads the page up to now, plus two bars after it", () => {
  assert.deepEqual(
    getParams(HOUR_S, { type: "init", timestamp: null }, undefined, NOW),
    {
      timeStart: BAR_OPEN - KLINE_PAGE_SIZE * HOUR_MS,
      timeEnd: BAR_OPEN + 2 * HOUR_MS,
      timeframe: HOUR_S,
      limit: 500,
    }
  );
});

test("init of a chart with an end time loads up to that time", () => {
  const end = BAR_OPEN - 30 * HOUR_MS + 59_000;

  assert.deepEqual(
    getParams(HOUR_S, { type: "init", timestamp: null }, end, NOW),
    {
      timeStart: BAR_OPEN - 30 * HOUR_MS - KLINE_PAGE_SIZE * HOUR_MS,
      timeEnd: BAR_OPEN - 28 * HOUR_MS,
      timeframe: HOUR_S,
      limit: 500,
    }
  );
});

test("newer pages start after the last bar; older pages end before the first bar", () => {
  assert.deepEqual(
    getParams(
      HOUR_S,
      { type: "backward", timestamp: BAR_OPEN },
      undefined,
      NOW
    ),
    {
      timeStart: BAR_OPEN + HOUR_MS,
      timeEnd: BAR_OPEN + KLINE_PAGE_SIZE * HOUR_MS,
      timeframe: HOUR_S,
      limit: 500,
    }
  );
  assert.deepEqual(
    getParams(HOUR_S, { type: "forward", timestamp: BAR_OPEN }, undefined, NOW),
    {
      timeStart: BAR_OPEN - (KLINE_PAGE_SIZE + 1) * HOUR_MS,
      timeEnd: BAR_OPEN - 1,
      timeframe: HOUR_S,
      limit: 500,
    }
  );
});

test("an update or a page without an edge bar requests nothing", () => {
  assert.equal(
    getParams(HOUR_S, { type: "update", timestamp: BAR_OPEN }, undefined, NOW),
    undefined
  );
  assert.equal(
    getParams(HOUR_S, { type: "backward", timestamp: null }, undefined, NOW),
    undefined
  );
  assert.equal(
    getParams(HOUR_S, { type: "forward", timestamp: null }, undefined, NOW),
    undefined
  );
});

test("an adapter bar becomes klinecharts data with buy and sell volume", () => {
  assert.deepEqual(
    toKLineData({
      time: BAR_OPEN,
      open: 10,
      high: 12,
      low: 9,
      close: 11,
      qty_buy: 3,
      qty_sell: -2,
    }),
    {
      timestamp: BAR_OPEN,
      open: 10,
      high: 12,
      low: 9,
      close: 11,
      buy: 3,
      sell: -2,
      volume: 5,
    }
  );
});

test("bars load through the shared Klines query key and arrive as klinecharts data", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  const bars: KLineChartBar[] = [
    {
      time: BAR_OPEN,
      open: 10,
      high: 12,
      low: 9,
      close: 11,
      qty_buy: 3,
      qty_sell: 2,
    },
    {
      time: BAR_OPEN + HOUR_MS,
      open: 11,
      high: 13,
      low: 10,
      close: 12,
      qty_buy: 1,
      qty_sell: 4,
    },
  ];
  const requests: KLineChartLoadBarsParams[] = [];
  const params = {
    timeStart: BAR_OPEN - KLINE_PAGE_SIZE * HOUR_MS,
    timeEnd: BAR_OPEN + 2 * HOUR_MS,
    timeframe: HOUR_S,
    limit: KLINE_PAGE_SIZE,
  };

  const data = await fetchKLines(
    queryClient,
    async (request) => {
      requests.push(request);
      return bars;
    },
    SYMBOL_KEY,
    params
  );

  assert.deepEqual(requests, [{ symbolKey: SYMBOL_KEY, ...params }]);
  assert.deepEqual(data, bars.map(toKLineData));
  assert.deepEqual(klinesQueryKey(SYMBOL_KEY, params), [
    "Klines",
    SYMBOL_KEY,
    params,
  ]);
  // The cache holds the adapter bars under the key other charts read.
  assert.deepEqual(
    queryClient.getQueryData(["Klines", SYMBOL_KEY, params]),
    bars
  );
  queryClient.clear();
});

test("a newer init drops every load started before it", () => {
  const loads = createLoadGenerationGuard();
  const firstInit = loads.begin("init");
  const olderPage = loads.begin("forward");

  assert.equal(loads.isCurrent(firstInit), true);
  assert.equal(loads.isCurrent(olderPage), true);

  const secondInit = loads.begin("init");

  assert.equal(loads.isCurrent(firstInit), false);
  assert.equal(loads.isCurrent(olderPage), false);
  assert.equal(loads.isCurrent(secondInit), true);
});

test("pages after an init do not drop each other", () => {
  const loads = createLoadGenerationGuard();
  const init = loads.begin("init");
  const newerPage = loads.begin("backward");
  const olderPage = loads.begin("forward");

  assert.equal(loads.isCurrent(init), true);
  assert.equal(loads.isCurrent(newerPage), true);
  assert.equal(loads.isCurrent(olderPage), true);
});

test("a disposed loader delivers nothing", () => {
  const loads = createLoadGenerationGuard();
  const init = loads.begin("init");

  loads.dispose();

  assert.equal(loads.isCurrent(init), false);
  assert.equal(loads.isCurrent(loads.begin("init")), false);
});

const TWO_HOURS: IntervalPlan = {
  kind: "aggregate",
  timeframe: 2 * HOUR_S,
  source: HOUR_S,
};

test("a native interval pages as before", () => {
  const native: IntervalPlan = { kind: "native", timeframe: HOUR_S };
  for (const request of [
    { type: "init" as const, timestamp: null },
    { type: "backward" as const, timestamp: BAR_OPEN },
    { type: "forward" as const, timestamp: BAR_OPEN },
  ]) {
    assert.deepEqual(
      getIntervalParams(native, request, undefined, NOW),
      getParams(HOUR_S, request, undefined, NOW)
    );
  }
});

test("a missing 2h loads whole 2h buckets of 1h bars", () => {
  // BAR_OPEN (10:00 UTC) starts a 2h bucket; NOW is 10:17.
  assert.equal(aggregatePageBuckets(TWO_HOURS), KLINE_PAGE_SIZE);
  assert.deepEqual(
    getIntervalParams(
      TWO_HOURS,
      { type: "init", timestamp: null },
      undefined,
      NOW
    ),
    {
      timeStart: BAR_OPEN - 499 * 2 * HOUR_MS,
      timeEnd: BAR_OPEN + 2 * HOUR_MS - 1,
      timeframe: HOUR_S,
      limit: 1_000,
    }
  );
  assert.deepEqual(
    getIntervalParams(
      TWO_HOURS,
      { type: "backward", timestamp: BAR_OPEN },
      undefined,
      NOW
    ),
    {
      timeStart: BAR_OPEN + 2 * HOUR_MS,
      timeEnd: BAR_OPEN + 501 * 2 * HOUR_MS - 1,
      timeframe: HOUR_S,
      limit: 1_000,
    }
  );
  assert.deepEqual(
    getIntervalParams(
      TWO_HOURS,
      { type: "forward", timestamp: BAR_OPEN },
      undefined,
      NOW
    ),
    {
      timeStart: BAR_OPEN - 500 * 2 * HOUR_MS,
      timeEnd: BAR_OPEN - 1,
      timeframe: HOUR_S,
      limit: 1_000,
    }
  );
  assert.equal(
    getIntervalParams(
      TWO_HOURS,
      { type: "update", timestamp: BAR_OPEN },
      undefined,
      NOW
    ),
    undefined
  );
});

test("a quarter built from day bars pages whole calendar quarters within one request", () => {
  const quarter: IntervalPlan = {
    kind: "aggregate",
    timeframe: 3 * MONTH_SECONDS,
    source: 86_400,
  };
  // 93 day bars per quarter: 53 quarters fit one request of 5 000 bars.
  assert.equal(aggregatePageBuckets(quarter), 53);
  assert.deepEqual(
    getIntervalParams(
      quarter,
      { type: "init", timestamp: null },
      Date.UTC(2026, 4, 17, 9),
      NOW
    ),
    {
      timeStart: Date.UTC(2013, 3, 1),
      timeEnd: Date.UTC(2026, 6, 1) - 1,
      timeframe: 86_400,
      limit: 53 * 93,
    }
  );
});

test("built bars load the source bars through the shared query key", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  const hours: KLineChartBar[] = [0, 1, 2].map((index) => ({
    time: BAR_OPEN + index * HOUR_MS,
    open: 10 + index,
    high: 12 + index,
    low: 9 + index,
    close: 11 + index,
    qty_buy: 1,
    qty_sell: 2,
  }));
  const params = getIntervalParams(
    TWO_HOURS,
    { type: "init", timestamp: null },
    undefined,
    NOW
  );
  assert.ok(params);
  const requests: KLineChartLoadBarsParams[] = [];

  const data = await fetchIntervalKLines(
    queryClient,
    async (request) => {
      requests.push(request);
      return hours;
    },
    SYMBOL_KEY,
    TWO_HOURS,
    params
  );

  assert.deepEqual(requests, [{ symbolKey: SYMBOL_KEY, ...params }]);
  assert.deepEqual(data, [
    {
      timestamp: BAR_OPEN,
      open: 10,
      high: 13,
      low: 9,
      close: 12,
      volume: 6,
      buy: 2,
      sell: 4,
    },
    {
      timestamp: BAR_OPEN + 2 * HOUR_MS,
      open: 12,
      high: 14,
      low: 11,
      close: 13,
      volume: 3,
      buy: 1,
      sell: 2,
    },
  ]);
  // The cache holds the 1h bars under the 1h request.
  assert.deepEqual(
    queryClient.getQueryData(klinesQueryKey(SYMBOL_KEY, params)),
    hours
  );
  queryClient.clear();
});
