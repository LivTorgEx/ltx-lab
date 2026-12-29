import test from "node:test";
import assert from "node:assert/strict";

import { WoodiesCci } from "./woodiesCci";
import { BARS, round, U } from "./technicalsFixture.test";

test("Woodies CCI: CCI turbo, CCI and the five-bar trend side", () => {
  const indicator = new WoodiesCci(3, 4);
  const rows = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(rows.map((row) => row.turbo)), [
    U,
    U,
    100,
    0,
    100,
    20,
    100,
    100,
    0,
    100,
    0,
    -100,
    -80,
    100,
    100,
    71.42857143,
    -100,
    -80,
    100,
    66.66666667,
  ]);
  assert.deepEqual(round(rows.map((row) => row.cci)), [
    U,
    U,
    U,
    33.33333333,
    120,
    33.33333333,
    93.33333333,
    120,
    40,
    100,
    0,
    -100,
    -88.88888889,
    33.33333333,
    133.33333333,
    81.48148148,
    -13.33333333,
    -100,
    88.88888889,
    83.33333333,
  ]);
  assert.deepEqual(
    rows.map((row) => row.trend),
    [
      "down",
      "down",
      "down",
      "down",
      "down",
      "down",
      "down",
      "down",
      "up",
      "up",
      "up",
      "up",
      "up",
      "down",
      "down",
      "down",
      "up",
      "up",
      "down",
      "down",
    ]
  );
});
