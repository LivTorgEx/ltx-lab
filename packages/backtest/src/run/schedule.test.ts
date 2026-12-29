import assert from "node:assert/strict";
import { test } from "node:test";

import { CooperativeClock, ProgressReporter, scheduleBars } from "./schedule";
import type { Candle } from "@ltx-lab/ta";
import type { BacktestProgressPhase } from "../protocol";

function candle(timestamp: number): Candle {
  return { timestamp, open: 1, high: 1, low: 1, close: 1, volume: 0 };
}

test("only candles opening inside the range are simulated, with their close times", () => {
  const candles = [0, 60_000, 120_000, 180_000, 240_000].map(candle);
  const bars = scheduleBars(candles, { start: 60_000, end: 180_000 }, 60);
  assert.deepEqual(
    bars.map((bar) => [bar.candle.timestamp, bar.close]),
    [
      [60_000, 120_000],
      [120_000, 180_000],
    ]
  );
  assert.deepEqual(scheduleBars([], { start: 0, end: 1 }, 60), []);
});

test("the cooperative clock pauses once its interval passed", async () => {
  let now = 1_000;
  let pauses = 0;
  const clock = new CooperativeClock(
    50,
    () => {
      pauses += 1;
      now += 5;
      return Promise.resolve();
    },
    () => now
  );
  assert.equal(clock.due(), false);
  now += 49;
  assert.equal(clock.due(), false);
  now += 1;
  assert.equal(clock.due(), true);
  await clock.pause();
  assert.equal(pauses, 1);
  // The interval restarts after the pause.
  assert.equal(clock.due(), false);
  now += 50;
  assert.equal(clock.due(), true);
});

test("progress is reported only when the whole percent changes", () => {
  const reports: [BacktestProgressPhase, number][] = [];
  const progress = new ProgressReporter("simulate", (phase, percent) => {
    reports.push([phase, percent]);
  });
  progress.update(0, 300);
  progress.update(1, 300);
  progress.update(2, 300);
  progress.update(3, 300);
  progress.update(300, 300);
  progress.update(301, 300);
  assert.deepEqual(reports, [
    ["simulate", 0],
    ["simulate", 1],
    ["simulate", 100],
  ]);
  const empty: number[] = [];
  new ProgressReporter("fetch", (_, percent) => empty.push(percent)).update(
    0,
    0
  );
  assert.deepEqual(empty, [100]);
});

test("after repeat() the next update reports even an unchanged percent", () => {
  const reports: number[] = [];
  const progress = new ProgressReporter("fetch", (_, percent) => {
    reports.push(percent);
  });
  assert.equal(progress.percent, 0);
  progress.update(1, 3);
  assert.equal(progress.percent, 33);
  progress.repeat();
  assert.equal(progress.percent, 33);
  progress.update(1, 3);
  progress.update(1, 3);
  assert.deepEqual(reports, [33, 33]);
});
