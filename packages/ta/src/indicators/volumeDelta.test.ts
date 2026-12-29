import test from "node:test";
import assert from "node:assert/strict";

import {
  VolumeDelta,
  groupIntrabars,
  volumeDeltaLowerTimeframe,
} from "./volumeDelta";

// Intrabars of three chart bars. Bar A: up 5, down 3, then an unchanged
// intrabar at the previous close that keeps the down side (−1). Bar B: an
// unchanged intrabar keeps the down side (−4), one closing above the
// previous close is up (+1). Bar C: up 2.
const BAR_A = [
  { open: 10, close: 11, volume: 5 },
  { open: 11, close: 10.5, volume: 3 },
  { open: 10.5, close: 10.5, volume: 1 },
];
const BAR_B = [
  { open: 10.5, close: 10.5, volume: 4 },
  { open: 10.6, close: 10.6, volume: 1 },
];
const BAR_C = [{ open: 10, close: 12, volume: 2 }];

test("volume delta: each bar's candle runs from 0 through its running delta", () => {
  const delta = new VolumeDelta();
  assert.deepEqual(delta.next(BAR_A, true), {
    open: 0,
    high: 5,
    low: 0,
    close: 1,
  });
  assert.deepEqual(delta.next(BAR_B, true), {
    open: 0,
    high: 0,
    low: -4,
    close: -3,
  });
  assert.deepEqual(delta.next(BAR_C, true), {
    open: 0,
    high: 2,
    low: 0,
    close: 2,
  });
});

test("cumulative volume delta opens at the previous close until a new period", () => {
  const delta = new VolumeDelta();
  delta.next(BAR_A, true);
  assert.deepEqual(delta.next(BAR_B, false), {
    open: 1,
    high: 1,
    low: -3,
    close: -2,
  });
  assert.deepEqual(delta.next(BAR_C, false), {
    open: -2,
    high: 0,
    low: -2,
    close: 0,
  });
});

test("a bar without intrabars has no candle and the next one opens at 0", () => {
  const delta = new VolumeDelta();
  delta.next(BAR_A, true);
  assert.equal(delta.next([], false), undefined);
  assert.deepEqual(delta.next(BAR_C, false), {
    open: 0,
    high: 2,
    low: 0,
    close: 2,
  });
});

test("intrabars are grouped by the chart bar they open in", () => {
  const minute = 60_000;
  const bars = [0, 5 * minute, 10 * minute];
  const intrabars = [
    -minute,
    0,
    4 * minute,
    5 * minute,
    14 * minute,
    15 * minute,
  ].map((timestamp) => ({ timestamp }));
  assert.deepEqual(
    groupIntrabars(bars, intrabars, 5 * minute).map((group) =>
      group.map((bar) => bar.timestamp / minute)
    ),
    [[0, 4], [5], [14]]
  );
});

test("the lower timeframe follows the chart timeframe", () => {
  const minute = 60_000;
  const day = 1440 * minute;
  assert.equal(volumeDeltaLowerTimeframe(30_000), 1000);
  assert.equal(volumeDeltaLowerTimeframe(15 * minute), minute);
  assert.equal(volumeDeltaLowerTimeframe(day), 5 * minute);
  assert.equal(volumeDeltaLowerTimeframe(7 * day), 60 * minute);
});
