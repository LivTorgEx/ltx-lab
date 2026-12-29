import test from "node:test";
import assert from "node:assert/strict";

import { PivotPointsHighLow } from "./pivotPointsHighLow";
import { BARS, U } from "./technicalsFixture.test";

test("pivots are confirmed right bars after a strict high or low", () => {
  const indicator = new PivotPointsHighLow(2, 2, 2, 2);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    rows.map((row) => row.high?.value),
    [U, U, U, U, U, U, U, U, U, U, U, U, 19.75, U, U, U, U, U, U, U]
  );
  assert.deepEqual(
    rows.map((row) => row.low?.value),
    [U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, 14.25, U, U, U, 17.25]
  );
});
