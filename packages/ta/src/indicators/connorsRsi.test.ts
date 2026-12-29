import test from "node:test";
import assert from "node:assert/strict";

import { ConnorsRsi } from "./connorsRsi";
import { BARS, round, U } from "./technicalsFixture.test";

test("Connors RSI averages the RSI, the streak RSI and the ROC rank", () => {
  const indicator = new ConnorsRsi(3, 2, 4);
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    42.7002584,
    65.86080586,
    71.85162725,
    40.05394997,
    64.01260809,
    39.70602692,
    19.47333637,
    22.12720155,
    79.01099326,
    87.66672225,
    74.20753407,
    25.20165311,
    27.66614169,
    80.87456999,
    68.78480881,
  ]);
});
