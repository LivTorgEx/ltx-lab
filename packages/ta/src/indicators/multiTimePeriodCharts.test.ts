import test from "node:test";
import assert from "node:assert/strict";

import {
  multiTimePeriodAuto,
  multiTimePeriodBoxes,
  type MultiTimePeriodOptions,
} from "./multiTimePeriodCharts";
import { BARS } from "./technicalsFixture.test";

const WEEKLY: MultiTimePeriodOptions = {
  period: { kind: "calendar", period: "week" },
  calculation: "highLow",
  heikinAshi: false,
};

test("each week of daily bars is one high–low box, the last one developing", () => {
  assert.deepEqual(multiTimePeriodBoxes(BARS, WEEKLY), [
    { left: 0, right: 6, top: 16.5, bottom: 9, body: undefined, down: false },
    {
      left: 7,
      right: 13,
      top: 19.75,
      bottom: 14.25,
      body: undefined,
      down: false,
    },
    {
      left: 14,
      right: 19,
      top: 23.75,
      bottom: 16.5,
      body: undefined,
      down: false,
    },
  ]);
});

test("open–close, OHLC and true range modes pick their box edges", () => {
  const openClose = multiTimePeriodBoxes(BARS, {
    ...WEEKLY,
    calculation: "openClose",
  });
  assert.deepEqual(
    openClose.map((box) => [box.top, box.bottom]),
    [
      [16, 9.5],
      [17, 16],
      [23, 17],
    ]
  );
  const ohlc = multiTimePeriodBoxes(BARS, { ...WEEKLY, calculation: "ohlc" });
  assert.deepEqual(ohlc[1]?.body, { top: 16, bottom: 17 });
  // The first week has no previous close and no true range box.
  const trueRange = multiTimePeriodBoxes(BARS, {
    ...WEEKLY,
    calculation: "trueRange",
  });
  assert.deepEqual(
    trueRange.map((box) => [box.left, box.top, box.bottom]),
    [
      [7, 19.75, 14.25],
      [14, 23.75, 16.5],
    ]
  );
});

test("Heikin Ashi boxes chain each week's open to the previous week's", () => {
  const boxes = multiTimePeriodBoxes(BARS, { ...WEEKLY, heikinAshi: true });
  // Week 1: close (9.5 + 16.5 + 9 + 16) / 4 = 12.75, open (9.5 + 16) / 2.
  // Week 2: open (12.75 + 12.75) / 2, close (16 + 19.75 + 14.25 + 17) / 4.
  assert.deepEqual(
    boxes.slice(0, 2).map((box) => [box.top, box.bottom, box.down]),
    [
      [16.5, 9, false],
      // The low is the lowest of the low, the HA open and the HA close.
      [19.75, 12.75, false],
    ]
  );
  const openClose = multiTimePeriodBoxes(BARS, {
    ...WEEKLY,
    heikinAshi: true,
    calculation: "openClose",
  });
  assert.deepEqual(
    openClose.slice(0, 2).map((box) => [box.top, box.bottom]),
    [
      [12.75, 12.75],
      [16.75, 12.75],
    ]
  );
});

test("Auto picks the next higher timeframe of the chart", () => {
  const minute = 60_000;
  const day = 1440 * minute;
  assert.deepEqual(multiTimePeriodAuto(10_000), {
    kind: "minutes",
    minutes: 120,
  });
  assert.deepEqual(multiTimePeriodAuto(60 * minute), {
    kind: "minutes",
    minutes: 1440,
  });
  assert.deepEqual(multiTimePeriodAuto(day), {
    kind: "calendar",
    period: "week",
  });
  assert.deepEqual(multiTimePeriodAuto(7 * day), {
    kind: "calendar",
    period: "month",
  });
  assert.deepEqual(multiTimePeriodAuto(2_628_003_000), {
    kind: "calendar",
    period: "quarter",
  });
  assert.deepEqual(multiTimePeriodAuto(3 * 2_628_003_000), {
    kind: "calendar",
    period: "year",
  });
});

test("a period that opens on the last bar is not drawn yet", () => {
  // Bar 14 opens the third week; without bar 15 only the two closed weeks show.
  assert.deepEqual(multiTimePeriodBoxes(BARS.slice(0, 15), WEEKLY), [
    { left: 0, right: 6, top: 16.5, bottom: 9, body: undefined, down: false },
    {
      left: 7,
      right: 13,
      top: 19.75,
      bottom: 14.25,
      body: undefined,
      down: false,
    },
  ]);
});
