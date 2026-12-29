import test from "node:test";
import assert from "node:assert/strict";

import { DonchianChannels } from "./donchianChannels";
import { BARS, round, U } from "./technicalsFixture.test";

test("Donchian channels are the highest high, lowest low and their average", () => {
  const indicator = new DonchianChannels(4);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(rows.map((row) => row.upper)), [
    U,
    U,
    U,
    14,
    15.75,
    16,
    16.5,
    18.75,
    19,
    19.5,
    19.75,
    19.75,
    19.75,
    19.75,
    21,
    21.5,
    21.75,
    21.75,
    22.5,
    23.75,
  ]);
  assert.deepEqual(round(rows.map((row) => row.lower)), [
    U,
    U,
    U,
    9,
    9.25,
    10.5,
    11.25,
    11.5,
    13.25,
    13.5,
    15.25,
    15.25,
    14.5,
    14.25,
    14.25,
    14.25,
    14.25,
    16.5,
    17.25,
    17.25,
  ]);
  assert.deepEqual(round(rows.map((row) => row.basis)), [
    U,
    U,
    U,
    11.5,
    12.5,
    13.25,
    13.875,
    15.125,
    16.125,
    16.5,
    17.5,
    17.5,
    17.125,
    17,
    17.625,
    17.875,
    18,
    19.125,
    19.875,
    20.5,
  ]);
});
