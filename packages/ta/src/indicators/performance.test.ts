import test from "node:test";
import assert from "node:assert/strict";

import { performanceChanges, performancePeriodStart } from "./performance";

const DAY = 86_400_000;

// Daily closes from 2023-01-01 to 2024-03-15: close = 100 + day number.
const CLOSES = Array.from({ length: 440 }, (_, index) => ({
  time: Date.UTC(2023, 0, 1) + index * DAY,
  close: 100 + index,
}));
const LAST = CLOSES[CLOSES.length - 1];
const REFERENCE = LAST?.time ?? 0;

test("periods count back from the chart's last bar time", () => {
  // 2024-03-15.
  assert.equal(REFERENCE, Date.UTC(2024, 2, 15));
  assert.equal(performancePeriodStart("1W", REFERENCE), Date.UTC(2024, 2, 8));
  assert.equal(performancePeriodStart("3D", REFERENCE), Date.UTC(2024, 2, 12));
  assert.equal(performancePeriodStart("1M", REFERENCE), Date.UTC(2024, 1, 15));
  assert.equal(performancePeriodStart("3M", REFERENCE), Date.UTC(2023, 11, 15));
  assert.equal(performancePeriodStart("12M", REFERENCE), Date.UTC(2023, 2, 15));
  assert.equal(performancePeriodStart("YTD", REFERENCE), Date.UTC(2024, 0, 1));
  assert.equal(performancePeriodStart("5Y", REFERENCE), Date.UTC(2019, 2, 15));
  assert.equal(performancePeriodStart("1Q", REFERENCE), undefined);
});

test("each change is measured from the close found at the period's start", () => {
  const rows = performanceChanges(CLOSES, ["1W", "1M", "YTD", "5Y"], REFERENCE);
  const at = (time: number) => 100 + (time - Date.UTC(2023, 0, 1)) / DAY;
  const change = (time: number) => ((539 - at(time)) / at(time)) * 100;
  assert.deepEqual(rows, [
    {
      period: "1W",
      change: change(Date.UTC(2024, 2, 8)),
      since: Date.UTC(2024, 2, 8),
    },
    {
      period: "1M",
      change: change(Date.UTC(2024, 1, 15)),
      since: Date.UTC(2024, 1, 15),
    },
    {
      period: "YTD",
      change: change(Date.UTC(2024, 0, 1)),
      since: Date.UTC(2024, 0, 1),
    },
    // Before the first close the search gives −1, which reads the newest close.
    { period: "5Y", change: 0, since: REFERENCE },
  ]);
});

test("a start between two closes reads the earlier one", () => {
  const sparse = [
    { time: Date.UTC(2024, 0, 1), close: 100 },
    { time: Date.UTC(2024, 0, 10), close: 110 },
    { time: Date.UTC(2024, 0, 20), close: 121 },
  ];
  const [row] = performanceChanges(sparse, ["1W"], Date.UTC(2024, 0, 20));
  // 13 January lies between the 10th and the 20th.
  assert.deepEqual(row, {
    period: "1W",
    change: 10,
    since: Date.UTC(2024, 0, 10),
  });
});
