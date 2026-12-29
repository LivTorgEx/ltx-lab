import test from "node:test";
import assert from "node:assert/strict";

import { AdvanceDeclineRatioBars } from "./advanceDeclineRatioBars";
import { BARS, round, U } from "./technicalsFixture.test";

test("the ratio of up bars to down bars over the window", () => {
  const indicator = new AdvanceDeclineRatioBars(4);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    3,
    3,
    1,
    1,
    3,
    1,
    3,
    1,
    0.33333333,
    0.33333333,
    0.33333333,
    1,
    3,
    3,
    1,
    1,
    1,
  ]);
});
