import test from "node:test";
import assert from "node:assert/strict";

import { FisherTransform } from "./fisherTransform";
import { BARS, round, U } from "./technicalsFixture.test";

test("Fisher transform of hl2 and its one-bar trigger", () => {
  const indicator = new FisherTransform(4);
  const rows = BARS.map((bar) => indicator.next((bar.high + bar.low) / 2));
  assert.deepEqual(round(rows.map((row) => row.fisher)), [
    U,
    U,
    U,
    0.34282825,
    0.79137387,
    1.26149295,
    1.72517498,
    2.17540858,
    2.6125686,
    3.03914327,
    3.45779933,
    2.05253851,
    0.90525356,
    0.1375076,
    0.19501215,
    0.53811185,
    0.91622901,
    0.50990252,
    0.48201305,
    0.76343188,
  ]);
  assert.deepEqual(round(rows.map((row) => row.trigger)), [
    U,
    U,
    U,
    U,
    0.34282825,
    0.79137387,
    1.26149295,
    1.72517498,
    2.17540858,
    2.6125686,
    3.03914327,
    3.45779933,
    2.05253851,
    0.90525356,
    0.1375076,
    0.19501215,
    0.53811185,
    0.91622901,
    0.50990252,
    0.48201305,
  ]);
});
