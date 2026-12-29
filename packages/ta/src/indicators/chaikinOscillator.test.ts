import test from "node:test";
import assert from "node:assert/strict";

import { ChaikinOscillator } from "./chaikinOscillator";
import { BARS, round } from "./technicalsFixture.test";

test("Chaikin oscillator is the EMA spread of accumulation/distribution", () => {
  const indicator = new ChaikinOscillator(3, 6);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    round(values),
    [
      0, 17.14285714, 34.59183673, 14.45335277, 39.86013793, 33.49942462,
      83.58496635, 132.3890932, 105.19212519, 124.95697038, 96.30770504,
      40.17472384, -4.89773, 6.64341629, 57.43524239, 126.89395519, 95.00150187,
      46.66307347, 87.87605283, 126.0412522,
    ]
  );
});
