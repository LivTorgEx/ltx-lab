import test from "node:test";
import assert from "node:assert/strict";

import { TimeWeightedAveragePrice } from "./timeWeightedAveragePrice";
import { BARS, round } from "./technicalsFixture.test";

test("TWAP averages the source since the start of the day", () => {
  const interval = 6 * 3_600_000;
  const indicator = new TimeWeightedAveragePrice("day");
  const values = BARS.map((bar, index) =>
    indicator.next(
      bar.timestamp - index * 86_400_000 + index * interval,
      (bar.open + bar.high + bar.low + bar.close) / 4
    )
  );
  assert.deepEqual(
    round(values),
    [
      9.75, 10.125, 10.79166667, 11.203125, 13.5625, 14.0625, 14.375, 15.03125,
      17.625, 17.78125, 18.04166667, 17.796875, 15.5, 15.75, 16.70833333,
      17.640625, 20.0625, 19.3125, 19.54166667, 20.28125,
    ]
  );
});
