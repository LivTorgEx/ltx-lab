import test from "node:test";
import assert from "node:assert/strict";

import { DetrendedPriceOscillator } from "./detrendedPriceOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("DPO subtracts the SMA of barsBack bars ago", () => {
  const indicator = new DetrendedPriceOscillator(5, false);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    5.8,
    4,
    5,
    3,
    0,
    -1.8,
    -0.6,
    2.4,
    4,
    2,
    0.8,
    4.2,
    4.6,
  ]);
});

test("the centered DPO subtracts the SMA from the close barsBack bars ago", () => {
  const indicator = new DetrendedPriceOscillator(5, true);
  assert.equal(indicator.barsBack, 3);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    -1.2,
    0,
    -2,
    0,
    -2,
    -0.8,
    0.4,
    -0.6,
    2,
    1,
    -1.2,
    -2.8,
    -1.4,
    1,
    1,
    -1.6,
  ]);
});
