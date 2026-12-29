import test from "node:test";
import assert from "node:assert/strict";

import { BollingerBandWidth } from "./bollingerBandWidth";
import { BARS, round, U } from "./technicalsFixture.test";

test("BBW is the band spread over the basis with its extremes", () => {
  const indicator = new BollingerBandWidth(5, 2, 4, 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.bbw)), [
    U,
    U,
    U,
    U,
    56.40869028,
    43.51426346,
    40.40610178,
    53.33333333,
    35.35533906,
    40.96345365,
    23.17736143,
    23.17736143,
    33.27561323,
    33.27561323,
    40.0108152,
    52.02623327,
    46.82752006,
    29.7729171,
    28.28427125,
    36.01405241,
  ]);
  assert.deepEqual(round(rows.map((row) => row.highestExpansion)), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    56.40869028,
    53.33333333,
    53.33333333,
    53.33333333,
    40.96345365,
    40.96345365,
    33.27561323,
    40.0108152,
    52.02623327,
    52.02623327,
    52.02623327,
    52.02623327,
    46.82752006,
  ]);
  assert.deepEqual(round(rows.map((row) => row.lowestContraction)), [
    U,
    U,
    U,
    U,
    U,
    U,
    40.40610178,
    40.40610178,
    35.35533906,
    35.35533906,
    23.17736143,
    23.17736143,
    23.17736143,
    23.17736143,
    33.27561323,
    33.27561323,
    40.0108152,
    29.7729171,
    28.28427125,
    28.28427125,
  ]);
});
