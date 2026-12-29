import test from "node:test";
import assert from "node:assert/strict";

import { ghostPivots } from "./ghostPivots";
import { BARS, U, round } from "./technicalsFixture.test";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test("each bar carries hlc3 of the whole day, week and month it is in", () => {
  const rows = ghostPivots(BARS, DAY);
  assert.deepEqual(
    rows.map((row) => row.fourHour),
    BARS.map(() => U)
  );
  assert.deepEqual(
    round(rows.slice(0, 2).map((row) => row.day)),
    [9.83333333, 10.66666667]
  );
  assert.deepEqual(round(rows.map((row) => row.week)), [
    ...Array.from({ length: 7 }, () => 13.83333333),
    ...Array.from({ length: 7 }, () => 17),
    ...Array.from({ length: 6 }, () => 21.08333333),
  ]);
  assert.deepEqual(
    round(rows.map((row) => row.month)),
    BARS.map(() => 18.58333333)
  );
});

test("hourly bars group into 4-hour bars from midnight", () => {
  const bars = [10, 12, 11, 13, 14, 12, 15, 16].map((close, index) => ({
    timestamp: Date.UTC(2024, 0, 1) + index * HOUR,
    high: close + 1,
    low: close - 1,
    close,
  }));
  const rows = ghostPivots(bars, HOUR);
  // 00:00–03:00: high 14, low 9, close 13; 04:00–07:00: high 17, low 11, close 16.
  assert.deepEqual(
    round(rows.map((row) => row.fourHour)),
    [12, 12, 12, 12, 14.66666667, 14.66666667, 14.66666667, 14.66666667]
  );
});

test("a daily chart has no 4-hour value and a weekly chart no daily value", () => {
  const rows = ghostPivots(BARS, 7 * DAY);
  assert.equal(rows[0]?.day, U);
  assert.notEqual(rows[0]?.week, U);
});
