import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import {
  RANGE_PROFILE_MAX_BARS,
  footprintTimeframes,
  formatProfileVolume,
  intrabarWindow,
  rangeProfileTimeframe,
  sessionProfileTimeframe,
  splitsTimeframe,
  tpoBlockTimeframe,
  volumeDeltaIntrabarTimeframe,
} from "./lowerTimeframes";

const S = 1;
const M = 60;
const H = 3_600;
const D = 86_400;
const W = 7 * D;
const DAY_START = Date.UTC(2026, 11, 21);

function bar(timestamp: number): KLineData {
  return { timestamp, open: 1, high: 1, low: 1, close: 1, volume: 1 };
}

test("a lower timeframe splits a chart bar only when it divides it", () => {
  assert.equal(splitsTimeframe(M, 15 * M), true);
  assert.equal(splitsTimeframe(H, 45 * M), false);
  assert.equal(splitsTimeframe(H, W), true);
  assert.equal(splitsTimeframe(2 * H, H), false);
  assert.equal(splitsTimeframe(0, H), false);
});

test("footprint intrabars follow the documented sequence per chart resolution, without seconds", () => {
  // Intraday: 1 min, then 60 min (the chart reads no 1 s bars).
  assert.deepEqual(footprintTimeframes(4 * H, []), [M, H]);
  // 60 min does not split a 15 min bar.
  assert.deepEqual(footprintTimeframes(15 * M, []), [M]);
  // Daily: 1 min, then 60 min. Weekly and monthly: 60 min.
  assert.deepEqual(footprintTimeframes(D, []), [M, H]);
  assert.deepEqual(footprintTimeframes(W, []), [H]);
  assert.deepEqual(footprintTimeframes(30 * D, []), [H]);
});

test("footprint intrabars skip missing timeframes and fall back to the chart bars", () => {
  assert.deepEqual(footprintTimeframes(H, [M, 5 * M, H]), [M, H]);
  assert.deepEqual(footprintTimeframes(H, [5 * M]), [H]);
  // A source's seconds bars are never read: the chart's own bars.
  assert.deepEqual(footprintTimeframes(5 * M, [S]), [5 * M]);
});

test("session profiles read the documented lower timeframe of each chart resolution", () => {
  const table: [number, number][] = [
    [M, M],
    [4 * M, M],
    [5 * M, M],
    [15 * M, M],
    [30 * M, 5 * M],
    [45 * M, 10 * M],
    [H, 10 * M],
    [2 * H, 15 * M],
    [4 * H, 30 * M],
    [D, H],
    [W, H],
  ];
  for (const [chart, lower] of table) {
    assert.equal(
      sessionProfileTimeframe(chart, []),
      lower,
      `chart timeframe ${chart}`
    );
  }
});

test("a session profile timeframe the symbol lacks steps to the next larger one", () => {
  // 10 min is missing: 15 min; 1 min is missing on a 1 min chart: the chart bars.
  assert.equal(sessionProfileTimeframe(H, [M, 5 * M, 15 * M, H]), 15 * M);
  assert.equal(sessionProfileTimeframe(M, [5 * M]), M);
  // 11 min divides no day (the session): the next one that does.
  assert.equal(sessionProfileTimeframe(H, [11 * M, 20 * M]), 20 * M);
});

test("range profiles take the first sequence timeframe with fewer than 5000 bars", () => {
  const from = DAY_START;
  const day = (days: number) => ({
    from,
    to: from + days * D * 1_000,
    chartTimeframe: 5 * M,
    supported: [],
  });
  // 1 day = 1440 one-minute bars.
  assert.equal(rangeProfileTimeframe(day(1)), M);
  // 4 days = 5760 one-minute bars, 1152 five-minute bars.
  assert.equal(rangeProfileTimeframe(day(4)), 5 * M);
  // 400 days = 9600 hourly bars, 2400 four-hour bars.
  assert.equal(rangeProfileTimeframe(day(400)), 4 * H);
  // Beyond the daily limit: still daily bars.
  assert.equal(rangeProfileTimeframe(day(RANGE_PROFILE_MAX_BARS + 10)), D);
});

test("range profiles never read 1 s bars, even for a short range", () => {
  const input = {
    from: DAY_START,
    to: DAY_START + 3 * M * 1_000,
    chartTimeframe: H,
    supported: [],
  };
  assert.equal(rangeProfileTimeframe(input), M);
  assert.equal(rangeProfileTimeframe({ ...input, supported: [S, M] }), M);
  // Missing sequence timeframes are skipped.
  assert.equal(
    rangeProfileTimeframe({
      ...input,
      chartTimeframe: H,
      to: DAY_START + 4 * D * 1_000,
      supported: [M, 15 * M],
    }),
    15 * M
  );
});

test("TPO blocks read their own timeframe or the longest one that splits them", () => {
  assert.equal(tpoBlockTimeframe(30 * M, []), 30 * M);
  assert.equal(tpoBlockTimeframe(30 * M, [M, 5 * M, 15 * M, H]), 15 * M);
  assert.equal(tpoBlockTimeframe(30 * M, [7 * M, H]), null);
});

test("volume delta intrabars step to a supported timeframe that splits the chart bars", () => {
  assert.equal(volumeDeltaIntrabarTimeframe(M, H, []), M);
  assert.equal(volumeDeltaIntrabarTimeframe(M, H, [5 * M, 15 * M]), 5 * M);
  // Above the chart timeframe: none.
  assert.equal(volumeDeltaIntrabarTimeframe(H, 15 * M, []), null);
  // Only the chart timeframe itself is longer than asked: none.
  assert.equal(volumeDeltaIntrabarTimeframe(M, 15 * M, [15 * M]), null);
  assert.equal(volumeDeltaIntrabarTimeframe(15 * M, 15 * M, [15 * M]), 15 * M);
  // Below a minute (the automatic 1 s or a custom 30 s): 1 minute, never seconds bars.
  assert.equal(volumeDeltaIntrabarTimeframe(S, H, []), M);
  assert.equal(
    volumeDeltaIntrabarTimeframe(30 * S, H, [S, 30 * S, 5 * M]),
    5 * M
  );
});

test("the load window is the visible bars plus one screen on each side", () => {
  const bars = Array.from({ length: 100 }, (_, index) =>
    bar(DAY_START + index * H * 1_000)
  );
  const end = DAY_START + 100 * H * 1_000;
  assert.deepEqual(
    intrabarWindow({ timeframe: H, bars, from: 50, to: 60, end }),
    {
      from: DAY_START + 40 * H * 1_000,
      to: DAY_START + 70 * H * 1_000,
    }
  );
  // Clipped to the loaded bars and the data end (a replay cursor).
  assert.deepEqual(
    intrabarWindow({
      timeframe: H,
      bars,
      from: 0,
      to: 95,
      end: end - H * 1_000,
    }),
    { from: DAY_START, to: end - H * 1_000 }
  );
  assert.equal(
    intrabarWindow({ timeframe: H, bars: [], from: 0, to: 0, end }),
    null
  );
});

test("profile volumes print as TradingView abbreviates them", () => {
  assert.equal(formatProfileVolume(950), "950");
  assert.equal(formatProfileVolume(12.5), "12.5");
  assert.equal(formatProfileVolume(1_250), "1.25 K");
  assert.equal(formatProfileVolume(3_400_000), "3.4 M");
  assert.equal(formatProfileVolume(2_100_000_000), "2.1 B");
  assert.equal(formatProfileVolume(-1_500), "−1.5 K");
});
