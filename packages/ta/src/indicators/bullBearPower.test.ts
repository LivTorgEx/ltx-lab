import test from "node:test";
import assert from "node:assert/strict";

import { BullBearPower } from "./bullBearPower";
import { BARS, round } from "./technicalsFixture.test";

test("bull bear power adds the high and low distances from the EMA", () => {
  const indicator = new BullBearPower(4);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(values),
    [
      -0.5, 0.2, 1.62, 1.422, 1.2532, 2.45192, 1.121152, 2.2726912, 2.86361472,
      0.96816883, 1.9809013, 0.28854078, -1.37687553, -1.02612532, 1.68432481,
      2.46059489, 2.07635693, -0.05418584, 0.0174885, 2.6104931,
    ]
  );
});
