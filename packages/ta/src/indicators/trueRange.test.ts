import test from "node:test";
import assert from "node:assert/strict";

import { AverageTrueRange } from "./averageTrueRange";
import { NormalizedAverageTrueRange } from "./normalizedAverageTrueRange";
import { TrueRange } from "./trueRange";

const BARS = [
  { high: 10, low: 8, close: 9 },
  { high: 12, low: 9, close: 11 },
  { high: 11, low: 7, close: 8 },
  { high: 9, low: 8.5, close: 9 },
];

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

test("true range extends high − low to the previous close", () => {
  const tr = new TrueRange();
  // 10−8; max(3, |12−9|, |9−9|); max(4, |11−11|, |7−11|); max(0.5, |9−8|, …)
  assert.deepEqual(
    BARS.map((bar) => tr.next(bar)),
    [2, 3, 4, 1]
  );
});

test("true range of plain numbers is the absolute change", () => {
  const tr = new TrueRange();
  assert.deepEqual(
    [5, 7, 4].map((value) => tr.next(value)),
    [0, 2, 3]
  );
});

test("ATR is the RMA of the true range", () => {
  const atr = new AverageTrueRange(2);
  // k = 0.5 over TR 2, 3, 4, 1
  assert.deepEqual(
    BARS.map((bar) => atr.next(bar)),
    [2, 2.5, 3.25, 2.125]
  );
});

test("NATR is ATR / close × 100 with drop and gain against its extremes", () => {
  const natr = new NormalizedAverageTrueRange(2);
  const values = BARS.map((bar) => natr.next(bar));

  const expectedNatr = [200 / 9, 250 / 11, 40.625, 212.5 / 9];
  values.forEach((value, index) => {
    near(value.natr, expectedNatr[index] ?? Number.NaN);
  });
  assert.deepEqual(
    values.map((value) => value.atr),
    [2, 2.5, 3.25, 2.125]
  );
  // drop = (max − natr) / max and gain = (natr − min) / min over 2 bars.
  near(values[3]?.drop ?? Number.NaN, (40.625 - 212.5 / 9) / 40.625);
  near(values[1]?.gain ?? Number.NaN, (250 / 11 - 200 / 9) / (200 / 9));
  near(values[2]?.gain ?? Number.NaN, (40.625 - 250 / 11) / (250 / 11));
  assert.equal(values[0]?.drop, 0);
  assert.equal(values[3]?.gain, 0);
});
