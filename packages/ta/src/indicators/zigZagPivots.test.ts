import test from "node:test";
import assert from "node:assert/strict";

import { ZigZagPivots } from "./zigZagPivots";
import { WAVE_BARS } from "./technicalsFixture.test";

test("legs alternate between swings confirmed half the depth later", () => {
  const zigZag = new ZigZagPivots(4, 0);
  for (const bar of WAVE_BARS) {
    zigZag.next(bar);
  }
  assert.deepEqual(
    zigZag.pivots.map((leg) => [
      leg.isHigh,
      leg.start.index,
      leg.start.price,
      leg.end.index,
      leg.end.price,
    ]),
    [
      [true, 4, 112.25, 4, 112.25],
      [false, 4, 112.25, 9, 91.25],
      [true, 9, 91.25, 16, 115.75],
      [false, 16, 115.75, 21, 95.25],
      [true, 21, 95.25, 28, 119.25],
      [false, 28, 119.25, 33, 98.75],
      [true, 33, 98.75, 40, 122.75],
      [false, 40, 122.75, 45, 102.25],
    ]
  );
});

test("a swing reports a change only on the bar that confirms it", () => {
  const zigZag = new ZigZagPivots(4, 0);
  const changed = WAVE_BARS.map((bar) => zigZag.next(bar));
  // The high on bar 4 is confirmed two bars later, on bar 6.
  assert.equal(changed[5], false);
  assert.equal(changed[6], true);
});

test("no opposite leg starts while the deviation is undefined", () => {
  const zigZag = new ZigZagPivots(4, undefined);
  for (const bar of WAVE_BARS) {
    zigZag.next(bar);
  }
  assert.equal(zigZag.pivots.length, 1);
  assert.equal(zigZag.lastPivot()?.isHigh, true);
});

test("a deviation larger than every swing keeps the first leg", () => {
  const zigZag = new ZigZagPivots(4, 50);
  for (const bar of WAVE_BARS) {
    zigZag.next(bar);
  }
  // The first swing high is extended by each higher high.
  assert.deepEqual(zigZag.pivots.length, 1);
  assert.equal(zigZag.lastPivot()?.end.price, 122.75);
});
