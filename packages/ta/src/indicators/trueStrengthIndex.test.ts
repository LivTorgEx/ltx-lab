import test from "node:test";
import assert from "node:assert/strict";

import { TrueStrengthIndex } from "./trueStrengthIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("TSI double-smooths the change over the absolute change", () => {
  const indicator = new TrueStrengthIndex(6, 3, 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.tsi)), [
    U,
    100,
    100,
    75.65217391,
    75.99596571,
    59.09170921,
    60.98425543,
    68.30963185,
    55.82080461,
    59.02108442,
    45.59029659,
    14.52620251,
    -7.59726905,
    4.03028029,
    30.63266029,
    44.77685602,
    26.53861214,
    8.90902009,
    29.68065086,
    41.27887164,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    100,
    100,
    87.82608696,
    81.91102633,
    70.50136777,
    65.7428116,
    67.02622172,
    61.42351317,
    60.22229879,
    52.90629769,
    33.7162501,
    13.05949053,
    8.54488541,
    19.58877285,
    32.18281444,
    29.36071329,
    19.13486669,
    24.40775877,
    32.84331521,
  ]);
});
