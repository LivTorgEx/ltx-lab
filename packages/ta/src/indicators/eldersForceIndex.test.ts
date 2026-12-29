import test from "node:test";
import assert from "node:assert/strict";

import { EldersForceIndex } from "./eldersForceIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("Elder's force index is the EMA of change × volume", () => {
  const indicator = new EldersForceIndex(3);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    200,
    250,
    -25,
    362.5,
    131.25,
    465.625,
    582.8125,
    191.40625,
    395.703125,
    122.8515625,
    -188.57421875,
    -184.28710938,
    127.85644531,
    663.92822266,
    581.96411133,
    30.98205566,
    -104.50897217,
    707.74551392,
    563.87275696,
  ]);
});
