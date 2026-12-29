import test from "node:test";
import assert from "node:assert/strict";

import { KnowSureThing } from "./knowSureThing";
import { BARS, round, U } from "./technicalsFixture.test";

test("KST weights four smoothed rates of change", () => {
  const indicator = new KnowSureThing([1, 2, 3, 4], [2, 2, 2, 3], 3);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.kst)), [
    U,
    U,
    U,
    U,
    U,
    U,
    222.48085248,
    262.43048618,
    215.65018315,
    207.24147993,
    124.87717455,
    22.55311481,
    -95.37359534,
    -91.32345775,
    69.33364866,
    208.13266827,
    185.95160286,
    61.03322031,
    58.85817485,
    129.54777764,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    233.52050727,
    228.44071642,
    182.58961254,
    118.2239231,
    17.35223134,
    -54.71464609,
    -39.12113481,
    62.04761973,
    154.47263993,
    151.70583048,
    101.94766601,
    83.14639093,
  ]);
});
