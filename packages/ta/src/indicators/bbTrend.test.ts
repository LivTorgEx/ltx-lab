import test from "node:test";
import assert from "node:assert/strict";

import { BbTrend } from "./bbTrend";
import { BARS, round, U } from "./technicalsFixture.test";

test("BBTrend compares the short and long Bollinger Bands", () => {
  const indicator = new BbTrend(3, 6, 2);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    13.48115118,
    20,
    8.47583581,
    19.60784314,
    16.66666667,
    11.11111111,
    -3.20779318,
    -2.36303255,
    -11.8624467,
    1.92307692,
    8.58806384,
    20,
    10.34482759,
    0.1658025,
    -4.76190476,
  ]);
});
