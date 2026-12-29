import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import { applyRealtimeTradeUpdate } from "../helpers/realtimeCandle";
import type { WebsocketTradeEvent } from "../types/client/websocket";
import {
  aggregateBars,
  applyIntervalTrade,
  applyPlanTrade,
  bucketShift,
  bucketStart,
  planBarEnd,
} from "./aggregateBars";
import type { IntervalPlan } from "./customIntervals";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const SEVEN_MINUTES = 420;
const QUARTER = 3 * MONTH_SECONDS;

function bar(
  timestamp: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  buy = 0,
  sell = 0
): KLineData {
  return { timestamp, open, high, low, close, volume, buy, sell };
}

function trade(
  trade_time: number,
  price: number,
  quantity: number,
  was_buyer_maker = false
): WebsocketTradeEvent {
  return { symbol: SYMBOL, price, quantity, was_buyer_maker, trade_time };
}

test("buckets: epoch-aligned for time intervals, calendar months for months", () => {
  const time = Date.UTC(2026, 4, 17, 10, 33, 12);
  assert.equal(bucketStart(time, 7_200), Date.UTC(2026, 4, 17, 10));
  assert.equal(bucketStart(time, QUARTER), Date.UTC(2026, 3, 1));
  assert.equal(bucketStart(time, MONTH_SECONDS), Date.UTC(2026, 4, 1));
  assert.equal(bucketStart(time, 6 * MONTH_SECONDS), Date.UTC(2026, 0, 1));
  assert.equal(
    bucketStart(Date.UTC(2026, 7, 2), 6 * MONTH_SECONDS),
    Date.UTC(2026, 6, 1)
  );
  assert.equal(bucketStart(time, 12 * MONTH_SECONDS), Date.UTC(2026, 0, 1));
  assert.equal(
    bucketShift(Date.UTC(2026, 3, 1), QUARTER, 1),
    Date.UTC(2026, 6, 1)
  );
  assert.equal(
    bucketShift(Date.UTC(2026, 3, 1), QUARTER, -2),
    Date.UTC(2025, 9, 1)
  );
  assert.equal(
    bucketShift(Date.UTC(2026, 4, 17, 10), 7_200, 3),
    Date.UTC(2026, 4, 17, 16)
  );
});

test("7m bars from 1m bars", () => {
  const start = bucketStart(Date.UTC(2026, 11, 22, 10), SEVEN_MINUTES);
  const minutes = Array.from({ length: 14 }, (_, index) =>
    bar(
      start + index * MINUTE_MS,
      100 + index,
      102 + index,
      99 + index,
      101 + index,
      1 + index,
      index,
      1
    )
  );

  assert.deepEqual(aggregateBars(minutes, SEVEN_MINUTES), [
    bar(start, 100, 108, 99, 107, 28, 21, 7),
    bar(start + 7 * MINUTE_MS, 107, 115, 106, 114, 77, 70, 7),
  ]);
});

test("3M bars from 1M bars on calendar quarters", () => {
  const months = Array.from({ length: 8 }, (_, month) =>
    bar(
      Date.UTC(2026, month, 1),
      10 + month,
      20 + month,
      5 + month,
      11 + month,
      2
    )
  );

  const quarters = aggregateBars(months, QUARTER);

  assert.deepEqual(
    quarters.map((item) => item.timestamp),
    [Date.UTC(2026, 0, 1), Date.UTC(2026, 3, 1), Date.UTC(2026, 6, 1)]
  );
  assert.deepEqual(quarters[0], bar(Date.UTC(2026, 0, 1), 10, 22, 5, 13, 6));
  assert.deepEqual(quarters[1], bar(Date.UTC(2026, 3, 1), 13, 25, 8, 16, 6));
  // July and August: the quarter that is still forming.
  assert.deepEqual(quarters[2], bar(Date.UTC(2026, 6, 1), 16, 27, 11, 18, 4));
});

test("a missing 2h from 1h bars", () => {
  const day = Date.UTC(2026, 11, 22);
  const hours = Array.from({ length: 5 }, (_, index) =>
    bar(
      day + index * HOUR_MS,
      50 + index,
      52 + index,
      49 + index,
      51 + index,
      3
    )
  );

  assert.deepEqual(aggregateBars(hours, 7_200), [
    bar(day, 50, 53, 49, 52, 6),
    bar(day + 2 * HOUR_MS, 52, 55, 51, 54, 6),
    bar(day + 4 * HOUR_MS, 54, 56, 53, 55, 3),
  ]);
});

test("the live last bucket: trades continue the built bar, a later bucket starts a new one", () => {
  const start = bucketStart(Date.UTC(2026, 11, 22, 10), SEVEN_MINUTES);
  const last = bar(start, 100, 108, 99, 107, 28, 21, 7);

  const inside = applyIntervalTrade({
    currentCandle: null,
    trade: trade(start + 5 * MINUTE_MS + 30_000, 110, 2),
    interval: SEVEN_MINUTES,
    symbolKey: SYMBOL,
    lastBar: last,
  });
  assert.equal(inside.ignored, false);
  assert.deepEqual(inside.currentCandle, {
    timestamp: start,
    open: 100,
    high: 110,
    low: 99,
    close: 110,
    volume: 30,
    buy: 23,
    sell: 7,
  });

  const next = applyIntervalTrade({
    currentCandle: inside.currentCandle,
    trade: trade(start + 7 * MINUTE_MS + 1_000, 109, 1, true),
    interval: SEVEN_MINUTES,
    symbolKey: SYMBOL,
    lastBar: last,
  });
  assert.equal(next.flushedCandle?.close, 110);
  assert.deepEqual(next.currentCandle, {
    timestamp: start + 7 * MINUTE_MS,
    open: 109,
    high: 109,
    low: 109,
    close: 109,
    volume: 1,
    buy: 0,
    sell: 1,
  });

  // A trade of an earlier bucket does not rewrite it.
  const late = applyIntervalTrade({
    currentCandle: next.currentCandle,
    trade: trade(start + MINUTE_MS, 90, 1),
    interval: SEVEN_MINUTES,
    symbolKey: SYMBOL,
  });
  assert.equal(late.ignored, true);
});

test("a live trade of a quarter lands on the quarter's calendar start", () => {
  const update = applyIntervalTrade({
    currentCandle: null,
    trade: trade(Date.UTC(2026, 4, 17, 8), 12, 1),
    interval: QUARTER,
    symbolKey: SYMBOL,
  });
  assert.equal(update.currentCandle?.timestamp, Date.UTC(2026, 3, 1));
});

test("a native interval merges trades as before; a built one by its buckets", () => {
  const input = {
    currentCandle: null,
    trade: trade(Date.UTC(2026, 11, 22, 10, 3, 4), 10, 1),
    symbolKey: SYMBOL,
  };
  assert.deepEqual(
    applyPlanTrade({ ...input, plan: { kind: "native", timeframe: 60 } }),
    applyRealtimeTradeUpdate({ ...input, timeframe: 60 })
  );
  assert.equal(
    applyPlanTrade({
      ...input,
      plan: { kind: "aggregate", timeframe: 7_200, source: 3_600 },
    }).currentCandle?.timestamp,
    Date.UTC(2026, 11, 22, 10)
  );
  assert.equal(
    planBarEnd({ kind: "native", timeframe: 60 }, Date.UTC(2026, 0, 1)),
    Date.UTC(2026, 0, 1, 0, 1)
  );
  assert.equal(
    planBarEnd(
      { kind: "aggregate", timeframe: QUARTER, source: MONTH_SECONDS },
      Date.UTC(2026, 3, 1)
    ),
    Date.UTC(2026, 6, 1)
  );
});

test("native weeks follow the source's newest bar; native months use calendar months", () => {
  const week: IntervalPlan = { kind: "native", timeframe: 604_800 };
  const sourceWeek = bar(Date.UTC(2026, 11, 21), 67, 70, 63, 69, 10);
  const thursday = applyPlanTrade({
    plan: week,
    currentCandle: null,
    trade: trade(Date.UTC(2026, 11, 24, 7, 14), 69.5, 1),
    symbolKey: SYMBOL,
    lastBar: sourceWeek,
  });
  assert.equal(thursday.currentCandle?.timestamp, Date.UTC(2026, 11, 21));
  assert.equal(thursday.currentCandle?.open, 67);
  assert.equal(thursday.flushedCandle, undefined);

  const month: IntervalPlan = { kind: "native", timeframe: MONTH_SECONDS };
  const sourceMonth = bar(Date.UTC(2026, 11, 1), 50, 70, 40, 69, 100);
  const december = applyPlanTrade({
    plan: month,
    currentCandle: null,
    trade: trade(Date.UTC(2026, 11, 31, 20), 69.5, 1),
    symbolKey: SYMBOL,
    lastBar: sourceMonth,
  });
  assert.equal(december.currentCandle?.timestamp, Date.UTC(2026, 11, 1));
  assert.equal(december.currentCandle?.open, 50);

  const january = applyPlanTrade({
    plan: month,
    currentCandle: december.currentCandle,
    trade: trade(Date.UTC(2027, 0, 1, 0, 0, 5), 70, 1),
    symbolKey: SYMBOL,
    lastBar: sourceMonth,
  });
  assert.equal(january.currentCandle?.timestamp, Date.UTC(2027, 0, 1));
  assert.deepEqual(january.flushedCandle, december.currentCandle);
});
