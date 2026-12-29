import test from "node:test";
import assert from "node:assert/strict";

import { HistoricalVolatility } from "./historicalVolatility";
import { BARS, round, U } from "./technicalsFixture.test";

test("HV annualises the stdev of log returns on daily bars", () => {
  const indicator = new HistoricalVolatility(
    5,
    HistoricalVolatility.perOfInterval(86_400_000)
  );
  const values = BARS.map((bar) => indicator.next(bar.close));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    U,
    U,
    234.4675768,
    239.56533255,
    228.43576741,
    218.26561991,
    172.84624723,
    165.74745948,
    183.85929301,
    147.86638255,
    189.12627131,
    213.62289295,
    205.3127348,
    196.20372541,
    192.47808301,
    223.95462652,
    197.91581223,
  ]);
});

test("charts above one day use per = 7", () => {
  const indicator = new HistoricalVolatility(
    5,
    HistoricalVolatility.perOfInterval(7 * 86_400_000)
  );
  const values = BARS.map((bar) => indicator.next(bar.close)).slice(-3);
  assert.deepEqual(round(values), [72.74987721, 84.64689239, 74.80514567]);
});
