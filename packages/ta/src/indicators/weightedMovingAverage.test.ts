import test from "node:test";
import assert from "node:assert/strict";

import { WeightedMovingAverage } from "./weightedMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("WMA weighs the newest of three closes 3, then 2 and 1, over 6", () => {
  // Bar 2: (10·1 + 11·2 + 13·3) / 6 = 71 / 6.
  const wma = new WeightedMovingAverage(3);
  assert.deepEqual(round(closes.map((close) => wma.next(close))), [
    undefined,
    undefined,
    11.83333333,
    12.16666667,
    13.66666667,
    14,
    15.16666667,
    16.66666667,
    17.16666667,
    18.16666667,
  ]);
});
