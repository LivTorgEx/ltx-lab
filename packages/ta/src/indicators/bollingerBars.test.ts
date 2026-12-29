import test from "node:test";
import assert from "node:assert/strict";

import { BollingerBars } from "./bollingerBars";
import { BARS } from "./technicalsFixture.test";

test("Bollinger Bars rise on close above open", () => {
  const indicator = new BollingerBars();
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(
    rows.map((row) => row.rising),
    [
      true,
      true,
      true,
      false,
      true,
      false,
      true,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
      true,
      true,
      false,
      false,
      true,
      true,
    ]
  );
  assert.deepEqual(
    rows.map((row) => row.high),
    [
      10.5, 11.75, 14, 13.5, 15.75, 16, 16.5, 18.75, 19, 19.5, 19.75, 19, 16.5,
      17.75, 21, 21.5, 21.75, 20, 22.5, 23.75,
    ]
  );
});
