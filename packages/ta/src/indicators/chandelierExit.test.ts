import test from "node:test";
import assert from "node:assert/strict";

import { ChandelierExit } from "./chandelierExit";

test("chandelier exit offsets the period high and low by ATR × multiplier", () => {
  const exit = new ChandelierExit(2, 3);
  const values = [
    { high: 10, low: 8, close: 9 },
    { high: 12, low: 9, close: 11 },
    { high: 11, low: 7, close: 8 },
    { high: 9, low: 8.5, close: 9 },
  ].map((bar) => exit.next(bar));

  // ATR(2) = 2, 2.5, 3.25, 2.125; 2-bar high 10, 12, 12, 11; low 8, 8, 7, 7.
  assert.deepEqual(values, [
    { long: 4, short: 14 },
    { long: 4.5, short: 15.5 },
    { long: 2.25, short: 16.75 },
    { long: 4.625, short: 13.375 },
  ]);
});
