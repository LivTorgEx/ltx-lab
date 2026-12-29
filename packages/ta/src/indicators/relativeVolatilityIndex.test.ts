import test from "node:test";
import assert from "node:assert/strict";

import { RelativeVolatilityIndex } from "./relativeVolatilityIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("RVI splits the standard deviation by close direction", () => {
  const indicator = new RelativeVolatilityIndex(4);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    0,
    60.41790753,
    39.56691437,
    60.41790753,
    71.6887973,
    53.95999919,
    62.12891825,
    55.0065913,
    45.49216456,
    35.4784459,
    45.30189451,
    57.72808492,
    68.31544933,
    57.93252622,
    51.15160283,
    58.98533084,
    66.95730673,
  ]);
});
