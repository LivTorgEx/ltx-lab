import test from "node:test";
import assert from "node:assert/strict";

import { MeanReversionChannel } from "./meanReversionChannel";
import { Supersmoother } from "./supersmoother";

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

// Super smoother coefficients for period 4.
const C1 = 0.8160047201671361;
const C2 = 0.2924479447673371;
const C3 = -0.10845266493447327;

test("super smoother: empty history counts as 0", () => {
  const ss = new Supersmoother(4);
  const values = [10, 12, 9].map((value) => ss.next(value));
  near(values[0] ?? Number.NaN, C1 * 10);
  near(values[1] ?? Number.NaN, C1 * 12 + C2 * C1 * 10);
  near(
    values[2] ?? Number.NaN,
    C1 * 9 + C2 * (C1 * 12 + C2 * C1 * 10) + C3 * C1 * 10
  );
});

test("MRC bands are mean ± smoothed true range × multiplier × π", () => {
  const mrc = new MeanReversionChannel(4, 1, 1.77, 2.415, 3.04);
  const values = [
    { high: 10, low: 8, close: 9 },
    { high: 12, low: 9, close: 11 },
    { high: 11, low: 7, close: 8 },
    { high: 9, low: 8.5, close: 9 },
  ].map((bar) => mrc.next(bar));

  const meanLine = [
    7.344042481504225, 10.851800478449377, 9.44914667655179, 8.79451853894736,
  ];
  const meanRange = [
    1.6320094403342722, 2.925291967168058, 3.9425187313087737,
    1.6517305107943328,
  ];
  values.forEach((value, index) => {
    const mean = meanLine[index] ?? Number.NaN;
    const range = meanRange[index] ?? Number.NaN;
    near(value.meanLine, mean);
    near(value.upInner, mean + range * Math.PI);
    near(value.downInner, mean - range * Math.PI);
    near(value.upSmall, mean + range * 1.77 * Math.PI);
    near(value.downSmall, mean - range * 1.77 * Math.PI);
    near(value.upOuter, mean + range * 2.415 * Math.PI);
    near(value.downOuter, mean - range * 2.415 * Math.PI);
    near(value.upBig, mean + range * 3.04 * Math.PI);
    near(value.downBig, mean - range * 3.04 * Math.PI);
  });
});
