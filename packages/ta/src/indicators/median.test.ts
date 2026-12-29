import test from "node:test";
import assert from "node:assert/strict";

import { Median, percentileNearestRank } from "./median";

const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );
const closes = [10, 11, 13, 12, 15, 14, 16, 18, 17, 19];

test("the nearest-rank median of an even window is the lower middle value", () => {
  assert.equal(percentileNearestRank([4, 1, 3, 2], 50), 2);
  assert.equal(percentileNearestRank([5, 1, 3], 50), 3);
});

test("median of hl2 over 3 bars with bands at 2 × ATR(3) and the median EMA", () => {
  const median = new Median(3, 3, 2);
  const rows = closes.map((close) => {
    const bar = { high: close + 1, low: close - 1.5, close };
    return median.next((bar.high + bar.low) / 2, bar);
  });
  assert.deepEqual(round(rows.map((row) => row.median)), [
    undefined,
    undefined,
    10.75,
    11.75,
    12.75,
    13.75,
    14.75,
    15.75,
    16.75,
    17.75,
  ]);
  assert.deepEqual(
    round(rows.map((row) => row.upper)).slice(2, 5),
    [16.08333333, 16.97222222, 18.89814815]
  );
  assert.deepEqual(round(rows.map((row) => row.medianEma)), [
    undefined,
    undefined,
    10.75,
    11.25,
    12,
    12.875,
    13.8125,
    14.78125,
    15.765625,
    16.7578125,
  ]);
});
