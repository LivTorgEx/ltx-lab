import test from "node:test";
import assert from "node:assert/strict";

import { Accumulator } from "./accumulator";
import { ExponentialMovingAverage } from "./exponentialMovingAverage";
import { RelativeMovingAverage } from "./relativeMovingAverage";
import { SimpleMovingAverage } from "./simpleMovingAverage";

function feed(indicator: { next(input: number): number }, inputs: number[]) {
  return inputs.map((input) => indicator.next(input));
}

test("EMA uses k = 2/(n+1) and seeds with the first input", () => {
  // k = 0.5: 1, 0.5·2 + 0.5·1, 0.5·3 + 0.5·1.5, …
  assert.deepEqual(
    feed(new ExponentialMovingAverage(3), [1, 2, 3, 4, 5]),
    [1, 1.5, 2.25, 3.125, 4.0625]
  );
});

test("RMA uses k = 1/n and seeds with the first input", () => {
  // k = 0.25: 4, 0.25·8 + 0.75·4 = 5, 0.75·5 = 3.75, 1 + 0.75·3.75
  assert.deepEqual(
    feed(new RelativeMovingAverage(4), [4, 8, 0, 4]),
    [4, 5, 3.75, 3.8125]
  );
});

test("SMA divides the rolling sum by the period, also during warm-up", () => {
  assert.deepEqual(
    feed(new SimpleMovingAverage(3), [3, 6, 9, 12]),
    [1, 3, 6, 9]
  );
});

test("accumulator keeps the sum of the last period inputs", () => {
  assert.deepEqual(feed(new Accumulator(2), [1, 2, 3, 10]), [1, 3, 5, 13]);
});
