import test from "node:test";
import assert from "node:assert/strict";

import { Maximum } from "./maximum";
import { Minimum } from "./minimum";

test("maximum tracks the highest of the last period inputs", () => {
  const max = new Maximum(3);
  assert.deepEqual(
    [1, 5, 3, 2, 1, 0].map((value) => max.next(value)),
    [1, 5, 5, 5, 3, 2]
  );
});

test("minimum tracks the lowest of the last period inputs", () => {
  const min = new Minimum(3);
  assert.deepEqual(
    [5, 1, 3, 4, 6, 7].map((value) => min.next(value)),
    [5, 1, 1, 1, 3, 4]
  );
});

test("a bar contributes its high to the maximum and its low to the minimum", () => {
  const max = new Maximum(2);
  const min = new Minimum(2);
  const bars = [
    { high: 10, low: 8 },
    { high: 12, low: 9 },
    { high: 11, low: 7 },
  ];
  assert.deepEqual(
    bars.map((bar) => max.next(bar)),
    [10, 12, 12]
  );
  assert.deepEqual(
    bars.map((bar) => min.next(bar)),
    [8, 8, 7]
  );
});
