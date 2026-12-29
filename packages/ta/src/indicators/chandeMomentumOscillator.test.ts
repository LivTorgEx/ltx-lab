import test from "node:test";
import assert from "node:assert/strict";

import { ChandeMomentumOscillator } from "./chandeMomentumOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("Chande MO compares the summed gains and losses", () => {
  const indicator = new ChandeMomentumOscillator(4);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    71.42857143,
    42.85714286,
    42.85714286,
    75,
    33.33333333,
    71.42857143,
    33.33333333,
    -33.33333333,
    -33.33333333,
    -33.33333333,
    25,
    71.42857143,
    50,
    14.28571429,
    25,
    25,
  ]);
});
