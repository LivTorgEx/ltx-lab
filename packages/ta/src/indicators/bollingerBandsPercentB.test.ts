import test from "node:test";
import assert from "node:assert/strict";

import { BollingerBandsPercentB } from "./bollingerBandsPercentB";
import { BARS, round, U } from "./technicalsFixture.test";

test("BB %b places the close between the bands", () => {
  const indicator = new BollingerBandsPercentB(5, 2);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    0.90686674,
    0.6767767,
    0.85355339,
    0.875,
    0.6767767,
    0.81968101,
    0.59805807,
    0.10776773,
    0.14644661,
    0.5,
    0.90686674,
    0.84554737,
    0.56963575,
    0.3232233,
    0.85355339,
    0.82349832,
  ]);
});
