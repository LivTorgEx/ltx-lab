import test from "node:test";
import assert from "node:assert/strict";

import { SmoothedMovingAverage } from "./smoothedMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("SMMA starts at the SMA of the first three closes, then (prev·2 + x) / 3", () => {
  const smma = new SmoothedMovingAverage(3);
  assert.deepEqual(round(closes.map((close) => smma.next(close))), [
    undefined,
    undefined,
    11.33333333,
    11.55555556,
    12.7037037,
    13.13580247,
    14.09053498,
    15.39368999,
    15.92912666,
    16.95275111,
  ]);
});
