import assert from "node:assert/strict";
import { test } from "node:test";

import { chartStudies, type ChartStudyBar } from "./agentStudies";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 1);

/** One-minute bars from T0 with these closes, each 1 high to low. */
function bars(closes: readonly number[], forecast = false): ChartStudyBar[] {
  return closes.map((close, index) => ({
    time: new Date(T0 + index * MINUTE).toISOString(),
    high: close + 0.5,
    low: close - 0.5,
    close,
    ...(forecast ? { forecast: true } : {}),
  }));
}

/** Up to 20, down to 10, up to 18, then down to 14 and a little up: the last low is not final. */
const REAL = bars([
  10, 12, 14, 16, 18, 20, 18, 16, 14, 12, 10, 12, 14, 16, 18, 17, 16, 15, 14,
  15,
]);
/** Forecast candles after the real bars, falling far below them. */
const FORECAST = bars([13, 11, 9, 7, 5, 3], true).map((bar, index) => ({
  ...bar,
  time: new Date(T0 + (REAL.length + index) * MINUTE).toISOString(),
}));

const SWINGS = { threshold: 5, depth: 4 };

test("the swings are the ZigZag's, oldest first, with the newest one not confirmed", () => {
  assert.deepEqual(chartStudies(REAL, { swings: SWINGS }).swings, [
    {
      time: "2026-01-01T00:05:00.000Z",
      price: 20.5,
      kind: "high",
      confirmed: true,
    },
    {
      time: "2026-01-01T00:10:00.000Z",
      price: 9.5,
      kind: "low",
      confirmed: true,
    },
    {
      time: "2026-01-01T00:14:00.000Z",
      price: 18.5,
      kind: "high",
      confirmed: true,
    },
    {
      time: "2026-01-01T00:18:00.000Z",
      price: 13.5,
      kind: "low",
      confirmed: false,
    },
  ]);
});

test("the studies leave the forecast candles out", () => {
  const request = { atr14: true, swings: SWINGS };
  const real = chartStudies(REAL, request);

  assert.deepEqual(chartStudies([...REAL, ...FORECAST], request), real);
  // Read as real bars, the same candles would move both studies.
  const asReal = FORECAST.map(({ time, high, low, close }) => ({
    time,
    high,
    low,
    close,
  }));
  const moved = chartStudies([...REAL, ...asReal], request);
  assert.notEqual(moved.atr14, real.atr14);
  assert.notDeepEqual(moved.swings, real.swings);
});

test("only the asked studies are computed, and the ATR needs a real bar", () => {
  assert.deepEqual(chartStudies(REAL, {}), { atr14: null, swings: [] });
  assert.equal(typeof chartStudies(REAL, { atr14: true }).atr14, "number");
  assert.deepEqual(chartStudies(FORECAST, { atr14: true, swings: SWINGS }), {
    atr14: null,
    swings: [],
  });
});
