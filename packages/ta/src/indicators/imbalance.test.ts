import test from "node:test";
import assert from "node:assert/strict";

import { ImbalanceIndicator } from "./imbalance";

test("a gap between bar t−2 and bar t stays open until it is filled", () => {
  const imbalance = new ImbalanceIndicator();
  imbalance.next({ timestamp: 1, high: 110, low: 100 });
  imbalance.next({ timestamp: 2, high: 115, low: 105 });
  // Bar 3 low 120 is above bar 1 high 110: a 9.09 % bearish-type gap.
  imbalance.next({ timestamp: 3, high: 125, low: 120 });
  assert.deepEqual(imbalance.getImbalances(), [
    { timestamp: 1, high: 120, low: 110, type: "Bearish" },
  ]);

  // A later low below the gap low fills it.
  imbalance.next({ timestamp: 4, high: 121, low: 109 });
  assert.deepEqual(imbalance.getImbalances(), []);
});

test("gaps below 0.8 % are ignored", () => {
  const imbalance = new ImbalanceIndicator();
  imbalance.next({ timestamp: 1, high: 100, low: 99 });
  imbalance.next({ timestamp: 2, high: 100.5, low: 100 });
  imbalance.next({ timestamp: 3, high: 101, low: 100.5 });
  assert.deepEqual(imbalance.getImbalances(), []);
});
