import assert from "node:assert/strict";
import { test } from "node:test";

import {
  effectiveMagnet,
  indicatorValuesAt,
  snapsToIndicators,
  snapValue,
  toggledMagnet,
} from "./magnet";

const CANDIDATES = [
  { value: 50, y: 950 },
  { value: 30, y: 970 },
];

test("the weak magnet snaps to the nearest value within its sensitivity", () => {
  assert.equal(snapValue(945, CANDIDATES, "weak_magnet", 8), 50);
  assert.equal(snapValue(966, CANDIDATES, "weak_magnet", 8), 30);
  // 15 px from the nearest: the point keeps the pointer's value.
  assert.equal(snapValue(930, CANDIDATES, "weak_magnet", 8), null);
});

test("the strong magnet snaps at any distance; magnet off never snaps", () => {
  assert.equal(snapValue(500, CANDIDATES, "strong_magnet", 8), 50);
  assert.equal(snapValue(950, CANDIDATES, "normal", 8), null);
  assert.equal(snapValue(950, [], "strong_magnet", 8), null);
  // Values that are not finite are no candidates.
  assert.equal(
    snapValue(950, [{ value: Number.NaN, y: 950 }], "strong_magnet", 8),
    null
  );
});

test("an indicator's values at a bar are its figures' finite numbers", () => {
  const indicator = {
    figures: [{ key: "ma5" }, { key: "ma10" }, { key: "ma30" }],
    result: [
      { ma5: 1, ma10: 2 },
      { ma5: 3, ma10: Number.NaN },
    ],
  };
  assert.deepEqual(indicatorValuesAt(indicator, 0), [1, 2]);
  assert.deepEqual(indicatorValuesAt(indicator, 1), [3]);
  assert.deepEqual(indicatorValuesAt(indicator, 5), []);
});

test("Ctrl turns the magnet the other way while it is held", () => {
  assert.equal(effectiveMagnet("normal", "weak_magnet", false), "normal");
  assert.equal(
    effectiveMagnet("normal", "strong_magnet", true),
    "strong_magnet"
  );
  assert.equal(effectiveMagnet("weak_magnet", "weak_magnet", true), "normal");
  assert.equal(toggledMagnet("normal", "weak_magnet"), "weak_magnet");
  assert.equal(toggledMagnet("strong_magnet", "strong_magnet"), "normal");
});

test("indicators are snap candidates only with the magnet on and the option ticked", () => {
  assert.equal(snapsToIndicators("weak_magnet", true), true);
  assert.equal(snapsToIndicators("normal", true), false);
  assert.equal(snapsToIndicators("strong_magnet", false), false);
});
