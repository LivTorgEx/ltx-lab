import test from "node:test";
import assert from "node:assert/strict";

import { MoneyFlowIndex } from "./moneyFlowIndex";

test("MFI sums the signed money flows of the last period bars", () => {
  const mfi = new MoneyFlowIndex(3);
  const values = [
    { high: 11, low: 9, close: 10, volume: 100 }, // tp 10: first bar → 50
    { high: 13, low: 11, close: 12, volume: 100 }, // tp 12 up: +1200
    { high: 12, low: 10, close: 11, volume: 200 }, // tp 11 down: −2200
    { high: 14, low: 12, close: 13, volume: 100 }, // tp 13 up: +1300
    { high: 14, low: 12, close: 13, volume: 50 }, // tp 13 flat: 0
    { high: 13, low: 11, close: 12, volume: 100 }, // tp 12 down: −1200
  ].map((bar) => mfi.next(bar));

  assert.deepEqual(values, [
    50,
    100,
    (1200 / 3400) * 100,
    (2500 / 4700) * 100,
    (1300 / 3500) * 100,
    (1300 / 2500) * 100,
  ]);
});

test("a bar without volume carries no money flow", () => {
  const mfi = new MoneyFlowIndex(2);
  const values = [
    { high: 11, low: 9, close: 10 },
    { high: 13, low: 11, close: 12 },
  ].map((bar) => mfi.next(bar));
  assert.equal(values[0], 50);
  assert.ok(Number.isNaN(values[1]));
});
