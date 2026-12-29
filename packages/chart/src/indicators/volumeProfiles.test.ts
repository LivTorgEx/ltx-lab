import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import {
  AUTO_ANCHORED_DEFAULTS,
  AUTO_ANCHORED_VOLUME_PROFILE,
  CUMULATIVE_VOLUME_DELTA,
  PERIODIC_DEFAULTS,
  PERIODIC_VOLUME_PROFILE,
  SESSION_DEFAULTS,
  SESSION_HD_DEFAULTS,
  SESSION_VOLUME_PROFILE,
  SESSION_VOLUME_PROFILE_HD,
  TIME_PRICE_OPPORTUNITY,
  TPO_DEFAULTS,
  VISIBLE_RANGE_DEFAULTS,
  VISIBLE_RANGE_VOLUME_PROFILE,
  VOLUME_DELTA,
  autoAnchorOf,
  autoAnchorStart,
  autoAnchoredProfile,
  hdProfile,
  hdRowCount,
  hdRows,
  hdSessions,
  intrabarIndicatorRequest,
  periodicIndicatorProfiles,
  rangeProfileRows,
  sessionIndicatorProfiles,
  tpoIndicatorRows,
  tpoIndicatorStyle,
  visibleRangeProfile,
  type IntrabarIndicatorData,
} from "./volumeProfiles";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const TEN_MINUTES_MS = 600_000;
const DAY1 = Date.UTC(2026, 11, 21);
const DAY2 = DAY1 + DAY_MS;

function kline(
  timestamp: number,
  [open, high, low, close, volume]: [number, number, number, number, number]
): KLineData {
  return { timestamp, open, high, low, close, volume };
}

/** Hourly chart bars of 21 and 22 December. */
const CHART = Array.from({ length: 48 }, (_, index) =>
  kline(DAY1 + index * HOUR_MS, [112, 124, 100, 112, 100])
);

/**
 * 10 min bars of both days, each trading 100–124 with volume 24 (one per row of 24), and
 * 50 traded at 110.5 at 12:00 on 21 December and at 105.5 at 05:00 on 22 December.
 */
const LOWER: KLineData[] = [
  ...Array.from({ length: 2 * 144 }, (_, index) =>
    kline(DAY1 + index * TEN_MINUTES_MS, [112, 124, 100, 112, 24])
  ),
  kline(DAY1 + 12 * HOUR_MS, [110.5, 110.5, 110.5, 110.5, 50]),
  kline(DAY2 + 5 * HOUR_MS, [105.5, 105.5, 105.5, 105.5, 50]),
].sort((left, right) => left.timestamp - right.timestamp);

const DATA: IntrabarIndicatorData = {
  bars: LOWER,
  timeframe: 600,
  tickSize: null,
};

test("visible range: one profile of the visible bars' lower-timeframe bars", () => {
  const rows = rangeProfileRows(CHART, DATA);
  assert.equal(rows.length, 48);
  assert.equal(rows[0]?.bars.length, 6);
  assert.equal(rows[12]?.bars.length, 7);
  // Bars 12 to 23: 72 per row, 50 more at 110.5.
  const profile = visibleRangeProfile(
    rows,
    CHART,
    12,
    24,
    VISIBLE_RANGE_DEFAULTS
  );
  assert.equal(profile?.start, DAY1 + 12 * HOUR_MS);
  assert.equal(profile?.end, DAY2);
  assert.equal(profile?.rows.length, 24);
  assert.equal(profile?.rows[10]?.up, 122);
  assert.equal(profile?.poc, 10);
  // 1778 in all, 1244.6 allowed: the POC and 15 rows of 72.
  assert.deepEqual(profile?.valueArea, { low: 3, high: 18 });
  assert.deepEqual(rangeProfileRows(CHART, undefined)[0], {
    bars: [],
    tickSize: null,
  });
});

test("visible range: Ticks per row sizes the rows with the fed price tick", () => {
  const ticksPerRow = [1, 6, 0, 70, 30, 1];
  // Ticks per row 6 at tick 0.5: rows of 3 from 100 to 124.
  const profile = visibleRangeProfile(
    rangeProfileRows(CHART, { ...DATA, tickSize: 0.5 }),
    CHART,
    12,
    24,
    ticksPerRow
  );
  assert.equal(profile?.rows.length, 8);
  assert.equal(profile?.rows[0]?.low, 100);
  assert.equal(profile?.rows[0]?.high, 103);
  // 216 per row, 50 more at 110.5 in the row 109 to 112.
  assert.equal(profile?.poc, 3);
  // Without the symbol's tick there are no ticks to count.
  assert.equal(
    visibleRangeProfile(
      rangeProfileRows(CHART, DATA),
      CHART,
      12,
      24,
      ticksPerRow
    ),
    null
  );
});

test("session: one profile per UTC day with its POC and value area", () => {
  const { profiles } = sessionIndicatorProfiles(CHART, DATA, SESSION_DEFAULTS);
  assert.deepEqual(
    profiles.map(({ start, rows, poc, valueArea }) => [
      start,
      rows.length,
      poc,
      valueArea,
    ]),
    [
      [DAY1, 24, 10, { low: 3, high: 18 }],
      [DAY2, 24, 5, { low: 0, high: 15 }],
    ]
  );
  // Ticks per row 6 at tick 0.5: rows of 3.
  const ticks = sessionIndicatorProfiles(
    CHART,
    { ...DATA, tickSize: 0.5 },
    [1, 6, 0, 70, 0, 0, 0, 0, 0]
  );
  assert.equal(ticks.profiles[0]?.rows.length, 8);
  // Above 1D: none.
  const weekly = [
    kline(DAY1, [1, 1, 1, 1, 1]),
    kline(DAY1 + 7 * DAY_MS, [1, 1, 1, 1, 1]),
  ];
  assert.deepEqual(
    sessionIndicatorProfiles(weekly, DATA, SESSION_DEFAULTS).profiles,
    []
  );
});

test("session HD: rows follow the session's height on screen", () => {
  assert.equal(hdRowCount(50), 24);
  assert.equal(hdRowCount(192), 48);
  assert.equal(hdRowCount(1e9), 6_000);
  const sessions = hdSessions(CHART, DATA);
  assert.deepEqual(
    sessions.map(({ span, bars, low, high }) => [
      span.start,
      bars.length,
      low,
      high,
    ]),
    [
      [DAY1, 145, 100, 124],
      [DAY2, 145, 100, 124],
    ]
  );
  // A session without lower-timeframe bars keeps its bars' rows empty.
  const rows = hdRows(CHART, {
    ...DATA,
    bars: LOWER.filter(({ timestamp }) => timestamp >= DAY2),
  });
  assert.equal(rows.length, 48);
  assert.equal(rows[0]?.profile, null);
  assert.equal(rows[24]?.profile?.span.start, DAY2);
  const [first] = sessions;
  // 192 px: 48 rows of 0.5; 110.5 opens the row above the border.
  const profile = hdProfile(
    first ?? assert.fail("no session"),
    192,
    SESSION_HD_DEFAULTS,
    null
  );
  assert.equal(profile?.rows.length, 48);
  assert.equal(profile?.poc, 21);
  // 3506 in all, 2454.2 allowed: the POC (122) and 32 rows of 72.
  assert.deepEqual(profile?.valueArea, { low: 5, high: 37 });
});

test("periodic: profiles of days, hours or bars from the start of the year", () => {
  const days = periodicIndicatorProfiles(
    CHART,
    DATA,
    PERIODIC_DEFAULTS
  ).profiles;
  assert.deepEqual(
    days.map(({ start, poc }) => [start, poc]),
    [
      [DAY1, 10],
      [DAY2, 5],
    ]
  );
  const sixHours = periodicIndicatorProfiles(
    CHART,
    DATA,
    [6, 2, 0, 24, 0, 70, 0, 0, 0, 0, 0]
  ).profiles;
  assert.equal(sixHours.length, 8);
  assert.equal(sixHours[2]?.start, DAY1 + 12 * HOUR_MS);
  assert.equal(sixHours[2]?.poc, 10);
  const twelveBars = periodicIndicatorProfiles(
    CHART,
    DATA,
    [12, 0, 0, 24, 0, 70, 0, 0, 0, 0, 0]
  ).profiles;
  assert.deepEqual(
    twelveBars.map(({ start }) => start),
    [DAY1, DAY1 + 12 * HOUR_MS, DAY2, DAY2 + 12 * HOUR_MS]
  );
  assert.equal(twelveBars[1]?.poc, 10);
});

test("auto anchored: one profile from the anchor to the last bar", () => {
  // Intraday Auto: the session of the last bar.
  assert.equal(autoAnchorStart(CHART, AUTO_ANCHORED_DEFAULTS), DAY2);
  const profile = autoAnchoredProfile(CHART, DATA, AUTO_ANCHORED_DEFAULTS);
  assert.equal(profile?.start, DAY2);
  assert.equal(profile?.end, DAY2 + DAY_MS);
  assert.equal(profile?.poc, 5);
  // 144 per row plus 50 at 105.5: the POC, then rows by distance until 70 %.
  assert.deepEqual(profile?.valueArea, { low: 0, high: 15 });
});

test("auto anchored: anchors by extreme bars and calendar periods", () => {
  const bars = CHART.map((bar, index) => ({
    ...bar,
    high: index === 45 ? 130 : bar.high,
    low: index === 44 ? 95 : bar.low,
    volume: index === 46 ? 999 : bar.volume,
  }));
  const anchor = (choice: number) =>
    autoAnchorStart(bars, [choice, 5, ...AUTO_ANCHORED_DEFAULTS.slice(2)]);
  assert.equal(anchor(1), DAY1 + 45 * HOUR_MS);
  assert.equal(anchor(2), DAY1 + 44 * HOUR_MS);
  assert.equal(anchor(3), DAY1 + 46 * HOUR_MS);
  assert.equal(anchor(4), DAY2);
  assert.equal(anchor(5), DAY1);
  assert.equal(anchor(6), Date.UTC(2026, 11, 1));
  assert.equal(anchor(7), Date.UTC(2026, 9, 1));
  assert.equal(anchor(8), Date.UTC(2026, 0, 1));
  assert.equal(anchor(9), Date.UTC(2020, 0, 1));
  assert.equal(anchor(10), Date.UTC(2000, 0, 1));
  // Auto by chart timeframe.
  assert.equal(autoAnchorOf(HOUR_MS), "session");
  assert.equal(autoAnchorOf(DAY_MS), "month");
  assert.equal(autoAnchorOf(7 * DAY_MS), "quarter");
  assert.equal(autoAnchorOf(30 * DAY_MS), "year");
  assert.equal(autoAnchorOf(90 * DAY_MS), "decade");
});

test("time price opportunity: each bar's row holds its period's profile", () => {
  const block = (
    index: number,
    prices: [number, number, number, number, number]
  ) => kline(DAY1 + index * 1_800_000, prices);
  const blocks = [
    block(0, [101, 103, 100, 102, 30]),
    block(1, [102, 104, 101, 103, 30]),
    block(2, [103, 103, 102, 102, 10]),
    block(3, [102, 102, 102, 102, 10]),
    block(4, [105, 106, 105, 106, 10]),
  ];
  const params = [0, 1, 1_800, 1, 70, 2, 1, 0];
  const rows = tpoIndicatorRows(
    blocks,
    { bars: blocks, timeframe: 1_800, tickSize: 1 },
    params
  );
  assert.equal(rows.length, 5);
  const profile = rows[4]?.profile;
  assert.equal(rows[0]?.profile, profile);
  assert.equal(profile?.poc, 2);
  assert.deepEqual(profile?.valueArea, { low: 1, high: 3 });
  assert.equal(profile?.rows.length, 7);
  assert.deepEqual(tpoIndicatorRows(blocks, undefined, params)[0], {
    profile: null,
  });
});

test("time price opportunity inputs map onto the chart type's style", () => {
  const style = tpoIndicatorStyle([1, 2, 3_600, 4, 60, 3, 0, 1]);
  assert.equal(style.period, "week");
  assert.equal(style.periods, 2);
  assert.equal(style.blockSize, 3_600);
  assert.deepEqual(style.rowSize, { kind: "ticks", ticksPerRow: 4 });
  assert.equal(style.valueAreaPercent, 60);
  assert.equal(style.initialBalance.blocks, 3);
  assert.equal(style.volumeProfile.visible, false);
  assert.deepEqual(tpoIndicatorStyle(TPO_DEFAULTS).rowSize, { kind: "auto" });
});

test("each intrabar indicator requests its documented bars for the view", () => {
  const view = {
    timeframe: 3_600,
    bars: CHART,
    from: 40,
    to: 48,
    end: DAY2 + DAY_MS,
  };
  const request = (name: string, params: readonly number[]) =>
    intrabarIndicatorRequest(name, params, view, []);
  // 8 visible hours: 1 min bars (480 < 5000) over the window.
  assert.deepEqual(
    request(VISIBLE_RANGE_VOLUME_PROFILE, VISIBLE_RANGE_DEFAULTS),
    {
      timeframes: [60],
      from: DAY1 + 32 * HOUR_MS,
      to: DAY2 + DAY_MS,
    }
  );
  for (const name of [SESSION_VOLUME_PROFILE, SESSION_VOLUME_PROFILE_HD]) {
    assert.deepEqual(request(name, SESSION_DEFAULTS), {
      timeframes: [600],
      from: DAY2,
      to: DAY2 + DAY_MS,
    });
  }
  assert.deepEqual(request(PERIODIC_VOLUME_PROFILE, PERIODIC_DEFAULTS), {
    timeframes: [600],
    from: DAY2,
    to: DAY2 + DAY_MS,
  });
  assert.deepEqual(
    request(AUTO_ANCHORED_VOLUME_PROFILE, AUTO_ANCHORED_DEFAULTS),
    {
      timeframes: [60],
      from: DAY2,
      to: DAY2 + DAY_MS,
    }
  );
  assert.deepEqual(request(TIME_PRICE_OPPORTUNITY, TPO_DEFAULTS), {
    timeframes: [1_800],
    from: DAY2,
    to: DAY2 + DAY_MS,
  });
  assert.deepEqual(request(VOLUME_DELTA, [0, 60]), {
    timeframes: [60],
    from: DAY1 + 32 * HOUR_MS,
    to: DAY2 + DAY_MS,
  });
  assert.deepEqual(request(VOLUME_DELTA, [1, 300]), {
    timeframes: [300],
    from: DAY1 + 32 * HOUR_MS,
    to: DAY2 + DAY_MS,
  });
  // Cumulative volume delta accumulates from its anchor period (a day).
  assert.deepEqual(request(CUMULATIVE_VOLUME_DELTA, [0, 0, 60]), {
    timeframes: [60],
    from: DAY2,
    to: DAY2 + DAY_MS,
  });
  assert.equal(request("Moving average", []), null);
});
