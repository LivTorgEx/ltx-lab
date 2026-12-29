import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SIMULATION_DISABLED_REASON,
  dateRangeStart,
  dateRangeStates,
  nearestSupportedTimeframe,
  type DateRangeId,
  type DateRangeState,
} from "./dateRanges";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;
const ALL_TIMEFRAMES = [
  MINUTE,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  4 * HOUR,
  DAY,
  WEEK,
];

function stateOf(states: readonly DateRangeState[], id: DateRangeId) {
  const state = states.find((entry) => entry.range.id === id);
  assert.ok(state !== undefined);
  return state;
}

test("each range switches to TradingView's interval when the chart supports it", () => {
  const states = dateRangeStates({ supported: ALL_TIMEFRAMES, locked: false });
  const intervals = Object.fromEntries(
    states.map((state) => [state.range.id, state.interval])
  );
  assert.deepEqual(intervals, {
    "1D": MINUTE,
    "5D": 5 * MINUTE,
    "1M": 30 * MINUTE,
    "3M": HOUR,
    "6M": 2 * HOUR,
    YTD: DAY,
    "1Y": DAY,
    "5Y": WEEK,
    All: WEEK,
  });
  assert.ok(states.every((state) => !state.disabled && state.reason === null));
});

test("a missing interval uses the nearest supported one, a tie the larger", () => {
  assert.equal(
    nearestSupportedTimeframe(30 * MINUTE, [15 * MINUTE, HOUR]),
    15 * MINUTE
  );
  assert.equal(nearestSupportedTimeframe(2 * HOUR, [HOUR, 3 * HOUR]), 3 * HOUR);
  assert.equal(
    nearestSupportedTimeframe(MINUTE, [5 * MINUTE, DAY]),
    5 * MINUTE
  );

  const states = dateRangeStates({
    supported: [15 * MINUTE, HOUR, 4 * HOUR],
    locked: false,
  });
  assert.equal(stateOf(states, "1M").interval, 15 * MINUTE);
  assert.equal(stateOf(states, "6M").interval, HOUR);
  assert.equal(stateOf(states, "5Y").interval, 4 * HOUR);
  assert.equal(stateOf(states, "All").interval, 4 * HOUR);
});

test("a range without a supported interval is disabled", () => {
  const states = dateRangeStates({ supported: [], locked: false });
  assert.ok(states.every((state) => state.disabled && state.interval === null));
});

test("every range is disabled while the timeframe is locked", () => {
  const states = dateRangeStates({ supported: ALL_TIMEFRAMES, locked: true });
  assert.ok(states.every((state) => state.disabled));
  assert.ok(states.every((state) => state.reason === null));
});

test("a range whose interval the Simulation rejects is disabled with the reason", () => {
  const states = dateRangeStates({
    supported: ALL_TIMEFRAMES,
    locked: false,
    isTimeframeAllowed: (seconds) => seconds % MINUTE === 0 && seconds <= DAY,
  });
  assert.deepEqual(
    [stateOf(states, "5Y").disabled, stateOf(states, "5Y").reason],
    [true, SIMULATION_DISABLED_REASON]
  );
  assert.deepEqual(
    [stateOf(states, "1Y").disabled, stateOf(states, "1Y").reason],
    [false, null]
  );
});

test("Year to day starts on 1 January 00:00 in the chart's time zone", () => {
  const now = Date.UTC(2026, 11, 23, 10, 48);
  assert.equal(
    dateRangeStart({ kind: "year_to_date" }, now, "UTC"),
    Date.UTC(2026, 0, 1)
  );
  assert.equal(
    dateRangeStart({ kind: "year_to_date" }, now, "Asia/Tokyo"),
    Date.UTC(2025, 11, 31, 15)
  );
  // 2027-01-01 03:00 in Tokyo is still 2026 in New York.
  const newYearTokyo = Date.UTC(2026, 11, 31, 18);
  assert.equal(
    dateRangeStart({ kind: "year_to_date" }, newYearTokyo, "America/New_York"),
    Date.UTC(2026, 0, 1, 5)
  );
});

test("day and month ranges start at the same wall-clock time back, clamped to the month", () => {
  const now = Date.UTC(2026, 2, 31, 12);
  assert.equal(
    dateRangeStart({ kind: "days", days: 5 }, now, "UTC"),
    Date.UTC(2026, 2, 26, 12)
  );
  assert.equal(
    dateRangeStart({ kind: "months", months: 1 }, now, "UTC"),
    Date.UTC(2026, 1, 28, 12)
  );
  assert.equal(
    dateRangeStart({ kind: "months", months: 60 }, now, "UTC"),
    Date.UTC(2021, 2, 31, 12)
  );
  // Across Berlin's change to summer time the wall-clock time stays 13:00.
  assert.equal(
    dateRangeStart(
      { kind: "days", days: 1 },
      Date.UTC(2026, 2, 29, 11),
      "Europe/Berlin"
    ),
    Date.UTC(2026, 2, 28, 12)
  );
  assert.equal(dateRangeStart({ kind: "all" }, now, "UTC"), null);
});
