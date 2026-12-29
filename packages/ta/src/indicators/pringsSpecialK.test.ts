import test from "node:test";
import assert from "node:assert/strict";

import { PringsSpecialK } from "./pringsSpecialK";
import { round, U } from "./technicalsFixture.test";

test("Special K weights twelve smoothed rates of change", () => {
  const values = Array.from(
    { length: 800 },
    (_, i) => 100 + 10 * Math.sin(i / 15) + 0.05 * i
  );
  const indicator = new PringsSpecialK(100, 100);
  const rows = values.map((value) => indicator.next(value));
  assert.equal(
    rows.findIndex((row) => row.specialK !== undefined),
    724
  );
  assert.deepEqual(
    round(rows.slice(795).map((row) => row.specialK)),
    [232.13849775, 227.20750421, 222.28131333, 217.37803895, 212.51545538]
  );
  assert.deepEqual(round(rows.slice(795).map((row) => row.signal)), [
    U,
    U,
    U,
    U,
    U,
  ]);
});
