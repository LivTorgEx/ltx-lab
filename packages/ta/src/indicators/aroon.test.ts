import test from "node:test";
import assert from "node:assert/strict";

import { Aroon } from "./aroon";
import { BARS, round, U } from "./technicalsFixture.test";

test("Aroon up and down count the bars since the 6-bar high and low", () => {
  const indicator = new Aroon(5);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(rows.map((row) => row.up)), [
    U,
    U,
    U,
    U,
    U,
    100,
    100,
    100,
    100,
    100,
    100,
    80,
    60,
    40,
    100,
    100,
    100,
    80,
    100,
    100,
  ]);
  assert.deepEqual(round(rows.map((row) => row.down)), [
    U,
    U,
    U,
    U,
    U,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    100,
    100,
    80,
    60,
    40,
    20,
    0,
    0,
  ]);
});
