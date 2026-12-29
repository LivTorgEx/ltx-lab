import test from "node:test";
import assert from "node:assert/strict";

import type { Candle } from "@ltx-lab/ta";
import { createIndicatorConfig } from "./catalog";
import type { IndicatorConfig } from "./catalog";
import { calculateSeries, requiredHistory } from "./series";

function config(name: string, parameters: number[]): IndicatorConfig {
  const result = createIndicatorConfig(name, parameters);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.config;
}

function closes(values: number[]): Candle[] {
  return values.map((close, index) => ({
    timestamp: index * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  }));
}

test("rows are null until the largest whole-number parameter is reached", () => {
  // EMA(3), k = 0.5, seeded with the first close of the window.
  assert.deepEqual(
    calculateSeries(closes([1, 2, 3, 4, 5]), config("ema", [3])),
    [null, null, { value: 2.25 }, { value: 3.125 }, { value: 4.0625 }]
  );
});

test("required history is the largest whole-number parameter", () => {
  assert.equal(requiredHistory(config("ema", [9])), 9);
  assert.equal(requiredHistory(config("stoch", [5, 1, 8])), 8);
  assert.equal(requiredHistory(config("emacross", [9, 26])), 26);
  assert.equal(requiredHistory(config("sar", [4, 0.02, 0.2])), 4);
  // Whole-number `number` parameters count too, as in the live bot.
  assert.equal(requiredHistory(config("sar", [2, 1, 3])), 3);
  assert.equal(requiredHistory(config("chandelierexit", [22, 3])), 22);
  assert.equal(requiredHistory(config("chandelierexit", [2, 3.5])), 2);
  assert.equal(requiredHistory(config("candle", [])), 0);
});

test("the warm-up length follows the required history", () => {
  const bars = closes([1, 2, 3, 4, 5, 6]);
  const warmUp = (name: string, parameters: number[]) =>
    calculateSeries(bars, config(name, parameters)).findIndex(
      (row) => row !== null
    );

  assert.equal(warmUp("stoch", [2, 1, 4]), 3);
  assert.equal(warmUp("sar", [3, 0.02, 0.2]), 2);
  assert.equal(warmUp("chandelierexit", [5]), 4);
  assert.equal(warmUp("candle", []), 0);
  // Longer than the window: every row stays null.
  assert.equal(warmUp("ema", [7]), -1);
});

test("a series is seeded at the window start", () => {
  // EMA(3), k = 0.5. Over [10, 2, 4, 6, 8]: 10, 6, 5, 5.5, 6.75.
  const full = calculateSeries(closes([10, 2, 4, 6, 8]), config("ema", [3]));
  // Over the last three bars only: 4, 5, 6.5.
  const window = calculateSeries(closes([4, 6, 8]), config("ema", [3]));
  assert.deepEqual(full[4], { value: 6.75 });
  assert.deepEqual(window[2], { value: 6.5 });
});

test("non-finite outputs are null inside a row; the row stays present", () => {
  // RSI of a flat market is 0 / 0.
  const rsi = calculateSeries(closes([5, 5, 5]), config("rsi", [2]));
  assert.deepEqual(rsi, [null, { value: null }, { value: null }]);
});

test("an empty window gives an empty series", () => {
  assert.deepEqual(calculateSeries([], config("ema", [3])), []);
});
