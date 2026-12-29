import test from "node:test";
import assert from "node:assert/strict";

import { DoubleExponentialMovingAverage } from "./doubleExponentialMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("DEMA is 2·EMA − EMA(EMA) with both EMAs seeded by the first close", () => {
  const dema = new DoubleExponentialMovingAverage(3);
  assert.deepEqual(
    round(closes.map((close) => dema.next(close))),
    [
      10, 10.75, 12.5, 12.3125, 14.4375, 14.359375, 15.75, 17.66015625,
      17.47265625, 18.80761719,
    ]
  );
});
