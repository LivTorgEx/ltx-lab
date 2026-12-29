import test from "node:test";
import assert from "node:assert/strict";

import { WilliamsAlligator } from "./williamsAlligator";
import { BARS, round, U } from "./technicalsFixture.test";

test("alligator lines are smoothed averages of hl2", () => {
  const indicator = new WilliamsAlligator(5, 3, 2);
  const rows = BARS.map((bar) => indicator.next((bar.high + bar.low) / 2));
  assert.deepEqual(round(rows.map((row) => row.jaw)), [
    U,
    U,
    U,
    U,
    11.7,
    12.285,
    12.828,
    13.6624,
    14.47992,
    15.158936,
    15.8521488,
    16.10671904,
    15.98537523,
    15.98830019,
    16.54064015,
    17.30751212,
    17.8710097,
    18.02180776,
    18.4174462,
    19.23395696,
  ]);
  assert.deepEqual(round(rows.map((row) => row.teeth)), [
    U,
    U,
    10.83333333,
    11.34722222,
    12.10648148,
    12.94598765,
    13.63065844,
    14.75377229,
    15.75251486,
    16.46000991,
    17.18167327,
    17.16278218,
    16.60852145,
    16.40568097,
    17.18712065,
    18.2497471,
    18.8748314,
    18.79155427,
    19.19436951,
    20.29624634,
  ]);
  assert.deepEqual(round(rows.map((row) => row.lips)), [
    U,
    10.125,
    11.1875,
    11.78125,
    12.703125,
    13.6640625,
    14.33203125,
    15.66601563,
    16.70800781,
    17.29150391,
    17.95825195,
    17.54162598,
    16.52081299,
    16.26040649,
    17.50520325,
    18.94010162,
    19.53255081,
    19.07877541,
    19.5393877,
    21.01969385,
  ]);
});
