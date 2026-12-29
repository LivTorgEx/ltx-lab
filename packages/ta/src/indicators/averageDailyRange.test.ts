import test from "node:test";
import assert from "node:assert/strict";

import { AverageDailyRange } from "./averageDailyRange";
import { BARS, round, U } from "./technicalsFixture.test";

test("average daily range is the SMA of high minus low", () => {
  const indicator = new AverageDailyRange(3);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    2.5,
    2.75,
    3.33333333,
    3.08333333,
    3.33333333,
    3.08333333,
    3,
    3.08333333,
    2.66666667,
    3.08333333,
    2.66666667,
    3.08333333,
    3.33333333,
    3.41666667,
    3.33333333,
    2.75,
    3.66666667,
    3.41666667,
  ]);
});
