import test from "node:test";
import assert from "node:assert/strict";

import { ChandeKrollStop } from "./chandeKrollStop";
import { BARS, round, U } from "./technicalsFixture.test";

test("Chande Kroll stop trails the extremes by the ATR", () => {
  const indicator = new ChandeKrollStop(4, 1.5, 3);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(rows.map((row) => row.stopLong)), [
    U,
    U,
    U,
    U,
    U,
    12.65625,
    13.5859375,
    14.78320313,
    15.58740234,
    16.06555176,
    17.61166382,
    17.98999786,
    18.67351472,
    18.67351472,
    18.67351472,
    18.69263604,
    18.85835777,
    18.85835777,
    18.92501833,
    21.03751375,
  ]);
  assert.deepEqual(round(rows.map((row) => row.stopShort)), [
    U,
    U,
    U,
    U,
    U,
    11.71679688,
    12.16259766,
    14.18444824,
    14.63833618,
    15.01000214,
    15.5387516,
    15.5387516,
    15.57648528,
    15.57648528,
    15.98052297,
    16.89164223,
    17.07498167,
    17.21248625,
    17.22186469,
    18.85389852,
  ]);
});
