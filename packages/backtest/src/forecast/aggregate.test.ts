import assert from "node:assert/strict";
import { test } from "node:test";

import { aggregateCandles, candleBucket } from "./aggregate";
import type { Candle } from "@ltx-lab/ta";

const MINUTE = 60_000;
/** 30 Sep 2025 12:00 UTC: on every bucket boundary up to 1 day. */
const HOUR_START = Date.UTC(2025, 8, 30, 12);

function minute(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  split = true
): Candle {
  return {
    timestamp: HOUR_START + index * MINUTE,
    open,
    high,
    low,
    close,
    volume,
    ...(split ? { qty_buy: volume / 4, qty_sell: (3 * volume) / 4 } : {}),
  };
}

test("bars bucket on the epoch grid of their timeframe", () => {
  assert.equal(
    candleBucket(HOUR_START + 7 * MINUTE, 300),
    HOUR_START + 5 * MINUTE
  );
  assert.equal(candleBucket(HOUR_START + 59 * MINUTE, 3600), HOUR_START);
  assert.equal(candleBucket(HOUR_START, 3600), HOUR_START);
});

test("a timeframe bar takes first open, extremes, last close and summed volume", () => {
  const minutes = [
    minute(0, 100, 101, 99, 100.5, 4),
    minute(1, 100.5, 103, 100, 102, 8),
    minute(2, 102, 102.5, 97, 98, 12),
    minute(3, 98, 99, 96.5, 97, 4),
    minute(4, 97, 98, 96, 97.5, 4),
  ];
  assert.deepEqual(
    aggregateCandles(minutes, 300, {
      start: HOUR_START,
      end: HOUR_START + 5 * MINUTE,
    }),
    [
      {
        timestamp: HOUR_START,
        open: 100,
        high: 103,
        low: 96,
        close: 97.5,
        volume: 32,
        qty_buy: 8,
        qty_sell: 24,
      },
    ]
  );
});

test("a bar straddling T0 mixes real and synthetic 1m bars; a bar open at the end is not built", () => {
  // Real bars 0–2 (T0 = bar 2), synthetic bars 3–11 without a taker split.
  const real = [
    minute(0, 100, 101, 99, 100, 10),
    minute(1, 100, 100.5, 98, 99, 10),
    minute(2, 99, 99.5, 97, 98, 10),
  ];
  const synthetic = Array.from({ length: 9 }, (_, index) =>
    minute(
      index + 3,
      98 + index,
      99.5 + index,
      97.5 + index,
      99 + index,
      2,
      false
    )
  );
  const bars = aggregateCandles([...real, ...synthetic], 300, {
    start: HOUR_START,
    end: HOUR_START + 12 * MINUTE,
  });
  assert.deepEqual(
    bars.map((bar) => [bar.timestamp, bar.open, bar.high, bar.low, bar.close]),
    [
      [HOUR_START, 100, 101, 97, 100],
      [HOUR_START + 5 * MINUTE, 100, 105.5, 99.5, 105],
    ]
  );
  const [straddling] = bars;
  assert.ok(straddling !== undefined);
  assert.equal(straddling.volume, 34);
  // One member without a taker split leaves the bar without one.
  assert.equal(straddling.qty_buy, undefined);
  assert.equal(straddling.qty_sell, undefined);
});

test("buckets that open before the window start are not built", () => {
  const minutes = Array.from({ length: 10 }, (_, index) =>
    minute(index, 100, 101, 99, 100, 1)
  );
  assert.deepEqual(
    aggregateCandles(minutes.slice(2), 300, {
      start: HOUR_START + 5 * MINUTE,
      end: HOUR_START + 10 * MINUTE,
    }).map((bar) => bar.timestamp),
    [HOUR_START + 5 * MINUTE]
  );
});
