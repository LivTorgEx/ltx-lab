import test from "node:test";
import assert from "node:assert/strict";

import { RankCorrelationIndex } from "./rankCorrelationIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("RCI correlates the price ranks with the bar order", () => {
  const indicator = new RankCorrelationIndex(5);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    90,
    80,
    80,
    90,
    80,
    90,
    66.68859289,
    -35.90924232,
    -70,
    -70,
    30,
    90,
    70,
    10,
    10,
    60,
  ]);
});
