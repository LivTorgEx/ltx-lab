import test from "node:test";
import assert from "node:assert/strict";

import { CommodityChannelIndex } from "./commodityChannelIndex";

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

test("CCI uses the mean absolute deviation of the typical price", () => {
  const cci = new CommodityChannelIndex(3);
  // Typical prices 10, 13, 16, 13.
  const values = [
    { high: 11, low: 9, close: 10 },
    { high: 14, low: 12, close: 13 },
    { high: 17, low: 15, close: 16 },
    { high: 14, low: 12, close: 13 },
  ].map((bar) => cci.next(bar));

  // [10]: no deviation.
  assert.equal(values[0], 0);
  // [10, 13]: mean 11.5, MD 1.5 → 1.5 / 0.0225.
  near(values[1] ?? Number.NaN, 1.5 / (0.015 * 1.5));
  // [10, 13, 16]: mean 13, MD 2 → 3 / 0.03.
  near(values[2] ?? Number.NaN, 100);
  // [13, 16, 13]: mean 14, MD 4/3 → −1 / 0.02.
  near(values[3] ?? Number.NaN, -50);
});

test("CCI of a flat window is 0 even when the mean does not round back", () => {
  const cci = new CommodityChannelIndex(7);
  // tp = 60.48, but the sum of seven 60.48 divided by 7 is 60.480000000000004:
  // a sum-based check would see a tiny deviation and report about −66.7.
  const bar = { high: 61.21, low: 59.71, close: 60.52 };
  const values = Array.from({ length: 9 }, () => cci.next(bar));
  assert.deepEqual(values, [0, 0, 0, 0, 0, 0, 0, 0, 0]);
});
