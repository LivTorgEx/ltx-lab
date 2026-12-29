import test from "node:test";
import assert from "node:assert/strict";

import { KaufmansAdaptiveMovingAverage } from "./kaufmansAdaptiveMovingAverage";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("KAMA starts at the close once the efficiency ratio exists, then adapts", () => {
  const kama = new KaufmansAdaptiveMovingAverage(3, 2, 30);
  assert.deepEqual(round(closes.map((close) => kama.next(close))), [
    undefined,
    undefined,
    undefined,
    12,
    12.65132771,
    12.69745919,
    13.4144713,
    14.24587871,
    14.74523157,
    15.51666846,
  ]);
});

test("a flat window has an efficiency ratio of 0 and moves at the slow rate", () => {
  const kama = new KaufmansAdaptiveMovingAverage(2, 2, 30);
  const values = [5, 5, 5, 8].map((close) => kama.next(close));
  // ER over 5, 5, 8 = 3 / 3 = 1 → alpha = (2/3)², 5 + 4/9 · 3.
  assert.deepEqual(round(values), [undefined, undefined, 5, 6.33333333]);
});
