import assert from "node:assert/strict";
import { test } from "node:test";

import type { IntervalVisibility } from "../types/client/chart";
import { DEFAULT_INTERVAL_VISIBILITY } from "./drawingSettings";
import {
  intervalVisibilityPreset,
  timeframeVisibilityInterval,
  visibleOnAllIntervals,
  visibleOnInterval,
  type VisibilityInterval,
} from "./intervalVisibility";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;
const MONTH = 2_628_003;

const on = (seconds: number, visibility: IntervalVisibility) =>
  visibleOnInterval(visibility, timeframeVisibilityInterval(seconds));

test("a drawing is drawn on every interval by default", () => {
  const visibility = DEFAULT_INTERVAL_VISIBILITY;

  [MINUTE, 59 * MINUTE, 4 * HOUR, DAY, WEEK, 90 * MINUTE, MONTH].forEach(
    (seconds) => assert.equal(on(seconds, visibility), true, String(seconds))
  );
  assert.equal(
    visibleOnInterval(visibility, { kind: "months", count: 3 }),
    true
  );
  assert.equal(visibleOnAllIntervals(visibility), true);
});

test("each timeframe is judged by the largest unit dividing it and its range", () => {
  const visibility: IntervalVisibility = {
    ...DEFAULT_INTERVAL_VISIBILITY,
    minutes: { enabled: true, from: 1, to: 15 },
    hours: { enabled: true, from: 2, to: 6 },
    weeks: { enabled: false, from: 1, to: 52 },
  };

  assert.equal(on(15 * MINUTE, visibility), true);
  assert.equal(on(59 * MINUTE, visibility), false);
  assert.equal(on(HOUR, visibility), false);
  assert.equal(on(4 * HOUR, visibility), true);
  assert.equal(on(DAY, visibility), true);
  assert.equal(on(WEEK, visibility), false);
  // 120 minutes are 2 hours.
  assert.equal(on(120 * MINUTE, visibility), true);
  assert.equal(visibleOnAllIntervals(visibility), false);
});

test("a month chart is judged by the Months row", () => {
  assert.deepEqual(timeframeVisibilityInterval(3 * MONTH), {
    kind: "months",
    count: 3,
  });
  const visibility: IntervalVisibility = {
    ...DEFAULT_INTERVAL_VISIBILITY,
    months: { enabled: true, from: 2, to: 6 },
  };
  assert.equal(on(MONTH, visibility), false);
  assert.equal(on(3 * MONTH, visibility), true);
  assert.equal(on(12 * MONTH, visibility), false);
  assert.equal(on(WEEK, visibility), true);
  const only = intervalVisibilityPreset(
    "current_only",
    timeframeVisibilityInterval(MONTH)
  );
  assert.equal(on(MONTH, only), true);
  assert.equal(on(3 * MONTH, only), false);
  assert.equal(on(WEEK, only), false);
});

test("presets of the context menu, on 4 hours", () => {
  const current: VisibilityInterval = timeframeVisibilityInterval(4 * HOUR);

  const above = intervalVisibilityPreset("current_and_above", current);
  assert.equal(on(HOUR, above), false);
  assert.equal(on(4 * HOUR, above), true);
  assert.equal(on(12 * HOUR, above), true);
  assert.equal(on(WEEK, above), true);
  assert.equal(on(15 * MINUTE, above), false);

  const below = intervalVisibilityPreset("current_and_below", current);
  assert.equal(on(MINUTE, below), true);
  assert.equal(on(4 * HOUR, below), true);
  assert.equal(on(5 * HOUR, below), false);
  assert.equal(on(DAY, below), false);

  const only = intervalVisibilityPreset("current_only", current);
  assert.equal(on(4 * HOUR, only), true);
  assert.equal(on(3 * HOUR, only), false);
  assert.equal(on(4 * MINUTE, only), false);

  const all = intervalVisibilityPreset("all", current);
  assert.equal(visibleOnAllIntervals(all), true);
});
