import test from "node:test";
import assert from "node:assert/strict";

import { visibleAveragePrice } from "./visibleAveragePrice";
import { BARS, round, U } from "./technicalsFixture.test";

test("the average close of the visible bars", () => {
  const values = [
    visibleAveragePrice(BARS.slice(5, 12).map((bar) => bar.close)),
    visibleAveragePrice([]),
  ];
  assert.deepEqual(round(values), [16.85714286, U]);
});
