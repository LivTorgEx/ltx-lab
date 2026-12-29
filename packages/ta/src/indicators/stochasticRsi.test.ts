import test from "node:test";
import assert from "node:assert/strict";

import { StochasticRsi } from "./stochasticRsi";
import { BARS, round, U } from "./technicalsFixture.test";

test("Stochastic RSI smooths the stochastic of the RSI", () => {
  const indicator = new StochasticRsi(2, 2, 3, 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.k)), [
    U,
    U,
    U,
    U,
    U,
    U,
    31.57142857,
    81.57142857,
    50,
    31.78340517,
    31.78340517,
    0,
    0,
    50,
    100,
    100,
    50,
    0,
    50,
    100,
  ]);
  assert.deepEqual(round(rows.map((row) => row.d)), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    56.57142857,
    65.78571429,
    40.89170259,
    31.78340517,
    15.89170259,
    0,
    25,
    75,
    100,
    75,
    25,
    25,
    75,
  ]);
});
