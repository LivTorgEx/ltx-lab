import assert from "node:assert/strict";
import { test } from "node:test";

import {
  keptUpdateInterval,
  minimumUpdateInterval,
  replayBarEnd,
  replayStartCursor,
  replayStartMarker,
  replayUpdateIntervals,
  updateIntervalDivides,
  updateIntervalFits,
} from "./replayIntervals";

const SECOND = 1;
const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;
const MONTH = 2_628_003;
const T0 = Date.UTC(2026, 11, 1);
const HOUR_MS = 3_600_000;

/** A source with minutes, hours, days, weeks and months. */
const SUPPORTED = [
  MINUTE,
  3 * MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  4 * HOUR,
  12 * HOUR,
  DAY,
  WEEK,
  MONTH,
  3 * MONTH,
];

test("the smallest update interval: 1m up to daily, 1D on weekly and monthly", () => {
  assert.equal(minimumUpdateInterval(MINUTE), MINUTE);
  assert.equal(minimumUpdateInterval(4 * HOUR), MINUTE);
  assert.equal(minimumUpdateInterval(DAY), MINUTE);
  assert.equal(minimumUpdateInterval(WEEK), DAY);
  assert.equal(minimumUpdateInterval(MONTH), DAY);
});

test("an update interval is smaller and divides the chart interval; months take days or months", () => {
  assert.equal(updateIntervalDivides(HOUR, 15 * MINUTE), true);
  assert.equal(updateIntervalDivides(HOUR, 7 * MINUTE), false);
  assert.equal(updateIntervalDivides(HOUR, HOUR), false, "not smaller");
  assert.equal(updateIntervalDivides(HOUR, 2 * HOUR), false);
  assert.equal(updateIntervalDivides(4 * HOUR, 3 * HOUR), false);
  assert.equal(updateIntervalDivides(MONTH, DAY), true);
  assert.equal(
    updateIntervalDivides(MONTH, WEEK),
    false,
    "a week straddles months"
  );
  assert.equal(updateIntervalDivides(3 * MONTH, MONTH), true);
  assert.equal(updateIntervalDivides(0, 0), false);
});

test("the offered update intervals: supported, dividing, not below the minimum", () => {
  assert.deepEqual(
    replayUpdateIntervals(MINUTE, SUPPORTED, false),
    [],
    "1m is the smallest on intraday charts"
  );
  assert.deepEqual(replayUpdateIntervals(HOUR, SUPPORTED, false), [
    MINUTE,
    3 * MINUTE,
    5 * MINUTE,
    15 * MINUTE,
    30 * MINUTE,
  ]);
  assert.deepEqual(replayUpdateIntervals(DAY, SUPPORTED, false), [
    MINUTE,
    3 * MINUTE,
    5 * MINUTE,
    15 * MINUTE,
    30 * MINUTE,
    HOUR,
    2 * HOUR,
    4 * HOUR,
    12 * HOUR,
  ]);
  assert.deepEqual(
    replayUpdateIntervals(WEEK, SUPPORTED, false),
    [DAY],
    "1D at least on weekly charts"
  );
  assert.deepEqual(replayUpdateIntervals(3 * MONTH, SUPPORTED, false), [
    DAY,
    MONTH,
  ]);
  assert.deepEqual(
    replayUpdateIntervals(HOUR, [HOUR, 4 * HOUR], false),
    [],
    "nothing smaller is supported"
  );
  // The chart has no seconds intervals: a source's seconds bars are never an update interval.
  assert.deepEqual(
    replayUpdateIntervals(
      5 * MINUTE,
      [SECOND, 5 * SECOND, 15 * SECOND, MINUTE],
      false
    ),
    [MINUTE]
  );
});

test("a backtest replay offers Same as chart only", () => {
  assert.deepEqual(replayUpdateIntervals(HOUR, SUPPORTED, true), []);
  assert.deepEqual(replayUpdateIntervals(DAY, SUPPORTED, true), []);
});

test("one chart bar holds at most one request of update bars", () => {
  // A day of 1m bars is 1 440 bars: it fits; a day of 1s bars would be 86 400.
  assert.equal(updateIntervalFits(DAY, MINUTE), true);
  assert.equal(updateIntervalFits(HOUR, SECOND), false, "below the 1m minimum");
  assert.equal(updateIntervalFits(4 * HOUR, MINUTE), true);
  assert.equal(updateIntervalFits(WEEK, HOUR), false, "below the 1D minimum");
});

test("an update interval stays only while it fits the chart interval", () => {
  assert.equal(keptUpdateInterval(HOUR, 15 * MINUTE), 15 * MINUTE);
  assert.equal(keptUpdateInterval(5 * MINUTE, 15 * MINUTE), null);
  assert.equal(keptUpdateInterval(WEEK, HOUR), null);
  assert.equal(keptUpdateInterval(HOUR, null), null);
});

test("a bar ends one interval after its open; months end on the next calendar month", () => {
  assert.equal(replayBarEnd(T0, HOUR), T0 + HOUR_MS);
  assert.equal(replayBarEnd(Date.UTC(2026, 1, 1), MONTH), Date.UTC(2026, 2, 1));
});

test("the cursor of a start point: a bar shows complete, a date shows what opened by then", () => {
  const bar = { kind: "bar", open: T0 + 10 * HOUR_MS } as const;
  assert.equal(replayStartCursor(bar, HOUR, null), T0 + 10 * HOUR_MS);
  assert.equal(
    replayStartCursor(bar, HOUR, 15 * MINUTE),
    T0 + 11 * HOUR_MS - 15 * 60_000,
    "the last update bar of the chosen bar"
  );
  const date = { kind: "time", time: T0 + 10 * HOUR_MS + 20 * 60_000 } as const;
  assert.equal(replayStartCursor(date, HOUR, null), date.time);
  assert.equal(
    replayStartCursor(date, HOUR, 15 * MINUTE),
    T0 + 10 * HOUR_MS + 15 * 60_000
  );
  const edge = {
    kind: "edge",
    edge: T0 + 11 * HOUR_MS,
    marker: T0 + 9 * HOUR_MS,
  } as const;
  assert.equal(
    replayStartCursor(edge, 15 * MINUTE, null),
    T0 + 11 * HOUR_MS - 15 * 60_000
  );
  assert.equal(replayStartCursor(edge, 4 * HOUR, null), T0 + 7 * HOUR_MS);
  assert.equal(replayStartMarker(bar), bar.open);
  assert.equal(replayStartMarker(date), date.time);
  assert.equal(replayStartMarker(edge), edge.marker);
});
