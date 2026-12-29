import test from "node:test";
import assert from "node:assert/strict";

import { TwentyFourHourVolume } from "./twentyFourHourVolume";
import { BARS } from "./technicalsFixture.test";

test("24-hour volume sums price × volume of the last four 6-hour bars", () => {
  const interval = 6 * 3_600_000;
  const indicator = new TwentyFourHourVolume(interval);
  const values = BARS.map((bar, index) =>
    indicator.next(index * interval, bar.close * bar.volume)
  );
  assert.deepEqual(
    values,
    [
      1000, 3200, 5150, 8750, 11500, 10700, 15150, 17850, 17500, 21800, 18100,
      15800, 15100, 13140, 18440, 24940, 27180, 27760, 28120, 27280,
    ]
  );
});
