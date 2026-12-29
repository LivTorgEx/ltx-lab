import test from "node:test";
import assert from "node:assert/strict";

import { ChaikinMoneyFlow } from "./chaikinMoneyFlow";
import { BARS, round, U } from "./technicalsFixture.test";

test("CMF divides the summed money flow volume by the summed volume", () => {
  const indicator = new ChaikinMoneyFlow(4);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    0.10349206,
    0.22894491,
    0.10074484,
    0.26950174,
    0.52997893,
    0.28686869,
    0.44348718,
    0.20435897,
    -0.16182336,
    -0.13141026,
    -0.24702381,
    0.10279667,
    0.41208791,
    0.32298137,
    0.15064935,
    0.21209193,
    0.1406993,
  ]);
});
