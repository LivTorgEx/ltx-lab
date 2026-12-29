import test from "node:test";
import assert from "node:assert/strict";

import { AllTimeHighLow } from "./allTimeHighLow";
import { BARS } from "./technicalsFixture.test";

test("the running highest high and lowest low", () => {
  const indicator = new AllTimeHighLow();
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
    [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]
  );
});
