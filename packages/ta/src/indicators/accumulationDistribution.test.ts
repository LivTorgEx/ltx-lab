import test from "node:test";
import assert from "node:assert/strict";

import { AccumulationDistribution } from "./accumulationDistribution";
import { BARS, round } from "./technicalsFixture.test";

test("accumulation/distribution sums the money flow volume", () => {
  const indicator = new AccumulationDistribution();
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(values),
    [
      33.33333333, 113.33333333, 177.61904762, 77.61904762, 239.3837535,
      193.92920805, 460.59587471, 660.59587471, 540.59587471, 748.28818241,
      664.95484907, 514.95484907, 424.95484907, 550.66913479, 772.89135701,
      1050.66913479, 870.66913479, 761.5782257, 1065.5782257, 1233.5782257,
    ]
  );
});
