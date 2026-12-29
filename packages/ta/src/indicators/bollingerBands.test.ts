import test from "node:test";
import assert from "node:assert/strict";

import { BollingerBands } from "./bollingerBands";

function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

test("bands are mean ± 2 population standard deviations", () => {
  const bands = new BollingerBands(3, 2);
  const values = [1, 2, 3, 4, 10].map((close) => bands.next(close));

  // Window [1]: mean 1, SD 0.
  assert.deepEqual(values[0], {
    average: 1,
    upper: 1,
    lower: 1,
    deviation: 0,
  });
  // Window [1, 2]: mean 1.5, SD 0.5.
  assert.deepEqual(values[1], {
    average: 1.5,
    upper: 2.5,
    lower: 0.5,
    deviation: 0.5,
  });
  // Window [1, 2, 3]: mean 2, SD √(2/3).
  near(values[2]?.average ?? Number.NaN, 2);
  near(values[2]?.deviation ?? Number.NaN, Math.sqrt(2 / 3));
  near(values[2]?.upper ?? Number.NaN, 2 + 2 * Math.sqrt(2 / 3));
  // Window [2, 3, 4]: mean 3, SD √(2/3).
  near(values[3]?.average ?? Number.NaN, 3);
  near(values[3]?.lower ?? Number.NaN, 3 - 2 * Math.sqrt(2 / 3));
  // Window [3, 4, 10]: mean 17/3, squared deviations (64 + 25 + 169)/9 → SD √(258/27).
  near(values[4]?.average ?? Number.NaN, 17 / 3);
  near(values[4]?.deviation ?? Number.NaN, Math.sqrt(258 / 27));
  near(values[4]?.upper ?? Number.NaN, 17 / 3 + 2 * Math.sqrt(258 / 27));
});

test("a flat window has zero width", () => {
  const bands = new BollingerBands(4, 2);
  const values = [7, 9, 5, 7, 7, 7, 7, 7].map((close) => bands.next(close));
  const last = values[values.length - 1];
  assert.equal(last?.deviation, 0);
  assert.equal(last?.upper, 7);
  assert.equal(last?.lower, 7);
});

test("long series match a direct two-pass computation", () => {
  const period = 20;
  const bands = new BollingerBands(period, 2);
  const closes: number[] = [];
  let price = 60_000;
  for (let index = 0; index < 5_000; index++) {
    price += Math.sin(index / 7) * 35 + Math.cos(index / 3) * 12;
    closes.push(price);
  }

  closes.forEach((close, index) => {
    const output = bands.next(close);
    const window = closes.slice(Math.max(0, index - period + 1), index + 1);
    const mean = window.reduce((sum, value) => sum + value, 0) / window.length;
    const variance =
      window.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      window.length;
    near(output.average, mean, 1e-12);
    near(output.deviation, Math.sqrt(variance), 1e-6);
  });
});
