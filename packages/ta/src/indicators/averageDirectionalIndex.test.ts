import test from "node:test";
import assert from "node:assert/strict";

import { AverageDirectionalIndex } from "./averageDirectionalIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("ADX smooths the DI spread with RMA", () => {
  const indicator = new AverageDirectionalIndex(3, 3);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    100,
    100,
    100,
    100,
    100,
    100,
    76.02640436,
    65.85851234,
    47.04151944,
    52.4791641,
    57.58007327,
    49.02690439,
    37.35844984,
    39.6514352,
    46.32965703,
  ]);
});
