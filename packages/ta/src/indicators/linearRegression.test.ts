import test from "node:test";
import assert from "node:assert/strict";

import { LeastSquaresMovingAverage } from "./leastSquaresMovingAverage";
import { LinearRegression } from "./linearRegression";

test("linear regression returns the fitted value at the newest point", () => {
  const regression = new LinearRegression(3);
  // [1, 3, 5] lies on a line; [3, 5, 4]: slope 0.5, mean 4 → 4.5.
  assert.deepEqual(
    [1, 3, 5, 4].map((value) => regression.next(value)),
    [undefined, undefined, 5, 4.5]
  );
});

test("LSMA reads the close of a bar", () => {
  const lsma = new LeastSquaresMovingAverage(2);
  assert.deepEqual(
    [{ close: 2 }, { close: 4 }, 3].map((input) => lsma.next(input)),
    [undefined, 4, 3]
  );
});
