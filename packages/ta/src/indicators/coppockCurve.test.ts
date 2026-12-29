import test from "node:test";
import assert from "node:assert/strict";

import { CoppockCurve } from "./coppockCurve";
import { BARS, round, U } from "./technicalsFixture.test";

test("Coppock curve is the WMA of two rates of change", () => {
  const indicator = new CoppockCurve(3, 4, 2);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    U,
    40.41569542,
    56.52347652,
    40.93940781,
    40.25793651,
    26.21167912,
    -0.44453454,
    -20.11882238,
    -16.09871288,
    16.05822153,
    41.4918014,
    36.50054466,
    12.15044351,
    13.70472751,
    25.84672465,
  ]);
});
