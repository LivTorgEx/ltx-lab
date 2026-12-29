import test from "node:test";
import assert from "node:assert/strict";

import { RelativeVigorIndex } from "./relativeVigorIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("RVGI sums the symmetric-weighted body and range", () => {
  const indicator = new RelativeVigorIndex(3);
  const rows = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(rows.map((row) => row.rvgi)), [
    U,
    U,
    U,
    U,
    U,
    0.30985915,
    0.28193833,
    0.29437229,
    0.31718062,
    0.34080717,
    0.27906977,
    0.15165877,
    -0.05797101,
    -0.21256039,
    -0.13023256,
    0.14096916,
    0.35146444,
    0.30638298,
    0.12121212,
    0.06808511,
  ]);
  assert.deepEqual(round(rows.map((row) => row.signal)), [
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    0.29661017,
    0.30764189,
    0.31490294,
    0.28476554,
    0.19071554,
    0.04231415,
    -0.0866061,
    -0.10043129,
    0.02672954,
    0.19350294,
    0.26297935,
    0.21245662,
  ]);
});
