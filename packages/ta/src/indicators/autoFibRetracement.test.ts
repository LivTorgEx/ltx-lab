import test from "node:test";
import assert from "node:assert/strict";

import {
  AutoFibRetracement,
  autoFibRetracementPrice,
} from "./autoFibRetracement";
import { WAVE_BARS } from "./technicalsFixture.test";

function lastLeg(deviation: number, depth: number) {
  const indicator = new AutoFibRetracement(deviation, depth);
  return WAVE_BARS.map((bar) => indicator.next(bar)).at(-1);
}

test("the default inputs measure the last leg that moved 3 ATR", () => {
  const leg = lastLeg(3, 10);
  assert.deepEqual(leg, {
    isHigh: true,
    start: { index: 33, price: 98.75 },
    end: { index: 40, price: 122.75 },
  });
  if (leg === undefined) {
    return;
  }
  // Level 0 at the end of the leg, level 1 at its start.
  assert.equal(autoFibRetracementPrice(leg, 0, false), 122.75);
  assert.equal(autoFibRetracementPrice(leg, 1, false), 98.75);
  assert.equal(autoFibRetracementPrice(leg, 0.5, false), 110.75);
  assert.equal(
    Number(autoFibRetracementPrice(leg, 0.618, false).toFixed(8)),
    107.918
  );
  // Reverse measures from the start.
  assert.equal(
    Number(autoFibRetracementPrice(leg, 0.236, true).toFixed(8)),
    104.414
  );
});

test("a smaller deviation and depth follow the newer swing", () => {
  assert.deepEqual(lastLeg(1, 4), {
    isHigh: false,
    start: { index: 40, price: 122.75 },
    end: { index: 45, price: 102.25 },
  });
});
