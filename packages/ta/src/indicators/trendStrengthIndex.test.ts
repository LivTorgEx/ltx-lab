import test from "node:test";
import assert from "node:assert/strict";

import { TrendStrengthIndex } from "./trendStrengthIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("trend strength index correlates the close with the bar index", () => {
  const indicator = new TrendStrengthIndex(5);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    0.90419443,
    0.8,
    0.8,
    0.91923882,
    0.8,
    0.90419443,
    0.69337525,
    -0.41602515,
    -0.7,
    -0.7,
    0.41099747,
    0.91627083,
    0.7878386,
    0.1,
    0.1,
    0.533745,
  ]);
});
