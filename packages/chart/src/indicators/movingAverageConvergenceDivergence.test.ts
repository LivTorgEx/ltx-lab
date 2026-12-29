import assert from "node:assert/strict";
import { test } from "node:test";

import {
  macdValues,
  type MacdValue,
} from "./movingAverageConvergenceDivergence";

/** `values` rounded to 9 decimals, so the float steps of the averages compare exactly. */
function rounded(values: readonly MacdValue[]): MacdValue[] {
  const round = (value: number) => Math.round(value * 1e9) / 1e9;
  return values.map(({ dif, dea, macd }) => ({
    ...(dif === undefined ? {} : { dif: round(dif) }),
    ...(dea === undefined ? {} : { dea: round(dea) }),
    ...(macd === undefined ? {} : { macd: round(macd) }),
  }));
}

test("MACD keeps the engine's values: averages start at their length, the column is twice DIF − DEA", () => {
  // Fast 2, slow 3, signal 2. EMA(2) starts on the 2nd bar with (10 + 12) / 2, EMA(3) on the
  // 3rd with (10 + 12 + 11) / 3; DIF starts with the slow average, DEA averages the first two DIFs.
  const values = macdValues([10, 12, 11, 14, 13, 15], 2, 3, 2);
  assert.deepEqual(rounded(values), [
    {},
    {},
    { dif: 0 },
    { dif: 0.5, dea: 0.25, macd: 0.5 },
    { dif: 0.25, dea: 0.25, macd: 0 },
    // EMA(2) = (2 × 15 + 13) / 3, EMA(3) = (2 × 15 + 2 × 12.75) / 4,
    // DEA = (2 × DIF + 0.25) / 3.
    { dif: 0.458333333, dea: 0.388888889, macd: 0.138888889 },
  ]);
});

test("MACD of a series shorter than its lengths has no values", () => {
  assert.deepEqual(macdValues([10, 12, 11], 12, 26, 9), [{}, {}, {}]);
});
