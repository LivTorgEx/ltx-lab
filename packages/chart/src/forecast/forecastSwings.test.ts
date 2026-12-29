import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { generateForecast, type ForecastInput } from "@ltx-lab/backtest";
import { forecastAnchorDisplayPoints } from "./forecastDisplayBars";
import {
  FORECAST_LINE_KEY,
  FORECAST_SWINGS_KEY,
  forecastPathFigures,
} from "./forecastPathOverlay";
import {
  forecastSwingLines,
  forecastSwingSegments,
  type ForecastSwingSegment,
} from "./forecastSwings";
import type { ForecastAnchor, ForecastOrigin } from "./types";

const MINUTE = 60_000;
/** T0: the open of the newest closed 1m bar, 2026-12-26 10:00 UTC. */
const T0 = Date.UTC(2026, 11, 26, 10, 0);
const ORIGIN: ForecastOrigin = { time: T0, price: 100 };

function minutesAfterT0(minutes: number): number {
  return T0 + minutes * MINUTE;
}

/** A point 8 minutes after T0 at 108. */
const POINT: ForecastAnchor = { time: minutesAfterT0(8), price: 108 };

test("Swings 0, no points or a segment without room for a wave end give no swing line", () => {
  assert.deepEqual(forecastSwingSegments(ORIGIN, [POINT], 0, 25), []);
  assert.deepEqual(forecastSwingSegments(ORIGIN, [], 2, 25), []);
  assert.deepEqual(
    forecastSwingSegments(
      ORIGIN,
      [{ time: minutesAfterT0(1), price: 101 }],
      3,
      25
    ),
    []
  );
});

test("each segment's line runs through its 5-wave groups: with the line on waves 1, 3, 5, back on 2 and 4, up or down", () => {
  const top: ForecastAnchor = { time: minutesAfterT0(10), price: 110 };
  const back: ForecastAnchor = { time: minutesAfterT0(20), price: 100 };
  // One group of 10 over 10 bars, 25 %: waves 1, 3, 5 go 10 / (3 − 2 · 0.25) = 4 with the
  // line, 2 and 4 go 25 % of that (1) back; on the way down the same staircase goes down.
  assert.deepEqual(forecastSwingSegments(ORIGIN, [top, back], 1, 25), [
    {
      from: { time: T0, price: 100 },
      to: top,
      pivots: [
        { time: minutesAfterT0(2), price: 104 },
        { time: minutesAfterT0(4), price: 103 },
        { time: minutesAfterT0(6), price: 107 },
        { time: minutesAfterT0(8), price: 106 },
      ],
    },
    {
      from: top,
      to: back,
      pivots: [
        { time: minutesAfterT0(12), price: 106 },
        { time: minutesAfterT0(14), price: 107 },
        { time: minutesAfterT0(16), price: 103 },
        { time: minutesAfterT0(18), price: 104 },
      ],
    },
  ]);
  // Two groups: 9 wave ends between the points, the fifth on the line halfway.
  const [twice] = forecastSwingSegments(ORIGIN, [top], 2, 25);
  assert.equal(twice?.pivots.length, 9);
  assert.deepEqual(twice?.pivots[4], { time: minutesAfterT0(5), price: 105 });
});

/** `count` closed 1m bars up to T0, flat at P0 with a range of 1 (ATR 1). */
function flatHistory(count: number): ForecastInput["history"] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 - (count - 1 - index) * MINUTE,
    open: ORIGIN.price,
    high: ORIGIN.price + 0.5,
    low: ORIGIN.price - 0.5,
    close: ORIGIN.price,
    volume: 1,
  }));
}

test("the swing line is the waves of the generated bars: without noise each wave end is a bar's close", () => {
  const anchors: ForecastAnchor[] = [
    { time: minutesAfterT0(40), price: 110 },
    { time: minutesAfterT0(87), price: 96 },
  ];
  for (const swingSize of [5, 75] as const) {
    const outcome = generateForecast({
      origin: ORIGIN,
      anchors,
      volatilityScale: 0,
      swings: 4,
      swingSize,
      history: flatHistory(120),
    });
    assert.ok(outcome.ok);
    const closes = new Map(
      outcome.candles.map((candle) => [candle.timestamp, candle.close])
    );
    const segments = forecastSwingSegments(ORIGIN, anchors, 4, swingSize);
    assert.equal(segments.length, 2);
    for (const segment of segments) {
      // 4 groups of 5 waves: 19 wave ends between the points.
      assert.equal(segment.pivots.length, 19);
      for (const pivot of segment.pivots) {
        assert.equal(closes.get(pivot.time), pivot.price);
      }
    }
  }
});

test("a swing line is drawn only between two knots that are its ends: a dragged point leaves its segments straight", () => {
  const next: ForecastAnchor = { time: minutesAfterT0(10), price: 104 };
  const segments: ForecastSwingSegment[] = [
    {
      from: ORIGIN,
      to: POINT,
      pivots: [{ time: minutesAfterT0(2), price: 106 }],
    },
    {
      from: POINT,
      to: next,
      pivots: [{ time: minutesAfterT0(9), price: 107.5 }],
    },
  ];
  const dataList = [{ timestamp: T0 - MINUTE }, { timestamp: T0 }];
  const start = { timestamp: T0, value: ORIGIN.price };
  const points = forecastAnchorDisplayPoints([POINT, next], dataList);
  assert.deepEqual(forecastSwingLines(segments, start, points, dataList), [
    [ORIGIN, { time: minutesAfterT0(2), price: 106 }, POINT],
    [POINT, { time: minutesAfterT0(9), price: 107.5 }, next],
  ]);

  const dragged = [
    { timestamp: minutesAfterT0(8), value: 109 },
    points[1] ?? {},
  ];
  assert.deepEqual(forecastSwingLines(segments, start, dragged, dataList), []);

  const draggedOut = [
    points[0] ?? {},
    { timestamp: minutesAfterT0(9), value: 105 },
    points[1] ?? {},
  ];
  assert.deepEqual(forecastSwingLines(segments, start, draggedOut, dataList), [
    [ORIGIN, { time: minutesAfterT0(2), price: 106 }, POINT],
  ]);
});

test("a path of thousands of points draws every swing line; a dragged point leaves only its two segments straight", () => {
  const anchors = Array.from({ length: 3000 }, (_, index) => ({
    time: minutesAfterT0(10 * (index + 1)),
    price: index % 2 === 0 ? 110 : 90,
  }));
  const segments = forecastSwingSegments(ORIGIN, anchors, 2, 25);
  assert.equal(segments.length, 3000);
  const dataList = [{ timestamp: T0 - MINUTE }, { timestamp: T0 }];
  const start = { timestamp: T0, value: ORIGIN.price };
  const points = forecastAnchorDisplayPoints(anchors, dataList);
  assert.equal(
    forecastSwingLines(segments, start, points, dataList).length,
    3000
  );
  const dragged = points.map((point, index) =>
    index === 1500 ? { ...point, value: 95 } : point
  );
  const lines = forecastSwingLines(segments, start, dragged, dataList);
  assert.equal(lines.length, 2998);
  assert.ok(
    lines.every(
      (line) =>
        line[0] !== anchors[1500] && line[line.length - 1] !== anchors[1500]
    )
  );
});

test("with swing lines the path's line is a dashed guide that still takes presses; the swing lines take no event", () => {
  const coordinates: Coordinate[] = [
    { x: 10, y: 10 },
    { x: 20, y: 0 },
  ];
  const [plain, ...noSwings] = forecastPathFigures(
    { x: 0, y: 20 },
    coordinates,
    "#000000"
  );
  assert.deepEqual(noSwings, []);
  assert.deepEqual(plain?.styles, {
    style: "solid",
    size: 2,
    color: "#000000",
  });

  const swing = [
    { x: 0, y: 20 },
    { x: 5, y: 5 },
    { x: 10, y: 10 },
  ];
  const [guide, swings, ...rest] = forecastPathFigures(
    { x: 0, y: 20 },
    coordinates,
    "#000000",
    [swing, [{ x: 10, y: 10 }]]
  );
  assert.deepEqual(rest, []);
  assert.equal(guide?.key, FORECAST_LINE_KEY);
  assert.equal(guide?.ignoreEvent, undefined);
  assert.deepEqual(guide?.styles, {
    style: "dashed",
    size: 1,
    color: "#000000",
    dashedValue: [4, 4],
  });
  assert.equal(swings?.key, FORECAST_SWINGS_KEY);
  assert.equal(swings?.ignoreEvent, true);
  assert.deepEqual(swings?.attrs, [{ coordinates: swing }]);
  assert.deepEqual(swings?.styles, {
    style: "solid",
    size: 2,
    color: "#000000",
  });
});
