import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { paletteColor } from "../../display/chartColor";
import {
  fibDefaults,
  legacyFibRetracementProperties,
} from "../drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import type { DrawingPrimitive } from "../figures";
import { newDrawing, newDrawingBase } from "../serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldValue,
  type DrawingFieldPath,
  type DrawingFieldTable,
} from "../settings/fieldTypes";
import { FIBONACCI_FIELD_TABLES } from "../settings/fibonacciFields";
import type { DrawingLevel, DrawingTool, FibProperties } from "../types";
import {
  extensionAnchors,
  FIB_TOOL_FEATURES,
  fibChannelStart,
  fibLabelText,
  fibLevelPrices,
  fibLogSpacing,
  fibonacciPrimitives,
  goldenSpiralPoints,
  retracementAnchors,
  timeLevelXs,
  type LevelToolFrame,
} from "./fibonacci";

const WIDTH = 1000;
const HEIGHT = 500;

/** A linear pane: price 0 at the bottom, one pixel per price unit. */
const linearY = (value: number) => HEIGHT - value;

function frame(
  points: readonly { x: number; value: number }[],
  overrides: Partial<LevelToolFrame> = {}
): LevelToolFrame {
  const valueToY = overrides.valueToY ?? linearY;
  return {
    coordinates: points.map(({ x, value }) => ({ x, y: valueToY(value) })),
    values: points.map(({ value }) => value),
    width: WIDTH,
    height: HEIGHT,
    valueToY,
    logScale: false,
    barSpace: null,
    formatPrice: (price) => price.toFixed(2),
    ...overrides,
  };
}

function close(
  actual: number | undefined,
  expected: number,
  epsilon = 1e-9
): void {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < epsilon,
    `${actual} is not ${expected}`
  );
}

type Segment = Extract<DrawingPrimitive, { kind: "segment" }>;
type Polyline = Extract<DrawingPrimitive, { kind: "polyline" }>;
type Polygon = Extract<DrawingPrimitive, { kind: "polygon" }>;
type Label = Extract<DrawingPrimitive, { kind: "text" }>;

/** The segments whose key starts with `prefix`. */
function segments(
  primitives: readonly DrawingPrimitive[],
  prefix: string
): Segment[] {
  return primitives.flatMap((primitive) =>
    primitive.kind === "segment" && primitive.key.startsWith(prefix)
      ? [primitive]
      : []
  );
}

/** The segment keyed `key`. */
function segmentAt(
  primitives: readonly DrawingPrimitive[],
  key: string
): Segment | undefined {
  return segments(primitives, key).find((segment) => segment.key === key);
}

function polylines(
  primitives: readonly DrawingPrimitive[],
  prefix: string
): Polyline[] {
  return primitives.flatMap((primitive) =>
    primitive.kind === "polyline" && primitive.key.startsWith(prefix)
      ? [primitive]
      : []
  );
}

function polygons(primitives: readonly DrawingPrimitive[]): Polygon[] {
  return primitives.flatMap((primitive) =>
    primitive.kind === "polygon" ? [primitive] : []
  );
}

function labels(primitives: readonly DrawingPrimitive[]): Label[] {
  return primitives.flatMap((primitive) =>
    primitive.kind === "text" ? [primitive] : []
  );
}

/** Slope of a segment (pixels). */
function slopeOf(segment: Segment | undefined): number {
  return segment === undefined
    ? Number.NaN
    : (segment.to.y - segment.from.y) / (segment.to.x - segment.from.x);
}

/** The place of the level with `coeff` in the stored list. */
function levelIndex(properties: FibProperties, coeff: number): number {
  return properties.levels.findIndex((level) => level.coeff === coeff);
}

/** The coefficient of the level a primitive key (`fib:<part>:<index>`) ends with. */
function keyCoeff(properties: FibProperties, key: string): number {
  const index = Number(key.split(":").pop());
  return properties.levels[index]?.coeff ?? Number.NaN;
}

function withProperties(
  base: FibProperties,
  patch: Partial<FibProperties>
): FibProperties {
  return { ...base, ...patch };
}

const RETRACEMENT = fibDefaults("fibRetracement");
const LEGACY = legacyFibRetracementProperties();
/** A retracement from price 100 at x 100 to price 200 at x 300. */
const UP = frame([
  { x: 100, value: 100 },
  { x: 300, value: 200 },
]);

// --- retracement levels (the cases of the former fibLevels test) ------------------------------

test("levels run from the second point (0) to the first point (1) in value space", () => {
  const levels = fibLevelPrices(
    retracementAnchors(100, 200, false),
    LEGACY.levels,
    false
  );

  assert.deepEqual(
    levels.map(({ level }) => level.coeff),
    [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
  );
  assert.equal(levels[0]?.price, 200);
  assert.equal(levels[levels.length - 1]?.price, 100);
  assert.equal(levels.find(({ level }) => level.coeff === 0.5)?.price, 150);
  close(levels.find(({ level }) => level.coeff === 0.618)?.price, 138.2);
});

test("reversed points mirror the levels", () => {
  const up = fibLevelPrices(
    retracementAnchors(100, 200, false),
    LEGACY.levels,
    false
  );
  const down = fibLevelPrices(
    retracementAnchors(200, 100, false),
    LEGACY.levels,
    false
  );

  down.forEach(({ level, price }, index) => {
    assert.equal(level.coeff, up[index]?.level.coeff);
    close(price, 300 - (up[index]?.price ?? 0));
  });
  assert.equal(down[0]?.price, 100);
  assert.equal(down[down.length - 1]?.price, 200);
});

test("Reverse puts coefficient 0 at the first point", () => {
  const plain = fibonacciPrimitives("fibRetracement", RETRACEMENT, UP);
  const reversed = fibonacciPrimitives(
    "fibRetracement",
    withProperties(RETRACEMENT, { reverse: true }),
    UP
  );
  const zero = `fib:level:${levelIndex(RETRACEMENT, 0)}`;
  const one = `fib:level:${levelIndex(RETRACEMENT, 1)}`;

  assert.equal(segmentAt(plain, zero)?.from.y, linearY(200));
  assert.equal(segmentAt(plain, one)?.from.y, linearY(100));
  assert.equal(segmentAt(reversed, zero)?.from.y, linearY(100));
  assert.equal(segmentAt(reversed, one)?.from.y, linearY(200));
});

test("log spacing applies on a log scale with the option on and positive prices only", () => {
  const on = { fibLevelsBasedOnLogScale: true };
  assert.equal(fibLogSpacing(on, true, [100, 400]), true);
  assert.equal(fibLogSpacing(on, false, [100, 400]), false);
  assert.equal(
    fibLogSpacing({ fibLevelsBasedOnLogScale: false }, true, [100, 400]),
    false
  );
  assert.equal(fibLogSpacing(on, true, [-5, 400]), false);

  const logY = (value: number) => HEIGHT - 100 * Math.log(value);
  const logPane = frame(
    [
      { x: 100, value: 400 },
      { x: 300, value: 100 },
    ],
    { valueToY: logY, logScale: true }
  );
  const half = `fib:level:${levelIndex(RETRACEMENT, 0.5)}`;
  const logLevels = fibonacciPrimitives(
    "fibRetracement",
    withProperties(RETRACEMENT, { fibLevelsBasedOnLogScale: true }),
    logPane
  );
  const valueLevels = fibonacciPrimitives(
    "fibRetracement",
    RETRACEMENT,
    logPane
  );

  // 0.5 is the geometric mean in log spacing, the arithmetic mean otherwise; both are placed
  // through the axis.
  close(segmentAt(logLevels, half)?.from.y, logY(200));
  close(segmentAt(valueLevels, half)?.from.y, logY(250));
});

// --- extension, channel -----------------------------------------------------------------------

test("a trend-based extension measures the move A to B from C", () => {
  const levels = fibLevelPrices(
    extensionAnchors(100, 200, 150, false, false),
    RETRACEMENT.levels,
    false
  );
  assert.equal(levels.find(({ level }) => level.coeff === 0)?.price, 150);
  assert.equal(levels.find(({ level }) => level.coeff === 1)?.price, 250);
  close(levels.find(({ level }) => level.coeff === 1.618)?.price, 311.8);
  close(
    fibLevelPrices(
      extensionAnchors(100, 200, 150, false, true),
      RETRACEMENT.levels,
      true
    ).find(({ level }) => level.coeff === 0.5)?.price,
    150 * Math.SQRT2
  );
  assert.deepEqual(extensionAnchors(100, 200, 150, true, false), {
    zero: 250,
    one: 150,
  });

  const properties = fibDefaults("trendBasedFibExtension");
  const primitives = fibonacciPrimitives(
    "trendBasedFibExtension",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 250, value: 200 },
      { x: 400, value: 150 },
    ])
  );
  const lines = segments(primitives, "fib:level:");
  assert.equal(lines.length, 11);
  lines.forEach(({ from, to }) => {
    assert.equal(from.x, 400);
    assert.equal(to.x, 550);
  });
  assert.equal(
    segmentAt(primitives, `fib:level:${levelIndex(properties, 0)}`)?.from.y,
    linearY(150)
  );
  assert.equal(
    segmentAt(primitives, `fib:level:${levelIndex(properties, 1)}`)?.from.y,
    linearY(250)
  );
  assert.equal(polylines(primitives, "fib:trend").length, 1);
});

test("a fib channel draws parallels of A-B at the levels of C's distance", () => {
  const properties = fibDefaults("fibChannel");
  const primitives = fibonacciPrimitives(
    "fibChannel",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 300, value: 200 },
      { x: 200, value: 250 },
    ])
  );
  // C is 100 above the base at its time: level 1 runs 100 above A and B.
  const one = segmentAt(primitives, `fib:level:${levelIndex(properties, 1)}`);
  const half = segmentAt(
    primitives,
    `fib:level:${levelIndex(properties, 0.5)}`
  );
  assert.deepEqual(one?.from, { x: 100, y: linearY(200) });
  assert.deepEqual(one?.to, { x: 300, y: linearY(300) });
  assert.deepEqual(half?.from, { x: 100, y: linearY(150) });
  assert.deepEqual(half?.to, { x: 300, y: linearY(250) });
});

test("a fib channel's third point is kept one width from A-B at A's x, and the levels stay the same", () => {
  const properties = fibDefaults("fibChannel");
  const a = { x: 100, value: 100 };
  const b = { x: 300, value: 200 };
  // C right of B: the base line is at 250 at x 400, so the width is 50.
  const c = { x: 400, value: 300 };
  const start = fibChannelStart(a, b, c);
  assert.deepEqual(start, { x: 100, value: 150 });
  // The width is measured in value space, so the levels stay on a log pane too.
  const logY = (value: number) => HEIGHT - 100 * Math.log10(value);
  assert.deepEqual(
    fibonacciPrimitives(
      "fibChannel",
      properties,
      frame([a, b, start], { valueToY: logY, logScale: true })
    ),
    fibonacciPrimitives(
      "fibChannel",
      properties,
      frame([a, b, c], { valueToY: logY, logScale: true })
    )
  );
  // A vertical base: the levels are vertical, the point keeps its x and takes A's value.
  assert.deepEqual(fibChannelStart(a, { x: 100, value: 200 }, c), {
    x: 400,
    value: 100,
  });
});

test("a three-point tool shows only its first leg until C is placed", () => {
  const partial = frame([
    { x: 100, value: 100 },
    { x: 200, value: 200 },
  ]);
  const tools = [
    "trendBasedFibExtension",
    "fibChannel",
    "trendBasedFibTime",
    "fibWedge",
    "pitchfan",
  ] as const;
  tools.forEach((tool) => {
    assert.deepEqual(
      fibonacciPrimitives(tool, fibDefaults(tool), partial).map(
        ({ key }) => key
      ),
      ["fib:trend"],
      tool
    );
  });
  assert.deepEqual(
    fibonacciPrimitives(
      "fibRetracement",
      RETRACEMENT,
      frame([{ x: 1, value: 1 }])
    ),
    []
  );
});

// --- lines, extend, fill, labels ----------------------------------------------------------------

test("a version 1 retracement draws its 7 levels, a new one the 11 shown of 24", () => {
  const v1 = fibonacciPrimitives("fibRetracement", LEGACY, UP);
  const current = fibonacciPrimitives("fibRetracement", RETRACEMENT, UP);

  assert.equal(segments(v1, "fib:level:").length, 7);
  assert.equal(polygons(v1).length, 0);
  assert.equal(segments(current, "fib:level:").length, 11);
  // A band between each pair of neighbouring shown levels.
  assert.equal(polygons(current).length, 10);
  segments(current, "fib:level:").forEach(({ from, to, events }) => {
    assert.equal(from.x, 100);
    assert.equal(to.x, 300);
    assert.equal(events, true);
  });
  assert.equal(segmentAt(current, "fib:trend")?.stroke.style, "dashed");
});

test("the level lines extend to the pane edges as the options say", () => {
  const both = fibonacciPrimitives(
    "fibRetracement",
    withProperties(RETRACEMENT, { extendLines: true, extendLinesLeft: true }),
    UP
  );
  const right = fibonacciPrimitives(
    "fibRetracement",
    withProperties(RETRACEMENT, { extendLines: true }),
    UP
  );

  segments(both, "fib:level:").forEach(({ from, to }) => {
    assert.equal(from.x, 0);
    assert.equal(to.x, WIDTH);
  });
  segments(right, "fib:level:").forEach(({ from, to }) => {
    assert.equal(from.x, 100);
    assert.equal(to.x, WIDTH);
  });
  // A left label stays inside the pane when the lines reach its left edge.
  labels(both).forEach(({ at, align }) => {
    assert.ok(at.x > 0);
    assert.equal(align, "left");
  });
});

test("a band takes the colour of its upper level at the background opacity", () => {
  const properties = withProperties(RETRACEMENT, {
    levels: RETRACEMENT.levels.map((level) => ({
      ...level,
      visible: level.coeff === 0.5 || level.coeff === 0.618,
    })),
    fill: { visible: true, opacity: 0.4 },
  });
  const [band, ...others] = polygons(
    fibonacciPrimitives("fibRetracement", properties, UP)
  );
  const upper = properties.levels.find(({ coeff }) => coeff === 0.618);
  assert.ok(band !== undefined && upper !== undefined);
  assert.equal(others.length, 0);
  assert.deepEqual(band.fill, {
    visible: true,
    color: { ...upper.color, opacity: 0.4 },
  });
  assert.equal(band.events, false);
  [150, 150, 138.2, 138.2].forEach((price, index) =>
    close(band.points[index]?.y, linearY(price), 1e-6)
  );

  const off = fibonacciPrimitives(
    "fibRetracement",
    withProperties(properties, { fill: { visible: false, opacity: 0.4 } }),
    UP
  );
  assert.equal(polygons(off).length, 0);
});

test("labels show the coefficient, the price and the level text as the options say", () => {
  const level: DrawingLevel = {
    coeff: 0.618,
    visible: true,
    color: paletteColor("#14b8a6"),
    text: null,
  };
  const format = (price: number) => price.toFixed(2);
  const label = (patch: Partial<FibProperties>, text: string | null = null) =>
    fibLabelText(
      { ...level, text },
      138.2,
      withProperties(RETRACEMENT, patch),
      FIB_TOOL_FEATURES.fibRetracement,
      format
    );

  assert.equal(label({}), "0.618 (138.20)");
  assert.equal(label({ coeffsAsPercents: true }), "61.8% (138.20)");
  assert.equal(label({ showPrices: false }), "0.618");
  assert.equal(label({ showCoeffs: false }), "138.20");
  assert.equal(label({ showCoeffs: false, showPrices: false }), "");
  assert.equal(label({}, "Golden"), "0.618 (138.20) Golden");
  assert.equal(label({ showText: false }, "Golden"), "0.618 (138.20)");
  // Time tools write coefficients only.
  assert.equal(
    fibLabelText(
      level,
      138.2,
      RETRACEMENT,
      FIB_TOOL_FEATURES.fibTimeZone,
      format
    ),
    "0.618"
  );
});

test("labels sit left of, centred on or right of the lines, above, on or below them", () => {
  const zero = (patch: Partial<FibProperties>) =>
    labels(
      fibonacciPrimitives(
        "fibRetracement",
        withProperties(RETRACEMENT, patch),
        UP
      )
    ).find(({ key }) => key === `fib:label:${levelIndex(RETRACEMENT, 0)}`);

  const leftTop = zero({ horzLabelsAlign: "left", vertLabelsAlign: "top" });
  assert.ok(leftTop !== undefined);
  assert.ok(leftTop.at.x < 100 && leftTop.at.y < linearY(200));
  assert.equal(leftTop.align, "right");
  assert.equal(leftTop.baseline, "bottom");
  assert.equal(leftTop.events, false);
  assert.equal(leftTop.text, "0 (200.00)");

  const center = zero({ horzLabelsAlign: "center", vertLabelsAlign: "middle" });
  assert.deepEqual(center?.at, { x: 200, y: linearY(200) });
  assert.equal(center?.baseline, "middle");

  const rightBottom = zero({
    horzLabelsAlign: "right",
    vertLabelsAlign: "bottom",
  });
  assert.ok(rightBottom !== undefined);
  assert.ok(rightBottom.at.x > 300 && rightBottom.at.y > linearY(200));
  assert.equal(rightBottom.align, "left");
  assert.equal(rightBottom.baseline, "top");
});

// --- time levels --------------------------------------------------------------------------------

test("time zone levels fall on whole bars counted from A to B", () => {
  const zone = fibDefaults("fibTimeZone");
  // B is 4.7 bars after A: the unit is 5 bars.
  assert.deepEqual(
    timeLevelXs(100, 47, zone, 10).map(({ x }) => x),
    [100, 150, 200, 250, 350, 500, 750, 1150, 1800, 2850, 4550]
  );
  // Without a bar width the unit is the pixel distance.
  assert.deepEqual(
    timeLevelXs(100, 47, zone, null)
      .slice(0, 3)
      .map(({ x }) => x),
    [100, 147, 194]
  );

  const primitives = fibonacciPrimitives(
    "fibTimeZone",
    zone,
    frame(
      [
        { x: 100, value: 100 },
        { x: 147, value: 120 },
      ],
      { barSpace: 10 }
    )
  );
  const verticals = segments(primitives, "fib:level:");
  assert.equal(verticals.length, 11);
  verticals.forEach(({ from, to }) => {
    assert.equal(from.x, to.x);
    assert.equal(from.y, 0);
    assert.equal(to.y, HEIGHT);
  });
  assert.ok(segmentAt(primitives, "fib:trend") !== undefined);
  assert.deepEqual(
    labels(primitives)
      .slice(0, 3)
      .map(({ text }) => text),
    ["0", "1", "2"]
  );
});

test("trend-based fib time counts the A to B bars from C", () => {
  const properties = fibDefaults("trendBasedFibTime");
  const primitives = fibonacciPrimitives(
    "trendBasedFibTime",
    properties,
    frame(
      [
        { x: 100, value: 100 },
        { x: 130, value: 150 },
        { x: 200, value: 120 },
      ],
      { barSpace: 10 }
    )
  );
  const xOf = (coeff: number) =>
    segmentAt(primitives, `fib:level:${levelIndex(properties, coeff)}`)?.from.x;
  // 3 bars: 0.382 is 1 bar after C, 1.618 is 5 bars after C.
  assert.equal(xOf(0), 200);
  assert.equal(xOf(0.382), 210);
  assert.equal(xOf(1), 230);
  assert.equal(xOf(1.618), 250);
});

// --- fan, circles, arcs, spiral, wedge, pitchfan ------------------------------------------------

test("the speed resistance fan's rays pass the price and time levels of box A-B", () => {
  const properties = fibDefaults("fibSpeedResistanceFan");
  const points = frame([
    { x: 100, value: 100 },
    { x: 300, value: 300 },
  ]);
  const primitives = fibonacciPrimitives(
    "fibSpeedResistanceFan",
    properties,
    points
  );
  const origin = { x: 100, y: linearY(100) };
  const quarter = levelIndex(properties, 0.25);

  // Price level 0.25 is at B's time, a quarter of the way from B's price to A's.
  const price = segmentAt(primitives, `fib:price:${quarter}`);
  assert.deepEqual(price?.from, origin);
  close(slopeOf(price), (linearY(250) - origin.y) / 200);
  // Time level 0.25 is at B's price, a quarter of the way from B's time to A's.
  close(
    slopeOf(segmentAt(primitives, `fib:time:${quarter}`)),
    (linearY(300) - origin.y) / 150
  );
  // Level 0 passes B.
  close(
    slopeOf(segmentAt(primitives, `fib:price:${levelIndex(properties, 0)}`)),
    -1
  );
  // The grid is on by default.
  assert.ok(segments(primitives, "fib:grid:").length > 0);

  const reversed = fibonacciPrimitives(
    "fibSpeedResistanceFan",
    withProperties(properties, { reverse: true, showGrid: false }),
    points
  );
  close(
    slopeOf(segmentAt(reversed, `fib:price:${levelIndex(properties, 1)}`)),
    -1
  );
  assert.equal(segments(reversed, "fib:grid:").length, 0);
});

test("fib circles are concentric around A at the levels of |AB|", () => {
  const properties = fibDefaults("fibCircles");
  const primitives = fibonacciPrimitives(
    "fibCircles",
    properties,
    frame([
      { x: 400, value: 250 },
      { x: 430, value: 290 },
    ])
  );
  const center: Coordinate = { x: 400, y: linearY(250) };
  const circles = polylines(primitives, "fib:level:");
  assert.equal(
    circles.length,
    properties.levels.filter(({ visible }) => visible).length
  );
  circles.forEach(({ key, points }) => {
    const radius = 50 * keyCoeff(properties, key);
    points.forEach(({ x, y }) =>
      close(Math.hypot(x - center.x, y - center.y), radius, 1e-6)
    );
    assert.equal(points[0]?.x, points[points.length - 1]?.x);
  });
  // Rings between neighbouring circles.
  assert.equal(polygons(primitives).length, circles.length - 1);
});

test("speed resistance arcs are half circles on B's side, or whole circles", () => {
  const properties = fibDefaults("fibSpeedResistanceArcs");
  const aboveA = frame([
    { x: 400, value: 100 },
    { x: 440, value: 130 },
  ]);
  const half = polylines(
    fibonacciPrimitives("fibSpeedResistanceArcs", properties, aboveA),
    "fib:level:"
  );
  assert.ok(half.length > 0);
  half.forEach(({ points }) =>
    points.forEach(({ y }) => assert.ok(y <= linearY(100) + 1e-9))
  );

  const full = polylines(
    fibonacciPrimitives(
      "fibSpeedResistanceArcs",
      withProperties(properties, { fullCircles: true }),
      aboveA
    ),
    "fib:level:"
  );
  assert.ok(
    full.every(({ points }) => points.some(({ y }) => y > linearY(100) + 1))
  );
});

test("the golden spiral passes B and grows by the golden ratio every quarter turn", () => {
  const center = { x: 500, y: 250 };
  const through = { x: 600, y: 250 };
  const pane = { width: WIDTH, height: HEIGHT };
  const radius = ({ x, y }: Coordinate) =>
    Math.hypot(x - center.x, y - center.y);
  const growth = (2 * Math.log((1 + Math.sqrt(5)) / 2)) / Math.PI;

  [false, true].forEach((counterClockwise) => {
    const points = goldenSpiralPoints(center, through, counterClockwise, pane);
    assert.ok(points.length > 100);
    assert.ok(
      Math.min(
        ...points.map(({ x, y }) => Math.hypot(x - through.x, y - through.y))
      ) < 4
    );
    points.slice(1).forEach((point, index) => {
      const previous = points[index];
      assert.ok(previous !== undefined);
      const turn =
        Math.atan2(point.y - center.y, point.x - center.x) -
        Math.atan2(previous.y - center.y, previous.x - center.x);
      const step = Math.atan2(Math.sin(turn), Math.cos(turn));
      // Clockwise on the screen is a growing canvas angle.
      assert.equal(step > 0, !counterClockwise);
      close(
        Math.log(radius(point) / radius(previous)),
        growth * Math.abs(step),
        1e-9
      );
    });
    // It reaches beyond the pane's farthest corner.
    assert.ok(
      radius(points[points.length - 1] ?? center) > Math.hypot(500, 250)
    );
  });

  assert.deepEqual(
    fibonacciPrimitives(
      "fibSpiral",
      fibDefaults("fibSpiral"),
      frame([
        { x: 500, value: 250 },
        { x: 600, value: 250 },
      ])
    ).map(({ key }) => key),
    ["fib:spiral", "fib:trend"]
  );
});

test("the fib wedge draws arcs at the levels of |AB| between rays A-B and A-C", () => {
  const properties = fibDefaults("fibWedge");
  const primitives = fibonacciPrimitives(
    "fibWedge",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 200, value: 100 },
      { x: 100, value: 200 },
    ])
  );
  const arcs = polylines(primitives, "fib:level:");
  assert.equal(arcs.length, properties.levels.length);
  arcs.forEach(({ key, points }) => {
    const coeff = keyCoeff(properties, key);
    // From A-B (to the right) to A-C (up): a quarter arc.
    close(points[0]?.x, 100 + 100 * coeff, 1e-6);
    close(points[points.length - 1]?.y, linearY(100) - 100 * coeff, 1e-6);
  });
  assert.equal(segments(primitives, "fib:edge:").length, 2);
});

test("the pitchfan's rays from P1 pass the points dividing P2-P3 at the levels", () => {
  const properties = fibDefaults("pitchfan");
  const primitives = fibonacciPrimitives(
    "pitchfan",
    properties,
    frame([
      { x: 100, value: 250 },
      { x: 300, value: 350 },
      { x: 300, value: 150 },
    ])
  );
  const p1 = { x: 100, y: linearY(250) };
  const one = levelIndex(properties, 1);
  const half = levelIndex(properties, 0.5);

  // Level 1 passes P2 and P3; 0.5 halfway from the middle to each.
  close(
    slopeOf(segmentAt(primitives, `fib:level:up:${one}`)),
    (linearY(350) - p1.y) / 200
  );
  close(
    slopeOf(segmentAt(primitives, `fib:level:down:${one}`)),
    (linearY(150) - p1.y) / 200
  );
  close(
    slopeOf(segmentAt(primitives, `fib:level:up:${half}`)),
    (linearY(300) - p1.y) / 200
  );
  close(slopeOf(segmentAt(primitives, "fib:median")), 0);
  // Two shown levels a side, filled out from the median.
  assert.equal(segments(primitives, "fib:level:").length, 4);
  assert.equal(polygons(primitives).length, 4);
});

// --- Settings fields ----------------------------------------------------------------------------

function tablePaths(table: DrawingFieldTable): DrawingFieldPath[] {
  return [
    ...table.style.map(({ path }) => path),
    ...table.toolbar.flatMap((item) => {
      switch (item.kind) {
        case "template":
        case "field":
          return [];
        default:
          return [item.path];
      }
    }),
  ];
}

function drawingOf(tool: DrawingTool) {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  return newDrawing(
    newDrawingBase({ id: tool, zIndex: 0, updatedAt: 0 }),
    tool,
    Array.from({ length: count }, (_, index) => ({
      timestamp: index,
      value: 100 + 100 * index,
    }))
  );
}

test("every Settings field and toolbar control of a Fibonacci tool edits its properties", () => {
  Object.values(FIB_TOOL_FEATURES).forEach(({ tool }) => {
    const drawing = drawingOf(tool);
    assert.ok(drawing !== null, tool);
    const values = drawingFieldValues(drawing);
    tablePaths(FIBONACCI_FIELD_TABLES[tool]).forEach((path) =>
      assert.notEqual(
        fieldValue(values, path),
        undefined,
        `${tool} ${path.join(".")}`
      )
    );
  });
});

test("Reverse set in the Settings dialog flips the drawn retracement", () => {
  const drawing = drawingOf("fibRetracement");
  assert.ok(drawing?.tool === "fibRetracement");
  const reverse = FIBONACCI_FIELD_TABLES.fibRetracement.style.find(
    ({ label }) => label === "Reverse"
  );
  assert.ok(reverse !== undefined);
  const reversed = drawingWithValue(drawing, reverse.path, true);
  assert.ok(reversed?.tool === "fibRetracement");

  const zero = `fib:level:${levelIndex(drawing.properties, 0)}`;
  assert.equal(
    segmentAt(
      fibonacciPrimitives("fibRetracement", drawing.properties, UP),
      zero
    )?.from.y,
    linearY(200)
  );
  assert.equal(
    segmentAt(
      fibonacciPrimitives("fibRetracement", reversed.properties, UP),
      zero
    )?.from.y,
    linearY(100)
  );
});
