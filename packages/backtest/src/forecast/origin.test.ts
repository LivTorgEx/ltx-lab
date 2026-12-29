import assert from "node:assert/strict";
import { test } from "node:test";

import { forecastOrigin } from "./origin";
import type { Candle } from "@ltx-lab/ta";

const MINUTE = 60_000;
/** The entry: 30 Sep 2025 12:00:30 UTC; the 12:00 bar is forming. */
const NOW = Date.UTC(2025, 8, 30, 12, 0, 30);
const FORMING = Date.UTC(2025, 8, 30, 12);

function bar(timestamp: number, close: number): Candle {
  return {
    timestamp,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1,
  };
}

/** Bars of `[NOW − 5 min, NOW + 2 min)` up to `newest`. */
function fetched(newest: number): Candle[] {
  const first = FORMING - 4 * MINUTE;
  const candles: Candle[] = [];
  for (let time = first; time <= newest; time += MINUTE) {
    candles.push(bar(time, 100 + (time - first) / MINUTE));
  }
  return candles;
}

test("the newest bar counts as forming; T0 and P0 are the newest remaining bar", () => {
  assert.ok(NOW > FORMING);
  assert.deepEqual(forecastOrigin(fetched(FORMING)), {
    time: FORMING - MINUTE,
    price: 103,
  });
});

test("a store that lags one bar gives T0 one bar older", () => {
  assert.deepEqual(forecastOrigin(fetched(FORMING - MINUTE)), {
    time: FORMING - 2 * MINUTE,
    price: 102,
  });
});

test("the order of the bars does not matter; a repeated newest time is one bar", () => {
  const candles = fetched(FORMING);
  const newest = candles[candles.length - 1];
  assert.ok(newest !== undefined);
  assert.deepEqual(forecastOrigin([...candles, newest].reverse()), {
    time: FORMING - MINUTE,
    price: 103,
  });
});

test("fewer than two bars give no origin", () => {
  assert.equal(forecastOrigin([]), null);
  assert.equal(forecastOrigin([bar(FORMING, 100)]), null);
  assert.equal(forecastOrigin([bar(FORMING, 100), bar(FORMING, 101)]), null);
});
