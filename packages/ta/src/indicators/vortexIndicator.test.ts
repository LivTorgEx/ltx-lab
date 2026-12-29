import test from "node:test";
import assert from "node:assert/strict";

import { VortexIndicator } from "./vortexIndicator";
import { BARS, round, U } from "./technicalsFixture.test";

test("vortex sums the cross-bar moves over the true range", () => {
  const indicator = new VortexIndicator(4);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(rows.map((row) => row.plus)), [
    U,
    U,
    U,
    U,
    1.2,
    1.31372549,
    1.24489796,
    1.2962963,
    1.42553191,
    1.24489796,
    1.34782609,
    1,
    0.82222222,
    0.82608696,
    0.92727273,
    1.32653061,
    1.2962963,
    1.23529412,
    1.0754717,
    1.14814815,
  ]);
  assert.deepEqual(round(rows.map((row) => row.minus)), [
    U,
    U,
    U,
    U,
    0.58,
    0.66666667,
    0.79591837,
    0.61111111,
    0.72340426,
    0.71428571,
    0.7173913,
    0.9787234,
    1.22222222,
    1.15217391,
    0.90909091,
    0.79591837,
    0.61111111,
    0.82352941,
    0.88679245,
    0.83333333,
  ]);
});
