import test from "node:test";
import assert from "node:assert/strict";

import { applyRealtimeTradeUpdate } from "./realtimeCandle.ts";

test("realtime candle updates, rolls over, and ignores late trades", () => {
  const timeframe = 60;
  const symbolKey = "EXCHANGE#BASE-QUOTE#SWAP";
  const firstTick = {
    symbol: symbolKey,
    price: 100,
    quantity: 2,
    was_buyer_maker: false,
    trade_time: 60_000,
  };

  const first = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: firstTick,
    timeframe,
    symbolKey,
    lastBar: undefined,
  });

  assert.equal(first.ignored, false);
  assert.equal(first.flushedCandle, undefined);
  assert.deepEqual(first.currentCandle, {
    timestamp: 60_000,
    open: 100,
    close: 100,
    high: 100,
    low: 100,
    buy: 2,
    sell: 0,
    volume: 2,
  });

  const secondTick = {
    symbol: symbolKey,
    price: 105,
    quantity: 3,
    was_buyer_maker: true,
    trade_time: 61_000,
  };

  const second = applyRealtimeTradeUpdate({
    currentCandle: first.currentCandle,
    trade: secondTick,
    timeframe,
    symbolKey,
    lastBar: first.currentCandle ?? undefined,
  });

  assert.equal(second.ignored, false);
  assert.equal(second.flushedCandle, undefined);
  assert.deepEqual(second.currentCandle, {
    timestamp: 60_000,
    open: 100,
    close: 105,
    high: 105,
    low: 100,
    buy: 2,
    sell: 3,
    volume: 5,
  });

  const nextMinuteTick = {
    symbol: symbolKey,
    price: 110,
    quantity: 1,
    was_buyer_maker: false,
    trade_time: 120_000,
  };

  const third = applyRealtimeTradeUpdate({
    currentCandle: second.currentCandle,
    trade: nextMinuteTick,
    timeframe,
    symbolKey,
    lastBar: second.currentCandle,
  });

  assert.equal(third.ignored, false);
  assert.deepEqual(third.flushedCandle, second.currentCandle);
  assert.deepEqual(third.currentCandle, {
    timestamp: 120_000,
    open: 110,
    close: 110,
    high: 110,
    low: 110,
    buy: 1,
    sell: 0,
    volume: 1,
  });

  const lateTick = {
    symbol: symbolKey,
    price: 90,
    quantity: 4,
    was_buyer_maker: false,
    trade_time: 119_000,
  };

  const late = applyRealtimeTradeUpdate({
    currentCandle: third.currentCandle,
    trade: lateTick,
    timeframe,
    symbolKey,
    lastBar: third.currentCandle,
  });

  assert.equal(late.ignored, true);
  assert.deepEqual(late.currentCandle, third.currentCandle);
  assert.equal(late.flushedCandle, undefined);
});

test("treats optional buy and sell fields as zero when missing", () => {
  const result = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: {
      symbol: "EXCHANGE#BASE-QUOTE#SWAP",
      price: 100,
      quantity: 2,
      was_buyer_maker: false,
      trade_time: 60_000,
    },
    timeframe: 60,
    symbolKey: "EXCHANGE#BASE-QUOTE#SWAP",
    lastBar: {
      timestamp: 60_000,
      open: 99,
      close: 99,
      high: 100,
      low: 98,
      volume: 4,
    },
  });

  assert.deepEqual(result.currentCandle, {
    timestamp: 60_000,
    open: 99,
    close: 100,
    high: 100,
    low: 98,
    buy: 2,
    sell: 0,
    volume: 6,
  });
});

test("a live trade continues the source's week, which opens on a Monday, not the epoch's Thursday", () => {
  const symbolKey = "EXCHANGE#BASE-QUOTE#SWAP";
  const week = 604_800;
  const monday = Date.UTC(2026, 11, 21);
  const sourceWeek = {
    timestamp: monday,
    open: 67.225,
    high: 69.852,
    low: 63.38,
    close: 69.296,
    volume: 10,
    buy: 6,
    sell: 4,
  };
  const tick = (trade_time: number, price: number) => ({
    symbol: symbolKey,
    price,
    quantity: 1,
    was_buyer_maker: false,
    trade_time,
  });

  const thursday = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: tick(Date.UTC(2026, 11, 24, 7, 14), 69.295),
    timeframe: week,
    symbolKey,
    lastBar: sourceWeek,
  });
  assert.equal(thursday.ignored, false);
  assert.equal(thursday.flushedCandle, undefined);
  assert.deepEqual(thursday.currentCandle, {
    ...sourceWeek,
    close: 69.295,
    volume: 11,
    buy: 7,
  });

  const nextMonday = applyRealtimeTradeUpdate({
    currentCandle: thursday.currentCandle,
    trade: tick(Date.UTC(2026, 11, 28, 0, 0, 5), 70),
    timeframe: week,
    symbolKey,
    lastBar: sourceWeek,
  });
  assert.deepEqual(nextMonday.flushedCandle, thursday.currentCandle);
  assert.equal(nextMonday.currentCandle?.timestamp, Date.UTC(2026, 11, 28));
  assert.equal(nextMonday.currentCandle?.open, 70);

  // After weeks without trades the new bar still opens on a Monday.
  const later = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: tick(Date.UTC(2027, 0, 7, 12), 71),
    timeframe: week,
    symbolKey,
    lastBar: sourceWeek,
  });
  assert.equal(later.currentCandle?.timestamp, Date.UTC(2027, 0, 4));

  // A trade before the source's newest week does not rewrite it.
  const late = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: tick(Date.UTC(2026, 11, 20, 23, 59), 60),
    timeframe: week,
    symbolKey,
    lastBar: sourceWeek,
  });
  assert.equal(late.ignored, true);
});
