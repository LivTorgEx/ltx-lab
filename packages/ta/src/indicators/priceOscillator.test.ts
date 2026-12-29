import test from "node:test";
import assert from "node:assert/strict";

import { PriceOscillator } from "./priceOscillator";
import { BARS, round, U } from "./technicalsFixture.test";

test("PPO is the percent gap of the EMAs with an EMA signal", () => {
  const indicator = new PriceOscillator(3, 6, 3, "EMA", "EMA");
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(
    round(rows.map((row) => row.ppo)),
    [
      0, 2.08333333, 6.22693727, 4.81536284, 8.55799966, 6.83091686, 8.11561725,
      9.82428617, 7.54047071, 8.0264573, 5.77143011, 1.71161255, -1.33969979,
      0.38403971, 4.56755949, 6.28007845, 3.73198007, 1.1672816, 4.47329011,
      5.83455304,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.signal)),
    [
      0, 1.04166667, 3.63430197, 4.2248324, 6.39141603, 6.61116645, 7.36339185,
      8.59383901, 8.06715486, 8.04680608, 6.9091181, 4.31036532, 1.48533277,
      0.93468624, 2.75112286, 4.51560066, 4.12379036, 2.64553598, 3.55941304,
      4.69698304,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row.histogram)),
    [
      0, 1.04166667, 2.5926353, 0.59053044, 2.16658363, 0.21975042, 0.7522254,
      1.23044716, -0.52668415, -0.02034878, -1.13768798, -2.59875277,
      -2.82503256, -0.55064653, 1.81643663, 1.76447779, -0.3918103, -1.47825438,
      0.91387706, 1.13757,
    ]
  );
});

test("the SMA type uses simple averages", () => {
  const indicator = new PriceOscillator(3, 6, 3, "SMA", "SMA");
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.ppo)), [
    U,
    U,
    U,
    U,
    U,
    9.33333333,
    11.11111111,
    9.09090909,
    10.86956522,
    9.09090909,
    5.88235294,
    1.92307692,
    -4.85436893,
    -5.88235294,
    -0.95238095,
    8.41121495,
    11.11111111,
    5.45454545,
    0.85470085,
    2.43902439,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    9.84511785,
    10.35719514,
    9.68379447,
    8.61427575,
    5.63211299,
    0.98368698,
    -2.93788165,
    -3.89636761,
    0.52549369,
    6.1899817,
    8.32562384,
    5.80678581,
    2.91609023,
  ]);
});
