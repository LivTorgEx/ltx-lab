import test from "node:test";
import assert from "node:assert/strict";

import { ChopZone } from "./chopZone";

test("the EMA34 angle and its colour zone", () => {
  const closes = Array.from(
    { length: 45 },
    (_, i) => 100 + 10 * Math.sin(i / 4) + 0.3 * i
  );
  const indicator = new ChopZone();
  const rows = closes
    .map((close) => indicator.next({ high: close + 1, low: close - 1, close }))
    .slice(29);
  assert.deepEqual(
    rows.map((row) => row.angle),
    [33, 33, 32, 30, 28, 25, 21, 16, 10, 4, -2, -8, -12, -14, -15, -14]
  );
  assert.deepEqual(
    rows.map((row) => row.zone),
    [
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "turquoise",
      "darkGreen",
      "lightOrange",
      "darkRed",
      "darkRed",
      "darkRed",
      "darkRed",
      "darkRed",
    ]
  );
});
