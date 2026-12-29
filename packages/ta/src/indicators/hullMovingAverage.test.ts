import test from "node:test";
import assert from "node:assert/strict";

import { HullMovingAverage } from "./hullMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("HMA(4) is WMA(2·WMA(x, 2) − WMA(x, 4), 2)", () => {
  const hma = new HullMovingAverage(4);
  assert.deepEqual(round(closes.map((close) => hma.next(close))), [
    undefined,
    undefined,
    undefined,
    undefined,
    14.05555556,
    14.81111111,
    15.53333333,
    17.53333333,
    18.03333333,
    18.46666667,
  ]);
});
