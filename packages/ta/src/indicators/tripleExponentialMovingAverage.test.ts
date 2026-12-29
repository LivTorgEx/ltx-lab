import test from "node:test";
import assert from "node:assert/strict";

import { TripleExponentialMovingAverage } from "./tripleExponentialMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("TEMA is 3·(EMA1 − EMA2) + EMA3", () => {
  const tema = new TripleExponentialMovingAverage(3);
  assert.deepEqual(
    round(closes.map((close) => tema.next(close))),
    [
      10, 10.875, 12.8125, 12.3125, 14.71875, 14.3203125, 15.85546875,
      17.8828125, 17.34765625, 18.84130859,
    ]
  );
});
