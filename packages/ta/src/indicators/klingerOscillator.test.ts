import test from "node:test";
import assert from "node:assert/strict";

import { KlingerOscillator } from "./klingerOscillator";
import { BARS, round } from "./technicalsFixture.test";

test("Klinger oscillator smooths the signed volume", () => {
  const indicator = new KlingerOscillator(3, 5, 2);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(rows.map((row) => row.kvo)),
    [
      0, 50, 50, -33.33333333, 36.11111111, 28.24074074, 70.91049383,
      64.98199588, 27.17549726, 26.71074817, -2.89595955, -78.94886887,
      -79.47502716, 0.26209127, 56.79744887, 82.84299325, -48.94899083,
      -81.38815371, 24.69681761, 62.60900511,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.signal)),
    [
      0, 33.33333333, 44.44444444, -7.40740741, 21.60493827, 26.02880658,
      55.94993141, 61.97130773, 38.77410075, 30.7318657, 8.31331553,
      -49.86147407, -69.6038428, -23.02655342, 30.1894481, 65.29181154,
      -10.86872337, -57.88167693, -2.82934724, 40.796221,
    ]
  );
});
