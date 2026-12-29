import test from "node:test";
import assert from "node:assert/strict";

import { UltimateOscillator } from "./ultimateOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("Ultimate oscillator weights three buying-pressure averages", () => {
  const indicator = new UltimateOscillator(2, 3, 5);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    58.80299838,
    60.65414572,
    73.98371684,
    58.13492063,
    59.64047899,
    56.02608598,
    31.05154335,
    23.86716544,
    53.14323789,
    71.07142857,
    75.00302458,
    48.10012568,
    30.42624043,
    62.49786107,
    75.52126542,
  ]);
});
