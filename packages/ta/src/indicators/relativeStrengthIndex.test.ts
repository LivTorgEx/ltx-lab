import test from "node:test";
import assert from "node:assert/strict";

import { RelativeStrengthIndex } from "./relativeStrengthIndex";

test("RSI smooths up and down moves with an RMA", () => {
  const rsi = new RelativeStrengthIndex(2);
  const values = [10, 12, 11, 13, 13].map((close) => rsi.next({ close }));

  // Bar 1 has no change: up = down = 0, so 0 / 0.
  assert.ok(Number.isNaN(values[0]));
  // k = 0.5. up/down: (1, 0), (0.5, 0.5), (1.25, 0.25), (0.625, 0.125)
  assert.equal(values[1], 100);
  assert.equal(values[2], 50);
  assert.equal(values[3], 125 / 1.5);
  assert.equal(values[4], 62.5 / 0.75);
});

test("RSI stays NaN while the smoothed history has no movement", () => {
  const rsi = new RelativeStrengthIndex(3);
  const values = [5, 5, 5].map((close) => rsi.next({ close }));
  assert.ok(values.every((value) => Number.isNaN(value)));
});
