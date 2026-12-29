import test from "node:test";
import assert from "node:assert/strict";

import { UlcerIndex } from "./ulcerIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("Ulcer index is the RMS of the drawdown from the highest close", () => {
  const indicator = new UlcerIndex(4);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    U,
    5.08959827,
    3.33333333,
    4.3390276,
    2.77777778,
    3.82638957,
    8.77314806,
    13.4184724,
    13.70297234,
    13.44790851,
    10.88666035,
    5.5128746,
    8.58464589,
    8.58464589,
    8.58464589,
  ]);
});
