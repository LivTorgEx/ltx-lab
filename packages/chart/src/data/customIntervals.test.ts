import assert from "node:assert/strict";
import { test } from "node:test";

import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import {
  canAggregateInterval,
  intervalMonths,
  intervalPlan,
  intervalPlanFrom,
  planSourceTimeframe,
  resolveIntervalTimeframe,
  sourceBarsPerBucket,
  timeframesKey,
  timeframesOfKey,
} from "./customIntervals";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;

test("an interval the source has, or any while the list is unknown, loads as it is", () => {
  assert.deepEqual(intervalPlan(HOUR, [MINUTE, HOUR]), {
    kind: "native",
    timeframe: HOUR,
  });
  assert.deepEqual(intervalPlan(7 * MINUTE, []), {
    kind: "native",
    timeframe: 7 * MINUTE,
  });
});

test("a missing interval is built from the largest supported timeframe dividing it", () => {
  // 7m: 5m does not divide it, 1m does.
  assert.deepEqual(intervalPlan(7 * MINUTE, [MINUTE, 5 * MINUTE, HOUR]), {
    kind: "aggregate",
    timeframe: 7 * MINUTE,
    source: MINUTE,
  });
  // A missing 2h: 1h is the largest divisor (4h is larger but does not divide it).
  assert.deepEqual(
    intervalPlan(2 * HOUR, [MINUTE, 5 * MINUTE, HOUR, 4 * HOUR]),
    { kind: "aggregate", timeframe: 2 * HOUR, source: HOUR }
  );
  assert.deepEqual(intervalPlan(2 * WEEK, [HOUR, DAY, WEEK]), {
    kind: "aggregate",
    timeframe: 2 * WEEK,
    source: WEEK,
  });
});

test("months are built from month bars of a dividing count, or from bars dividing a day", () => {
  assert.deepEqual(intervalPlan(3 * MONTH_SECONDS, [DAY, MONTH_SECONDS]), {
    kind: "aggregate",
    timeframe: 3 * MONTH_SECONDS,
    source: MONTH_SECONDS,
  });
  // Weeks straddle months: a month is built from the day bars.
  assert.deepEqual(intervalPlan(MONTH_SECONDS, [HOUR, DAY, WEEK]), {
    kind: "aggregate",
    timeframe: MONTH_SECONDS,
    source: DAY,
  });
  // 2M bars do not build a quarter.
  assert.deepEqual(intervalPlan(3 * MONTH_SECONDS, [DAY, 2 * MONTH_SECONDS]), {
    kind: "aggregate",
    timeframe: 3 * MONTH_SECONDS,
    source: DAY,
  });
  assert.equal(intervalMonths(6 * MONTH_SECONDS), 6);
  assert.equal(intervalMonths(30 * DAY), null);
});

test("nothing builds an interval without a divisor or when a bucket needs more than one request", () => {
  assert.equal(intervalPlan(90, [MINUTE]), null);
  assert.equal(intervalPlan(30, [MINUTE, HOUR]), null);
  // A month from 1m bars needs 44 640 bars per bucket.
  assert.equal(sourceBarsPerBucket(MONTH_SECONDS, MINUTE), 44_640);
  assert.equal(intervalPlan(MONTH_SECONDS, [MINUTE]), null);
  assert.equal(sourceBarsPerBucket(3 * MONTH_SECONDS, DAY), 93);
  assert.equal(sourceBarsPerBucket(3 * MONTH_SECONDS, MONTH_SECONDS), 3);
  assert.equal(sourceBarsPerBucket(7 * MINUTE, MINUTE), 7);
});

test("the menu offers only intervals the chart builds", () => {
  assert.equal(canAggregateInterval(7 * MINUTE, [MINUTE, HOUR]), true);
  assert.equal(canAggregateInterval(HOUR, [MINUTE, HOUR]), false);
  assert.equal(canAggregateInterval(90, [MINUTE, HOUR]), false);
});

test("a stored interval stays when it is built, else falls back to 1 minute", () => {
  assert.equal(resolveIntervalTimeframe(7 * MINUTE, [MINUTE, HOUR]), 420);
  assert.equal(resolveIntervalTimeframe(90, [MINUTE, HOUR]), MINUTE);
  assert.equal(resolveIntervalTimeframe(15, [MINUTE, HOUR]), MINUTE);
  assert.equal(resolveIntervalTimeframe(HOUR, []), HOUR);
});

test("a plan names the bars it requests", () => {
  assert.deepEqual(intervalPlanFrom(2 * HOUR, HOUR), {
    kind: "aggregate",
    timeframe: 2 * HOUR,
    source: HOUR,
  });
  assert.deepEqual(intervalPlanFrom(HOUR, HOUR), {
    kind: "native",
    timeframe: HOUR,
  });
  assert.equal(planSourceTimeframe(intervalPlanFrom(2 * HOUR, HOUR)), HOUR);
  assert.equal(planSourceTimeframe(intervalPlanFrom(HOUR, HOUR)), HOUR);
});

test("a timeframe list key stays equal while the values do", () => {
  assert.equal(timeframesKey([HOUR, MINUTE, MINUTE]), "60,3600");
  assert.equal(timeframesKey([MINUTE, HOUR]), timeframesKey([HOUR, MINUTE]));
  assert.deepEqual(timeframesOfKey("60,3600"), [MINUTE, HOUR]);
  assert.deepEqual(timeframesOfKey(timeframesKey([])), []);
});
