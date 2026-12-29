import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AT_OPEN,
  barPath,
  comparePathPoints,
  firstTouch,
  opensThrough,
  pathStart,
  reaches,
  touchFrom,
  touchPrice,
} from "./pricePath";
import type { SimBar } from "./pricePath";

function bar(open: number, high: number, low: number, close: number): SimBar {
  return { timestamp: 0, open, high, low, close };
}

const UP_BAR = bar(100, 110, 90, 105);
const DOWN_BAR = bar(100, 110, 90, 95);

test("a bar that closes at or above its open goes open, low, high, close", () => {
  assert.deepEqual(barPath(UP_BAR), [100, 90, 110, 105]);
  assert.deepEqual(barPath(bar(100, 101, 99, 100)), [100, 99, 101, 100]);
});

test("a bar that closes below its open goes open, high, low, close", () => {
  assert.deepEqual(barPath(DOWN_BAR), [100, 110, 90, 95]);
});

test("a level is reached at the bar low or high inclusive", () => {
  assert.equal(reaches(UP_BAR, 90, "down"), true);
  assert.equal(reaches(UP_BAR, 89.99, "down"), false);
  assert.equal(reaches(UP_BAR, 110, "up"), true);
  assert.equal(reaches(UP_BAR, 110.01, "up"), false);
});

test("a level the bar opens at or through is touched at the open", () => {
  assert.equal(opensThrough(UP_BAR, 100, "down"), true);
  assert.equal(opensThrough(UP_BAR, 101, "down"), true);
  assert.equal(opensThrough(UP_BAR, 99, "down"), false);
  assert.equal(opensThrough(UP_BAR, 99, "up"), true);
  assert.deepEqual(firstTouch(UP_BAR, 101, "down"), AT_OPEN);
  assert.deepEqual(firstTouch(UP_BAR, 100, "up"), AT_OPEN);
});

test("the first touch is the path leg and the fraction travelled along it", () => {
  // Up bar: 100 → 90 → 110 → 105.
  assert.deepEqual(firstTouch(UP_BAR, 95, "down"), {
    segment: 1,
    progress: 0.5,
  });
  assert.deepEqual(firstTouch(UP_BAR, 105, "up"), {
    segment: 2,
    progress: 0.75,
  });
  // Down bar: 100 → 110 → 90 → 95.
  assert.deepEqual(firstTouch(DOWN_BAR, 105, "up"), {
    segment: 1,
    progress: 0.5,
  });
  assert.deepEqual(firstTouch(DOWN_BAR, 95, "down"), {
    segment: 2,
    progress: 0.75,
  });
});

test("a level the bar never reaches has no touch", () => {
  assert.equal(firstTouch(UP_BAR, 89, "down"), null);
  assert.equal(firstTouch(DOWN_BAR, 111, "up"), null);
});

test("path points order by leg, then by progress", () => {
  assert.ok(comparePathPoints(AT_OPEN, { segment: 1, progress: 0.1 }) < 0);
  assert.ok(
    comparePathPoints(
      { segment: 1, progress: 0.9 },
      { segment: 2, progress: 0.1 }
    ) < 0
  );
  assert.ok(
    comparePathPoints(
      { segment: 2, progress: 0.6 },
      { segment: 2, progress: 0.4 }
    ) > 0
  );
  assert.equal(comparePathPoints(AT_OPEN, AT_OPEN), 0);
});

test("the gap rule fills at the level or at the open when the bar opened through it", () => {
  // Reached moving down: buy limit, sell stop, long stop-loss, short take-profit.
  assert.equal(touchPrice(100, 95, "down"), 95);
  assert.equal(touchPrice(93, 95, "down"), 93);
  // Reached moving up: sell limit, buy stop, long take-profit, short stop-loss.
  assert.equal(touchPrice(100, 105, "up"), 105);
  assert.equal(touchPrice(107, 105, "up"), 107);
});

test("from the open, touchFrom is firstTouch with the gap-rule price", () => {
  const start = pathStart(UP_BAR);
  assert.deepEqual(start, { point: AT_OPEN, price: 100 });
  for (const [level, direction] of [
    [95, "down"],
    [101, "down"],
    [105, "up"],
    [99, "up"],
    [89, "down"],
    [111, "up"],
  ] as const) {
    const touch = touchFrom(UP_BAR, level, direction, start);
    const point = firstTouch(UP_BAR, level, direction);
    assert.deepEqual(touch?.point ?? null, point);
    assert.equal(
      touch?.price ?? null,
      point === null ? null : touchPrice(100, level, direction)
    );
  }
});

test("touchFrom looks only at the rest of the path", () => {
  // Down bar 100 → 110 → 90 → 95, from 98 on the way down (leg 2).
  const from = { point: { segment: 2, progress: 0.6 }, price: 98 };
  // 105 was passed before `from`; the rest of the path never comes back.
  assert.equal(touchFrom(DOWN_BAR, 105, "up", from), null);
  // 94 is still ahead on leg 2; the point keeps the whole-leg measure.
  assert.deepEqual(touchFrom(DOWN_BAR, 94, "down", from), {
    point: { segment: 2, progress: 0.8 },
    price: 94,
  });
  // From the low, a level above it is reached on the last leg 90 → 95.
  const low = { point: { segment: 2, progress: 1 }, price: 90 };
  assert.deepEqual(touchFrom(DOWN_BAR, 93, "up", low), {
    point: { segment: 3, progress: 0.6 },
    price: 93,
  });
  assert.equal(touchFrom(DOWN_BAR, 96, "up", low), null);
  // A level the price is already through at `from` is reached there.
  assert.deepEqual(touchFrom(DOWN_BAR, 99, "down", from), from);
  assert.deepEqual(touchFrom(DOWN_BAR, 97, "up", from), from);
});
