import test from "node:test";
import assert from "node:assert/strict";

import { Stochastic } from "./stochastic";

test("stochastic smooths fast %K and %D with SMAs", () => {
  const stoch = new Stochastic(3, 1, 2);
  const values = [
    { high: 10, low: 8, close: 9 }, // range 8..10 → 50
    { high: 12, low: 9, close: 11 }, // range 8..12 → 75
    { high: 11, low: 7, close: 8 }, // range 7..12 → 20
    { high: 9, low: 8, close: 8.5 }, // range 7..12 → 30
  ].map((bar) => stoch.next(bar));

  assert.deepEqual(
    values.map((value) => value.k),
    [50, 75, 20, 30]
  );
  // SMA(2) of %K, divided by 2 from the first bar on.
  assert.deepEqual(
    values.map((value) => value.d),
    [25, 62.5, 47.5, 25]
  );
});

test("a window without range gives 50 and later values stay finite", () => {
  const stoch = new Stochastic(2, 1, 1);
  const values = [
    { high: 5, low: 5, close: 5 },
    { high: 5, low: 5, close: 5 },
    { high: 7, low: 5, close: 6 },
    { high: 8, low: 6, close: 8 },
  ].map((bar) => stoch.next(bar));

  assert.deepEqual(
    values.map((value) => value.k),
    [50, 50, 50, 100]
  );
});
