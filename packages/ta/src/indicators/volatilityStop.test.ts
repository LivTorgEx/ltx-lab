import test from "node:test";
import assert from "node:assert/strict";

import { VolatilityStop } from "./volatilityStop";
import { BARS, round } from "./technicalsFixture.test";

test("volatility stop trails the close and flips on a cross", () => {
  const indicator = new VolatilityStop(3, 2);
  const rows = BARS.map((bar) => indicator.next(bar.close, bar));
  assert.deepEqual(
    round(rows.map((row) => row.stop)),
    [
      10, 10, 10, 10, 10, 10, 10.08641975, 11.72427984, 12.14951989,
      12.93301326, 13.45534217, 13.45534217, 13.53570763, 13.53570763,
      13.53570763, 14.84391337, 14.84391337, 14.98618372, 14.98618372,
      16.43830388,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.uptrend),
    [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]
  );
});
