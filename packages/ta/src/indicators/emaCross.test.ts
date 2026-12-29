import test from "node:test";
import assert from "node:assert/strict";

import { EmaCross } from "./emaCross";

test("EMA cross reports both EMAs and marks trend flips", () => {
  const cross = new EmaCross(1, 3);
  // Fast EMA(1) = close; slow EMA(3) has k = 0.5.
  const values = [10, 8, 12, 13].map((close) => cross.next({ close }));

  assert.deepEqual(values, [
    { emaFast: 10, emaSlow: 10, cross: 10 }, // first bar: long
    { emaFast: 8, emaSlow: 9, cross: 8 }, // slow above fast: short
    { emaFast: 12, emaSlow: 10.5, cross: 12 }, // back to long
    { emaFast: 13, emaSlow: 11.75, cross: undefined }, // still long
  ]);
});
