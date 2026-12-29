import test from "node:test";
import assert from "node:assert/strict";

import { PriceMomentumOscillator } from "./priceMomentumOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("PMO double-smooths the one-bar rate of change", () => {
  const indicator = new PriceMomentumOscillator(6, 4, 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.pmo)), [
    U,
    100,
    113.63636364,
    86.42191142,
    104.61344211,
    82.13060088,
    84.7574108,
    92.34011231,
    70.2184015,
    70.74927412,
    50.36275614,
    16.65493894,
    -7.77348995,
    7.6015043,
    40.87134971,
    53.48273989,
    32.89973077,
    11.78350944,
    39.81788779,
    50.10212352,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    100,
    106.81818182,
    96.62004662,
    100.61674437,
    91.37367262,
    88.06554171,
    90.20282701,
    80.21061425,
    75.47994418,
    62.92135016,
    39.78814455,
    16.0073273,
    11.8044158,
    26.33788276,
    39.91031132,
    36.40502104,
    24.09426524,
    31.95607652,
    41.02910002,
  ]);
});
