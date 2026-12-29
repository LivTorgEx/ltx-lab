import test from "node:test";
import assert from "node:assert/strict";

import { BalanceOfPower } from "./balanceOfPower";
import { BARS, round } from "./technicalsFixture.test";

test("balance of power is the body over the range", () => {
  const indicator = new BalanceOfPower();
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(values),
    [
      0.33333333, 0.4, 0.57142857, -0.44444444, 0.70588235, -0.36363636,
      0.66666667, 0.57142857, -0.4, 0.61538462, -0.44444444, -0.53333333, -0.5,
      0.57142857, 0.66666667, 0.44444444, -0.61538462, -0.36363636, 0.8, 0.4,
    ]
  );
});
