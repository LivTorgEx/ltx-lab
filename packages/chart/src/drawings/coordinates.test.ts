import assert from "node:assert/strict";
import { test } from "node:test";

import {
  barTimeline,
  drawingCoordinates,
  pointsAtCoordinates,
  type BarTimeline,
} from "./coordinates";

const MINUTE = 60_000;
const START = 1_700_000_040_000;

/** Bars at `minutes` after the start (a gap is a market break). */
function timelineAt(minutes: readonly number[]): BarTimeline {
  const timeline = barTimeline(
    minutes.map((minute) => ({ timestamp: START + minute * MINUTE })),
    MINUTE
  );
  assert.ok(timeline, "the timeframe gives one bar");
  return timeline;
}

const TEN_BARS = timelineAt([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

test("a point shows its price and the number of its bar", () => {
  const rows = drawingCoordinates(
    [
      { timestamp: START + 3 * MINUTE, value: 101.5 },
      { timestamp: START + 7 * MINUTE, value: 99 },
    ],
    TEN_BARS
  );
  assert.deepEqual(rows, [
    { price: 101.5, bar: 3 },
    { price: 99, bar: 7 },
  ]);
});

test("a new bar number moves the point to that bar's open time", () => {
  const points = [{ timestamp: START + 3 * MINUTE, value: 101.5 }];
  const moved = pointsAtCoordinates(
    points,
    [{ price: 101.5, bar: 5 }],
    TEN_BARS
  );
  assert.deepEqual(moved, [{ timestamp: START + 5 * MINUTE, value: 101.5 }]);
  assert.deepEqual(drawingCoordinates(moved, TEN_BARS), [
    { price: 101.5, bar: 5 },
  ]);
});

test("bar numbers count bars, not time, across a market break", () => {
  // Bars 0, 1, 2, then a break, then bars 3 and 4 ten minutes later.
  const timeline = timelineAt([0, 1, 2, 10, 11]);
  assert.deepEqual(
    drawingCoordinates(
      [{ timestamp: START + 10 * MINUTE, value: 5 }],
      timeline
    ),
    [{ price: 5, bar: 3 }]
  );
  assert.deepEqual(
    pointsAtCoordinates(
      [{ timestamp: START + 10 * MINUTE, value: 5 }],
      [{ price: 5, bar: 4 }],
      timeline
    ),
    [{ timestamp: START + 11 * MINUTE, value: 5 }]
  );
});

test("bar numbers past the last bar and before the first are extrapolated both ways", () => {
  const future = { timestamp: START + 12 * MINUTE, value: 120 };
  const past = { timestamp: START - 2 * MINUTE, value: 80 };
  assert.deepEqual(drawingCoordinates([future, past], TEN_BARS), [
    { price: 120, bar: 12 },
    { price: 80, bar: -2 },
  ]);

  const moved = pointsAtCoordinates(
    [future, past],
    [
      { price: 120, bar: 15 },
      { price: 80, bar: -4 },
    ],
    TEN_BARS
  );
  assert.deepEqual(moved, [
    { timestamp: START + 15 * MINUTE, value: 120 },
    { timestamp: START - 4 * MINUTE, value: 80 },
  ]);
  assert.deepEqual(drawingCoordinates(moved, TEN_BARS), [
    { price: 120, bar: 15 },
    { price: 80, bar: -4 },
  ]);
});

test("a point keeps its exact time when only its price changes", () => {
  // Between bars 3 and 4: shown as bar 3, but not moved onto it.
  const point = { timestamp: START + 3 * MINUTE + 20_000, value: 100 };
  const [row] = drawingCoordinates([point], TEN_BARS);
  assert.deepEqual(row, { price: 100, bar: 3 });
  assert.deepEqual(
    pointsAtCoordinates([point], [{ price: 104.25, bar: 3 }], TEN_BARS),
    [{ timestamp: point.timestamp, value: 104.25 }]
  );
});

test("without a timeframe one bar is the spacing of the last two bars", () => {
  const ticks = [0, 4_000, 9_000].map((offset) => ({
    timestamp: START + offset,
  }));
  const timeline = barTimeline(ticks, null);
  assert.ok(timeline);
  // One bar past the last is 5 s later (the last spacing).
  assert.deepEqual(
    pointsAtCoordinates(
      [{ timestamp: START + 9_000, value: 1 }],
      [{ price: 1, bar: 3 }],
      timeline
    ),
    [{ timestamp: START + 14_000, value: 1 }]
  );
  assert.equal(barTimeline([{ timestamp: START }], null), null);
});
