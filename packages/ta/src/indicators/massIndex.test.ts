import test from "node:test";
import assert from "node:assert/strict";

import { MassIndex } from "./massIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("mass index sums the EMA ratio of the span", () => {
  const indicator = new MassIndex(4);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    4.56629878,
    4.90158966,
    5.065443,
    5.04582346,
    5.0710793,
    4.89413441,
    4.77975318,
    4.62801488,
    4.51872942,
    4.40263999,
    4.32688276,
    4.39634654,
    4.33535106,
    4.3561053,
    4.3108347,
    4.29058563,
    4.28205558,
  ]);
});
