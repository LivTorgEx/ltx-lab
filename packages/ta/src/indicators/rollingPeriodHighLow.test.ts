import test from "node:test";
import assert from "node:assert/strict";

import { RollingPeriodHighLow } from "./rollingPeriodHighLow";
import { BARS } from "./technicalsFixture.test";

test("the high and low of this week and the week before", () => {
  const indicator = new RollingPeriodHighLow(2, "week");
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    rows.map((row) => row.high),
    [
      10.5, 11.75, 14, 14, 15.75, 16, 16.5, 18.75, 19, 19.5, 19.75, 19.75,
      19.75, 19.75, 21, 21.5, 21.75, 21.75, 22.5, 23.75,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.low),
    [
      9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 14.25, 14.25, 14.25, 14.25,
      14.25, 14.25,
    ]
  );
});
