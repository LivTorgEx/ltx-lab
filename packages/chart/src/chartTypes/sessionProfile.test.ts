import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import type { ChartSessionProfileTypeStyle } from "../types/client/chart";
import type { IntrabarFrame } from "./lowerTimeframes";
import {
  crossingTime,
  priceProfile,
  profileExtensions,
  profileGeometry,
  profilePeriodStart,
  profileSpans,
  sessionHistogramStyle,
  sessionIntrabarRequest,
  sessionProfiles,
  sessionStart,
  spanProfiles,
  type PriceProfile,
  type ProfileBar,
  type SpanProfileCache,
} from "./sessionProfile";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const TEN_MINUTES_MS = 600_000;
const DAY1 = Date.UTC(2026, 11, 21);
const STYLE: ChartSessionProfileTypeStyle =
  DEFAULT_CHART_TYPE_STYLES.session_volume_profile;

/** 10 min bars over `days` UTC days, each trading 100–124 with volume 24 (one per row). */
function lowerBars(days: number): ProfileBar[] {
  return Array.from({ length: days * 144 }, (_, index) => ({
    timestamp: DAY1 + index * TEN_MINUTES_MS,
    open: 112,
    high: 124,
    low: 100,
    close: 112,
    volume: 24,
  }));
}

/** A trade-sized bar at one price, at `time`. */
function spike(time: number, price: number, volume: number): ProfileBar {
  return {
    timestamp: time,
    open: price,
    high: price,
    low: price,
    close: price,
    volume,
  };
}

function withSpike(bars: ProfileBar[], extra: ProfileBar): ProfileBar[] {
  return [...bars, extra].sort(
    (left, right) => left.timestamp - right.timestamp
  );
}

const HOURS = Array.from({ length: 48 }, (_, index) => DAY1 + index * HOUR_MS);

test("the session volume profile gets one profile of 24 rows per UTC day", () => {
  const bars = withSpike(lowerBars(2), spike(DAY1 + 12 * HOUR_MS, 110.5, 50));
  const profiles = sessionProfiles(HOURS, HOUR_MS, bars, STYLE, null);
  assert.deepEqual(
    profiles.map(({ start, end, rows }) => [start, end, rows.length]),
    [
      [DAY1, DAY1 + DAY_MS, 24],
      [DAY1 + DAY_MS, DAY1 + 2 * DAY_MS, 24],
    ]
  );
  const [first] = profiles;
  assert.equal(first?.rows[0]?.low, 100);
  assert.equal(first?.rows[23]?.high, 124);
  // 144 per row, the row of 110.5 also holds the 50.
  assert.equal(first?.rows[10]?.up, 194);
  assert.equal(first?.rows[11]?.up, 144);
});

test("the session POC is the largest row and the value area holds 70 % of the volume", () => {
  const bars = withSpike(lowerBars(1), spike(DAY1 + 12 * HOUR_MS, 110.5, 50));
  const [profile] = sessionProfiles(
    HOURS.slice(0, 24),
    HOUR_MS,
    bars,
    STYLE,
    null
  );
  assert.equal(profile?.poc, 10);
  // 3506 in all, 2454.2 allowed: the POC (194) and 15 rows of 144, nearest first, the
  // upper one on a tie.
  assert.deepEqual(profile?.valueArea, { low: 3, high: 18 });
});

test("ticks per row size the rows in whole ticks", () => {
  const bars = lowerBars(1);
  const [profile] = sessionProfiles(
    HOURS.slice(0, 24),
    HOUR_MS,
    bars,
    { ...STYLE, rowsLayout: { kind: "ticks", ticksPerRow: 8 } },
    0.5
  );
  // 24 / (8 × 0.5) = 6 rows of 4.
  assert.equal(profile?.rows.length, 6);
  assert.equal(profile?.rows[0]?.high, 104);
});

test("developing POC follows the profile after each chart bar", () => {
  const bars = withSpike(lowerBars(1), spike(DAY1 + 12 * HOUR_MS, 110.5, 50));
  const [profile] = sessionProfiles(
    HOURS.slice(0, 24),
    HOUR_MS,
    bars,
    { ...STYLE, developingPoc: true },
    null
  );
  const developing = profile?.developing ?? [];
  assert.equal(developing.length, 24);
  // Equal rows: the upper one; once the 50 traded: its row.
  assert.equal(developing[0]?.poc, 123.5);
  assert.equal(developing[11]?.poc, 123.5);
  assert.equal(developing[12]?.poc, 110.5);
  assert.equal(developing[23]?.poc, 110.5);
});

test("a session without lower-timeframe bars gets no profile", () => {
  const profiles = sessionProfiles(HOURS, HOUR_MS, lowerBars(1), STYLE, null);
  assert.deepEqual(
    profiles.map(({ start }) => start),
    [DAY1]
  );
});

test("periodic profiles align to the start of the year", () => {
  const time = Date.UTC(2026, 11, 23, 15, 40);
  assert.equal(profilePeriodStart(time, "hour", 4), Date.UTC(2026, 11, 23, 12));
  assert.equal(
    profilePeriodStart(time, "minute", 30),
    Date.UTC(2026, 11, 23, 15, 30)
  );
  // 23 December is day 356: periods of 3 days start on days 354, 357, …
  assert.equal(profilePeriodStart(time, "day", 3), Date.UTC(2026, 11, 21));
  assert.equal(profilePeriodStart(time, "month", 2), Date.UTC(2026, 10, 1));
  // 2026 starts on a Thursday: its first week period starts on 1 January.
  assert.equal(
    profilePeriodStart(Date.UTC(2026, 0, 2), "week", 1),
    Date.UTC(2026, 0, 1)
  );
  assert.equal(
    profilePeriodStart(Date.UTC(2026, 0, 6), "week", 1),
    Date.UTC(2026, 0, 5)
  );
  assert.equal(sessionStart(time), Date.UTC(2026, 11, 23));
});

test("chart bars group into spans that end where the next one starts", () => {
  const spans = profileSpans(HOURS.slice(20, 28), HOUR_MS, sessionStart);
  assert.deepEqual(
    spans.map(({ start, end, barTimes }) => [start, end, barTimes.length]),
    [
      [DAY1, DAY1 + DAY_MS, 4],
      [DAY1 + DAY_MS, DAY1 + DAY_MS + 4 * HOUR_MS, 4],
    ]
  );
});

test("an unchanged span keeps its profile; a live bar rebuilds only its span", () => {
  const bars = lowerBars(2);
  const spans = profileSpans(HOURS, HOUR_MS, sessionStart);
  const options = {
    layout: { kind: "numberOfRows" as const, rows: 24 },
    tickSize: null,
    valueAreaPercent: 70,
  };
  const cache: SpanProfileCache = new Map();
  const first = spanProfiles(spans, bars, options, false, HOUR_MS, cache);
  const last = bars[bars.length - 1];
  const live = [
    ...bars.slice(0, -1),
    { ...(last ?? spike(DAY1, 1, 1)), high: 130, volume: 30 },
  ];
  const second = spanProfiles(spans, live, options, false, HOUR_MS, cache);
  assert.equal(second[0], first[0]);
  assert.notEqual(second[1], first[1]);
  assert.equal(second[1]?.rows[23]?.high, 130);
});

test("a profile over too many rows is not built", () => {
  assert.equal(
    priceProfile(lowerBars(1), DAY1, DAY1 + DAY_MS, {
      layout: { kind: "ticksPerRow", ticks: 1 },
      tickSize: 0.001,
      valueAreaPercent: 70,
    }),
    null
  );
});

test("extended lines end at the first later bar that crosses them", () => {
  const bars = [
    { timestamp: DAY1 + DAY_MS, high: 130, low: 125 },
    { timestamp: DAY1 + DAY_MS + HOUR_MS, high: 126, low: 109 },
    { timestamp: DAY1 + DAY_MS + 2 * HOUR_MS, high: 104, low: 101 },
  ];
  assert.equal(
    crossingTime(bars, DAY1 + DAY_MS, 110.5),
    DAY1 + DAY_MS + HOUR_MS
  );
  assert.equal(crossingTime(bars, DAY1 + DAY_MS, 99), null);
  const bars1 = withSpike(lowerBars(1), spike(DAY1 + 12 * HOUR_MS, 110.5, 50));
  const [profile] = sessionProfiles(
    HOURS.slice(0, 24),
    HOUR_MS,
    bars1,
    STYLE,
    null
  );
  const extensions = profileExtensions(
    profile ?? assert.fail("no profile"),
    bars,
    frame(),
    { poc: true, vah: true, val: false }
  );
  // POC 110.5 and VAH 119 are crossed by the second bar; VAL is not extended.
  assert.deepEqual(extensions, {
    poc: frame().timeToX(DAY1 + DAY_MS + HOUR_MS),
    vah: frame().timeToX(DAY1 + DAY_MS + HOUR_MS),
    val: null,
  });
});

function frame(): IntrabarFrame {
  return {
    bars: [],
    gapBar: 10,
    halfGapBar: 5,
    width: 1_000,
    height: 600,
    toY: (price) => (130 - price) * 20,
    timeToX: (time) => (time - DAY1) / 360_000,
    formatPrice: (price) => price.toFixed(2),
  };
}

function oneRowProfile(up: number, down: number): PriceProfile {
  return {
    start: DAY1,
    end: DAY1 + DAY_MS,
    rows: [{ low: 100, high: 101, up, down }],
    poc: 0,
    valueArea: { low: 0, high: 0 },
    developing: [],
  };
}

test("histogram rows grow from the placement edge by mode", () => {
  const up = paletteColor("#00ff00");
  const down = paletteColor("#ff0000");
  const style = {
    ...sessionHistogramStyle(STYLE),
    up,
    down,
    valueAreaUp: up,
    valueAreaDown: down,
    widthPercent: 50,
  };
  const rects = (shapes: ReturnType<typeof profileGeometry>) =>
    shapes.flatMap((shape) =>
      shape.kind === "rect"
        ? [
            [
              shape.x,
              shape.width,
              shape.fill?.kind === "palette" ? shape.fill.hex : "",
            ],
          ]
        : []
    );
  // Up/Down: the up part, then the down part, from the left edge; 50 % of 200 px.
  assert.deepEqual(
    rects(profileGeometry(oneRowProfile(30, 10), 0, 200, frame(), style, up)),
    [
      [0, 75, "#00ff00"],
      [75, 25, "#ff0000"],
    ]
  );
  // Delta from the right edge in the colour of its sign.
  assert.deepEqual(
    rects(
      profileGeometry(
        oneRowProfile(10, 30),
        0,
        200,
        frame(),
        { ...style, volume: "delta", placement: "right" },
        up
      )
    ),
    [[100, 100, "#ff0000"]]
  );
});

test("session profiles load the table timeframe over whole sessions, intraday and 1D only", () => {
  const bars = HOURS.map((timestamp) => ({
    timestamp,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
  const view = {
    timeframe: 3_600,
    bars,
    from: 30,
    to: 40,
    end: DAY1 + 2 * DAY_MS,
  };
  assert.deepEqual(sessionIntrabarRequest(view, []), {
    timeframes: [600],
    from: DAY1,
    to: DAY1 + 2 * DAY_MS,
  });
  assert.equal(
    sessionIntrabarRequest({ ...view, timeframe: 604_800 }, []),
    null
  );
});
