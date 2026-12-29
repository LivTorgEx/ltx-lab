import test from "node:test";
import assert from "node:assert/strict";

import { ChoppinessIndex } from "./choppinessIndex";
import { BARS, round, U } from "./technicalsFixture.test";

test("choppiness index is the log ratio of summed true range to the range", () => {
  const indicator = new ChoppinessIndex(4);
  const values = BARS.map((bar) => indicator.next(bar));
  assert.deepEqual(round(values), [
    U,
    U,
    U,
    48.1737062,
    47.17082358,
    60.64968617,
    61.11962107,
    44.84532535,
    51.55134478,
    51.48736717,
    67.68184773,
    69.23319251,
    54.97678368,
    53.20651687,
    51.32361057,
    37.83644245,
    42.39984533,
    64.00539596,
    66.78015159,
    52.7223892,
  ]);
});
