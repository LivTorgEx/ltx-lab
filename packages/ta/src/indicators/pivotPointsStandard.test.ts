import test from "node:test";
import assert from "node:assert/strict";

import {
  pivotPointLevels,
  pivotPointPeriod,
  pivotPointsStandard,
  type PivotPointLevels,
} from "./pivotPointsStandard";
import { BARS, U, round } from "./technicalsFixture.test";

const DAY = 86_400_000;
const WEEK2 = { open: 16, high: 19.75, low: 14.25, close: 17 };

const levels = (values: PivotPointLevels) => round([...values]);

test("each type gives TradingView's levels from the previous period", () => {
  assert.deepEqual(
    levels(pivotPointLevels("traditional", WEEK2, 17)),
    [17, 19.75, 14.25, 22.5, 11.5, 25.25, 8.75, 28, 6, 30.75, 3.25]
  );
  assert.deepEqual(levels(pivotPointLevels("fibonacci", WEEK2, 17)), [
    17,
    19.101,
    14.899,
    20.399,
    13.601,
    22.5,
    11.5,
    U,
    U,
    U,
    U,
  ]);
  assert.deepEqual(levels(pivotPointLevels("woodie", WEEK2, 18)), [
    17.5,
    20.75,
    15.25,
    23,
    12,
    26.25,
    9.75,
    31.75,
    4.25,
    U,
    U,
  ]);
  assert.deepEqual(levels(pivotPointLevels("classic", WEEK2, 17)), [
    17,
    19.75,
    14.25,
    22.5,
    11.5,
    28,
    6,
    33.5,
    0.5,
    U,
    U,
  ]);
  assert.deepEqual(levels(pivotPointLevels("dm", WEEK2, 17)), [
    17.6875,
    21.125,
    15.625,
    U,
    U,
    U,
    U,
    U,
    U,
    U,
    U,
  ]);
  assert.deepEqual(
    levels(pivotPointLevels("camarilla", WEEK2, 17)),
    [
      17, 17.50416667, 16.49583333, 18.00833333, 15.99166667, 18.5125, 15.4875,
      20.025, 13.975, 23.56140351, 10.43859649,
    ]
  );
});

test("DM weights the high or the low by the previous bar's direction", () => {
  const down = { open: 18, high: 19.75, low: 14.25, close: 17 };
  const flat = { open: 17, high: 19.75, low: 14.25, close: 17 };
  // X = 2L + H + C and H + L + 2C.
  assert.equal(
    pivotPointLevels("dm", down, 0)[0],
    (2 * 14.25 + 19.75 + 17) / 4
  );
  assert.equal(pivotPointLevels("dm", flat, 0)[0], (19.75 + 14.25 + 34) / 4);
});

const WEEKLY = pivotPointPeriod("weekly", DAY);
const OPTIONS = {
  type: "traditional",
  period: WEEKLY,
  maxSets: 15,
  interval: DAY,
  lastBarClosed: false,
} as const;

test("weekly sets start on each week's first bar and end where the next starts", () => {
  const sets = pivotPointsStandard(BARS, OPTIONS);
  assert.deepEqual(
    sets.map((set) => [set.start, set.end, ...levels(set.levels)]),
    [
      [
        Date.UTC(2024, 0, 8),
        Date.UTC(2024, 0, 15),
        13.83333333,
        18.66666667,
        11.16666667,
        21.33333333,
        6.33333333,
        26.16666667,
        3.66666667,
        31,
        1,
        35.83333333,
        -1.66666667,
      ],
      [
        Date.UTC(2024, 0, 15),
        Date.UTC(2024, 0, 22),
        17,
        19.75,
        14.25,
        22.5,
        11.5,
        25.25,
        8.75,
        28,
        6,
        30.75,
        3.25,
      ],
    ]
  );
});

test("a closed last bar of a period draws the next period's levels ahead", () => {
  const sets = pivotPointsStandard(BARS.slice(0, 14), {
    ...OPTIONS,
    lastBarClosed: true,
  });
  assert.deepEqual(
    sets.map((set) => [set.start, set.end, levels(set.levels)[0]]),
    [
      [Date.UTC(2024, 0, 8), Date.UTC(2024, 0, 15), 13.83333333],
      [Date.UTC(2024, 0, 15), Date.UTC(2024, 0, 22), 17],
    ]
  );
  // An open last bar waits for the next period to start.
  assert.equal(pivotPointsStandard(BARS.slice(0, 14), OPTIONS).length, 1);
  // Woodie needs the next open and is never drawn ahead.
  assert.equal(
    pivotPointsStandard(BARS.slice(0, 14), {
      ...OPTIONS,
      type: "woodie",
      lastBarClosed: true,
    }).length,
    1
  );
});

test("only the newest sets stay", () => {
  const sets = pivotPointsStandard(BARS, { ...OPTIONS, maxSets: 1 });
  assert.deepEqual(
    sets.map((set) => set.start),
    [Date.UTC(2024, 0, 15)]
  );
});

test("Auto picks the pivots timeframe from the chart interval", () => {
  const minute = 60_000;
  assert.equal(pivotPointPeriod("auto", 15 * minute).period, "day");
  assert.equal(pivotPointPeriod("auto", 30 * minute).period, "week");
  assert.equal(pivotPointPeriod("auto", 10_000).period, "day");
  assert.equal(pivotPointPeriod("auto", 30_000).period, "week");
  assert.equal(pivotPointPeriod("auto", DAY).period, "month");
  assert.deepEqual(
    pivotPointPeriod("auto", 7 * DAY),
    pivotPointPeriod("yearly", DAY)
  );
  assert.equal(pivotPointPeriod("decennially", DAY).years, 10);
});

test("a multi-year period starts only in years divisible by its length", () => {
  // Daily bars across 2023–2026: biyearly periods start on 1 January 2024
  // and 2026, so 2025 does not start a set.
  const bars = Array.from({ length: 4 * 365 }, (_, index) => {
    const close = 100 + (index % 50);
    return {
      timestamp: Date.UTC(2023, 0, 1) + index * DAY,
      open: close,
      high: close + 1,
      low: close - 1,
      close,
    };
  });
  const sets = pivotPointsStandard(bars, {
    ...OPTIONS,
    period: pivotPointPeriod("biyearly", DAY),
  });
  assert.deepEqual(
    sets.map((set) => new Date(set.start).toISOString().slice(0, 10)),
    ["2024-01-01", "2026-01-01"]
  );
});
