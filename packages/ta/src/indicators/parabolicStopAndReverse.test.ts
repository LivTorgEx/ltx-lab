import test from "node:test";
import assert from "node:assert/strict";

import { ParabolicStopAndReverse } from "./parabolicStopAndReverse";

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9,
    `expected ${expected}, got ${actual}`
  );
}

test("SAR trails the trend, accelerates and reverses", () => {
  const sar = new ParabolicStopAndReverse(0.02, 0.02, 0.2);

  // Close above the bar midpoint: uptrend, SAR = low, EP = high.
  assert.equal(sar.initializeWithCandle({ high: 10, low: 8, close: 9.5 }), 8);
  assert.equal(sar.uptrend, true);
  assert.equal(sar.extremePrice, 10);

  // 8 + 0.02·(10 − 8); new high → EP 11, AF 0.04.
  near(sar.next({ high: 11, low: 9, close: 10.5 }), 8.04);
  near(sar.accelerationFactor, 0.04);
  near(sar.nextSar, 8.04 + 0.04 * (11 - 8.04));

  // 8.04 + 0.04·(11 − 8.04); new high → EP 12, AF 0.06.
  near(sar.next({ high: 12, low: 10, close: 11.5 }), 8.1584);
  assert.equal(sar.extremePrice, 12);

  // 8.1584 + 0.06·(12 − 8.1584) = 8.388896; low 7 breaks it: reverse to the
  // old EP, AF resets, EP = low.
  assert.equal(sar.next({ high: 11, low: 7, close: 7.5 }), 12);
  assert.equal(sar.uptrend, false);
  assert.equal(sar.extremePrice, 7);
  near(sar.accelerationFactor, 0.02);
  near(sar.nextSar, 11.9);

  // 12 + 0.02·(7 − 12); new low → EP 6, AF 0.04.
  near(sar.next({ high: 8, low: 6, close: 6.5 }), 11.9);
  assert.equal(sar.extremePrice, 6);
  near(sar.nextSar, 11.9 + 0.04 * (6 - 11.9));
});

test("the acceleration factor is capped at the maximum", () => {
  const sar = new ParabolicStopAndReverse(0.1, 0.1, 0.25);
  sar.initializeWithCandle({ high: 10, low: 9, close: 9.9 });
  for (let high = 11; high <= 15; high++) {
    sar.next({ high, low: high - 0.5, close: high - 0.1 });
  }
  near(sar.accelerationFactor, 0.25);
});
