import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import { newDrawing, newDrawingBase } from "../serialize";
import type { BarsPatternBar } from "../types";
import {
  barDurationMs,
  barsPatternBars,
  barsPatternPrimitives,
  barsPatternSnapshot,
  barsPatternWithSnapshot,
  forecastStatus,
  forecastTargetRows,
  ghostFeedBars,
  ghostFeedPrimitives,
  sectorArc,
  sectorPrimitives,
  type ForecastBar,
} from "./forecasting";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);

function bar(
  minute: number,
  open: number,
  high: number,
  low: number,
  close: number
): ForecastBar {
  return { timestamp: T0 + minute * MINUTE, open, high, low, close };
}

test("one chart bar lasts the period, else the spacing of the last two bars", () => {
  assert.equal(barDurationMs({ type: "minute", span: 15 }, []), 15 * MINUTE);
  assert.equal(barDurationMs({ type: "second", span: 1 }, []), 1_000);
  const bars = [bar(0, 1, 1, 1, 1), bar(3, 1, 1, 1, 1)];
  assert.equal(barDurationMs({ type: "month", span: 1 }, bars), 3 * MINUTE);
  assert.equal(barDurationMs(null, []), null);
});

// ---------------------------------------------------------------------------------------------
// Position forecast
// ---------------------------------------------------------------------------------------------

const SOURCE = { timestamp: T0, value: 100 };
const TARGET = { timestamp: T0 + 5 * MINUTE, value: 110 };

test("a forecast whose target is reached before its time succeeds", () => {
  const bars = [
    bar(0, 100, 120, 99, 100),
    bar(1, 100, 105, 99, 104),
    bar(3, 104, 111, 103, 109),
  ];
  assert.equal(forecastStatus(SOURCE, TARGET, bars), "success");
});

test("a forecast whose time passed without the target fails; before that it is intermediate", () => {
  const early = [bar(0, 100, 101, 99, 100), bar(1, 100, 105, 99, 104)];
  assert.equal(forecastStatus(SOURCE, TARGET, early), "intermediate");
  const late = [
    ...early,
    bar(5, 104, 106, 103, 105),
    bar(6, 105, 120, 104, 119),
  ];
  assert.equal(forecastStatus(SOURCE, TARGET, late), "failure");
  // A falling target is reached by a low.
  const down = { timestamp: T0 + 5 * MINUTE, value: 95 };
  assert.equal(
    forecastStatus(SOURCE, down, [bar(2, 100, 101, 94, 96)]),
    "success"
  );
});

test("the target label shows the price, the change with its percent and the time span", () => {
  assert.deepEqual(
    forecastTargetRows(SOURCE, TARGET, (price) => price.toFixed(1)),
    ["110.0", "10.0 (10.00%)", "5m"]
  );
});

// ---------------------------------------------------------------------------------------------
// Bars pattern
// ---------------------------------------------------------------------------------------------

const SOURCE_BARS = [bar(0, 100, 104, 98, 102), bar(1, 102, 110, 101, 108)];

test("the snapshot keeps the source bars relative to the first open", () => {
  assert.deepEqual(barsPatternSnapshot(SOURCE_BARS, 60), {
    timeframe: 60,
    bars: [
      { open: 1, high: 1.04, low: 0.98, close: 1.02 },
      { open: 1.02, high: 1.1, low: 1.01, close: 1.08 },
    ],
  });
  assert.equal(barsPatternSnapshot([], 60), null);
});

const RELATIVE: BarsPatternBar[] = [
  { open: 1, high: 1.04, low: 0.98, close: 1.02 },
  { open: 1.02, high: 1.1, low: 1.01, close: 1.08 },
];

test("a mirrored pattern runs backwards in time with each bar's open and close swapped", () => {
  assert.deepEqual(barsPatternBars(RELATIVE, true, false), [
    { open: 1.08, high: 1.1, low: 1.01, close: 1.02 },
    { open: 1.02, high: 1.04, low: 0.98, close: 1 },
  ]);
});

test("a flipped pattern is inverted around the first open: highs become lows", () => {
  const flipped = barsPatternBars(RELATIVE, false, true);
  const [first, second] = flipped;
  assert.ok(first !== undefined && second !== undefined);
  assert.equal(first.open, 1);
  assert.ok(Math.abs(first.high - 1.02) < 1e-12);
  assert.ok(Math.abs(first.low - 0.96) < 1e-12);
  assert.ok(Math.abs(second.close - 0.92) < 1e-12);
});

test("the copied bars are spread evenly between the copy's points at the anchor's price", () => {
  const primitives = barsPatternPrimitives({
    mode: "hlBars",
    color: DRAWING_DEFAULTS.barsPattern().color,
    bars: RELATIVE,
    a: { x: 100, y: 0 },
    b: { x: 200, y: 0 },
    anchor: 50,
    toY: (price) => 1000 - price,
  });
  assert.equal(primitives.length, 2);
  const [first, second] = primitives;
  assert.ok(first?.kind === "segment" && second?.kind === "segment");
  assert.equal(first.from.x, 100);
  assert.equal(second.from.x, 200);
  assert.ok(Math.abs(first.from.y - (1000 - 52)) < 1e-9);
  assert.ok(Math.abs(first.to.y - (1000 - 49)) < 1e-9);
  const line = barsPatternPrimitives({
    mode: "lineClose",
    color: DRAWING_DEFAULTS.barsPattern().color,
    bars: RELATIVE,
    a: { x: 100, y: 0 },
    b: { x: 200, y: 0 },
    anchor: 50,
    toY: (price) => price,
  });
  assert.ok(line[0]?.kind === "polyline");
  assert.deepEqual(
    line[0].points.map(({ y }) => Math.round(y * 100) / 100),
    [51, 54]
  );
});

test("a new bars pattern takes its snapshot, and its copy starts on the source bars", () => {
  const created = newDrawing(
    newDrawingBase({ id: "pattern", zIndex: 0, updatedAt: 1 }),
    "barsPattern",
    [
      { timestamp: T0, value: 90 },
      { timestamp: T0 + MINUTE, value: 120 },
    ]
  );
  assert.ok(created);
  const filled = barsPatternWithSnapshot(created, SOURCE_BARS, 60);
  assert.ok(filled?.tool === "barsPattern");
  assert.equal(filled.properties.snapshot?.bars.length, 2);
  assert.deepEqual(filled.points, [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + MINUTE, value: 108 },
  ]);
  // A pattern that has its snapshot keeps it.
  assert.equal(barsPatternWithSnapshot(filled, SOURCE_BARS, 60), null);
});

// ---------------------------------------------------------------------------------------------
// Ghost feed
// ---------------------------------------------------------------------------------------------

const GHOST = {
  anchors: [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + 4 * MINUTE, value: 104 },
    { timestamp: T0 + 6 * MINUTE, value: 102 },
  ],
  barMs: MINUTE,
  averageHL: 20,
  variance: 50,
  seed: 7,
  priceUnit: 0.1,
};

test("the same seed gives the same ghost bars; another seed other ones", () => {
  assert.deepEqual(ghostFeedBars(GHOST), ghostFeedBars(GHOST));
  assert.notDeepEqual(
    ghostFeedBars(GHOST),
    ghostFeedBars({ ...GHOST, seed: 8 })
  );
});

test("a ghost bar per chart bar closes on the line, opens at the previous close and spans its range", () => {
  const bars = ghostFeedBars(GHOST);
  assert.deepEqual(
    bars.map(({ timestamp }) => (timestamp - T0) / MINUTE),
    [1, 2, 3, 4, 5, 6]
  );
  assert.deepEqual(
    bars.map(({ close }) => close),
    [101, 102, 103, 104, 103, 102]
  );
  bars.forEach((item, index) => {
    assert.equal(item.open, index === 0 ? 100 : bars[index - 1]?.close);
    assert.ok(item.high >= Math.max(item.open, item.close));
    assert.ok(item.low <= Math.min(item.open, item.close));
  });
  // Without variance every bar spans averageHL price units (or just its body when larger).
  const steady = ghostFeedBars({ ...GHOST, variance: 0, averageHL: 30 });
  steady.forEach((item) => {
    assert.ok(Math.abs(item.high - item.low - 3) < 1e-9);
  });
});

test("the ghost feed draws a body per bar and its wicks only with Wick on", () => {
  const properties = DRAWING_DEFAULTS.ghostFeed();
  const bars = ghostFeedBars(GHOST);
  const draw = (drawWick: boolean) =>
    ghostFeedPrimitives({
      properties: { ...properties, candle: { ...properties.candle, drawWick } },
      bars,
      toX: (timestamp) => (timestamp - T0) / 6_000,
      toY: (price) => 1000 - price,
      barSpace: 10,
      path: null,
    });
  const keys = draw(true).map(({ key }) => key);
  assert.equal(keys.filter((key) => key.startsWith("body:")).length, 6);
  assert.equal(keys.filter((key) => key.startsWith("wick:")).length, 6);
  assert.equal(
    draw(false).filter(({ key }) => key.startsWith("wick:")).length,
    0
  );
  const body = draw(true).find(({ key }) => key === "body:0");
  assert.ok(body?.kind === "polygon");
  assert.equal(body.fill?.color.opacity, properties.opacity);
});

// ---------------------------------------------------------------------------------------------
// Sector
// ---------------------------------------------------------------------------------------------

test("a sector's arc keeps the start radius and turns the shorter way to the end angle", () => {
  const arc = sectorArc({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: -50 });
  assert.ok(arc !== null);
  const last = arc[arc.length - 1];
  assert.ok(last !== undefined);
  assert.ok(Math.abs(last.x) < 1e-9 && Math.abs(last.y + 10) < 1e-9);
  arc.forEach(({ x, y }) => {
    assert.ok(Math.abs(Math.hypot(x, y) - 10) < 1e-9);
    assert.ok(y <= 1e-9);
  });
  assert.equal(sectorArc({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }), null);
});

test("a sector is its radius while the angle is placed, then a filled slice with its text", () => {
  const properties = DRAWING_DEFAULTS.sector();
  const placing = sectorPrimitives(
    properties,
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    null
  );
  assert.deepEqual(
    placing.map(({ key }) => key),
    ["radius"]
  );
  const done = sectorPrimitives(
    { ...properties, text: { ...properties.text, content: "zone" } },
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 0, y: 10 }
  );
  assert.deepEqual(
    done.map(({ key }) => key),
    ["sector", "text"]
  );
  const slice = done[0];
  assert.ok(slice?.kind === "polygon");
  assert.deepEqual(slice.points[0], { x: 0, y: 0 });
});
