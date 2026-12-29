import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import {
  decodeDrawingsDocument,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../serialize";
import type { Drawing } from "../types";
import {
  channelPrimitives,
  formatPearsonsR,
  parallelChannelHandles,
  parallelChannelLines,
  parallelChannelPrimitives,
  parallelChannelStart,
  regressionChannel,
  regressionTrendPrimitives,
  type RegressionBar,
} from "./channels";
import type { TrendPrimitive } from "./lines";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };

function near(actual: number, expected: number, message?: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${message ?? "value"}: ${actual} is not ${expected}`
  );
}

function nearPoint(actual: Coordinate | undefined, expected: Coordinate): void {
  assert.ok(actual, "a point");
  near(actual.x, expected.x, "x");
  near(actual.y, expected.y, "y");
}

function keys(primitives: readonly TrendPrimitive[]): string[] {
  return primitives.map(({ key }) => key);
}

function lineOf(
  primitives: readonly TrendPrimitive[],
  key: string
): [Coordinate, Coordinate] {
  const found = primitives.find((item) => item.key === key);
  if (found?.kind !== "segment") {
    assert.fail(`a line "${key}"`);
  }
  return [found.from, found.to];
}

function insideBox(point: Coordinate): boolean {
  const epsilon = 1e-9;
  return (
    point.x >= -epsilon &&
    point.x <= BOX.width + epsilon &&
    point.y >= -epsilon &&
    point.y <= BOX.height + epsilon
  );
}

// ---------------------------------------------------------------------------------------------
// Parallel channel
// ---------------------------------------------------------------------------------------------

const A = { x: 100, y: 200 };
const B = { x: 300, y: 100 };
const C = { x: 200, y: 250 };

test("the parallel line passes the third point; the middle line is half way", () => {
  const { base, parallel, middle } = parallelChannelLines(A, B, C);
  assert.deepEqual(base, [A, B]);
  assert.deepEqual(parallel, [
    { x: 100, y: 300 },
    { x: 300, y: 200 },
  ]);
  assert.deepEqual(middle, [
    { x: 100, y: 250 },
    { x: 300, y: 150 },
  ]);
  // A vertical base line: the parallel line is offset sideways.
  const vertical = parallelChannelLines(
    { x: 100, y: 100 },
    { x: 100, y: 200 },
    { x: 150, y: 120 }
  );
  assert.deepEqual(vertical.parallel, [
    { x: 150, y: 100 },
    { x: 150, y: 200 },
  ]);
});

test("the third point is kept at the start of the parallel line, which stays where it was", () => {
  // Right of the base line, inside its span and at its start: the same line's start.
  for (const through of [{ x: 500, y: 100 }, C, { x: 100, y: 300 }]) {
    const start = parallelChannelStart(A, B, through);
    assert.deepEqual(start, { x: 100, y: 300 });
    assert.deepEqual(
      parallelChannelLines(A, B, start).parallel,
      parallelChannelLines(A, B, through).parallel
    );
  }
  // A vertical base line: the parallel line's end beside the first point, at the third's x.
  assert.deepEqual(
    parallelChannelStart(
      { x: 100, y: 100 },
      { x: 100, y: 200 },
      { x: 150, y: 120 }
    ),
    { x: 150, y: 100 }
  );
});

test("a default parallel channel: fill, base, parallel and dashed middle line, no label", () => {
  const properties = DRAWING_DEFAULTS.parallelChannel();
  const primitives = parallelChannelPrimitives(properties, [A, B, C], BOX);
  assert.deepEqual(keys(primitives), [
    "fill",
    "line:base",
    "line:parallel",
    "line:middle",
  ]);
  const fill = primitives[0];
  if (fill?.kind !== "polygon") {
    assert.fail("the fill is a polygon");
  }
  assert.deepEqual(fill.points, [A, B, { x: 300, y: 200 }, { x: 100, y: 300 }]);
  assert.deepEqual(fill.fill, properties.fill);
  assert.equal(fill.events, false);
  const middle = primitives.find((item) => item.key === "line:middle");
  assert.equal(
    middle?.kind === "segment" ? middle.stroke.style : null,
    "dashed"
  );
  // Before the third point only the base line is drawn.
  assert.deepEqual(keys(parallelChannelPrimitives(properties, [A, B], BOX)), [
    "line:base",
  ]);
});

test("an extended parallel channel reaches the pane edges, its fill cut to the pane", () => {
  const properties = {
    ...DRAWING_DEFAULTS.parallelChannel(),
    extendLeft: true,
    extendRight: true,
  };
  const primitives = parallelChannelPrimitives(properties, [A, B, C], BOX);
  const base = lineOf(primitives, "line:base");
  nearPoint(base[0], { x: 0, y: 250 });
  nearPoint(base[1], { x: 400, y: 50 });
  const parallel = lineOf(primitives, "line:parallel");
  nearPoint(parallel[0], { x: 100, y: 300 });
  nearPoint(parallel[1], { x: 400, y: 150 });
  const fill = primitives.find((item) => item.key === "fill");
  if (fill?.kind !== "polygon") {
    assert.fail("a fill");
  }
  assert.ok(fill.points.length >= 3);
  assert.ok(fill.points.every(insideBox));
});

test("the hidden middle line and the label along the base line", () => {
  const defaults = DRAWING_DEFAULTS.parallelChannel();
  const primitives = parallelChannelPrimitives(
    {
      ...defaults,
      midline: { ...defaults.midline, visible: false },
      label: { ...defaults.label, visible: true, content: "Channel" },
    },
    [A, B, C],
    BOX
  );
  assert.deepEqual(keys(primitives), [
    "fill",
    "line:base",
    "line:parallel",
    "label",
  ]);
  const label = primitives[3];
  if (label?.kind !== "rotated_text") {
    assert.fail("a label along the line");
  }
  assert.equal(label.text, "Channel");
  near(label.angle, Math.atan2(-100, 200));
  assert.equal(label.align, "left");
});

test("the width handle sits at the middle of the parallel line", () => {
  assert.deepEqual(parallelChannelHandles([A, B, C]), [
    { name: "width", at: { x: 200, y: 250 } },
  ]);
  assert.deepEqual(parallelChannelHandles([A, B]), []);
});

// ---------------------------------------------------------------------------------------------
// Flat top/bottom and disjoint channel
// ---------------------------------------------------------------------------------------------

test("flat top/bottom: the flat line at the third point's price spans the trend line's times", () => {
  const primitives = channelPrimitives(
    "flatTopBottom",
    DRAWING_DEFAULTS.channel("flatTopBottom"),
    [A, B, { x: 300, y: 50 }],
    BOX
  );
  assert.deepEqual(keys(primitives), ["fill", "line:first", "line:second"]);
  assert.deepEqual(lineOf(primitives, "line:first"), [A, B]);
  assert.deepEqual(lineOf(primitives, "line:second"), [
    { x: 100, y: 50 },
    { x: 300, y: 50 },
  ]);
  const fill = primitives[0];
  assert.deepEqual(fill?.kind === "polygon" ? fill.points : null, [
    A,
    B,
    { x: 300, y: 50 },
    { x: 100, y: 50 },
  ]);
});

test("disjoint channel: the second line starts at the third point with the mirrored slope", () => {
  const primitives = channelPrimitives(
    "disjointChannel",
    DRAWING_DEFAULTS.channel("disjointChannel"),
    [A, B, { x: 100, y: 160 }],
    BOX
  );
  assert.deepEqual(lineOf(primitives, "line:second"), [
    { x: 100, y: 160 },
    { x: 300, y: 260 },
  ]);
  const fill = primitives[0];
  assert.deepEqual(fill?.kind === "polygon" ? fill.points : null, [
    A,
    B,
    { x: 300, y: 260 },
    { x: 100, y: 160 },
  ]);
  // Fill off: the lines only.
  const unfilled = channelPrimitives(
    "disjointChannel",
    {
      ...DRAWING_DEFAULTS.channel("disjointChannel"),
      fill: {
        ...DRAWING_DEFAULTS.channel("disjointChannel").fill,
        visible: false,
      },
    },
    [A, B, { x: 100, y: 160 }],
    BOX
  );
  assert.deepEqual(keys(unfilled), ["line:first", "line:second"]);
});

// ---------------------------------------------------------------------------------------------
// Regression trend
// ---------------------------------------------------------------------------------------------

function bar(index: number, close: number, open: number): RegressionBar {
  return {
    timestamp: T0 + index * MINUTE,
    open,
    high: close + 1,
    low: close - 1,
    close,
  };
}

/** Closes 1, 2, 4, 5 between two bars far off the line that lie outside the points' times. */
const BARS: readonly RegressionBar[] = [
  bar(0, 50, 50),
  bar(1, 1, 5),
  bar(2, 2, 4),
  bar(3, 4, 2),
  bar(4, 5, 1),
  bar(5, -30, -30),
];

/**
 * By hand, over x = 0..3 and y = 1, 2, 4, 5: x̄ 1.5, ȳ 3, Sxx 5, Sxy 7, Syy 10; slope 1.4,
 * line 0.9 → 5.1; residuals 0.1, −0.3, 0.3, −0.1, so σ = √(0.2 / 3); R = 7 / √50.
 */
const SIGMA = Math.sqrt(0.2 / 3);
const PEARSON_R = 7 / Math.sqrt(50);

test("the regression of the closes between the points, against a hand-computed fixture", () => {
  const inputs = DRAWING_DEFAULTS.regressionTrend().inputs;
  // The points in either order; the bars outside their times are left out.
  const channel = regressionChannel(BARS, T0 + 4 * MINUTE, T0 + MINUTE, inputs);
  assert.ok(channel);
  assert.equal(channel.from, T0 + MINUTE);
  assert.equal(channel.to, T0 + 4 * MINUTE);
  near(channel.base.start, 0.9, "base start");
  near(channel.base.end, 5.1, "base end");
  assert.ok(channel.upper && channel.lower);
  near(channel.upper.start, 0.9 + 2 * SIGMA, "upper start");
  near(channel.upper.end, 5.1 + 2 * SIGMA, "upper end");
  near(channel.lower.start, 0.9 - 2 * SIGMA, "lower start");
  near(channel.lower.end, 5.1 - 2 * SIGMA, "lower end");
  near(channel.pearsonR, PEARSON_R, "Pearson's R");
  assert.equal(formatPearsonsR(channel.pearsonR), "0.9899");
});

test("the regression follows its source, deviations and use toggles", () => {
  const inputs = DRAWING_DEFAULTS.regressionTrend().inputs;
  const opens = regressionChannel(BARS, T0 + MINUTE, T0 + 4 * MINUTE, {
    ...inputs,
    source: "open",
    upperDeviation: 1,
    lowerDeviation: -3,
    useUpper: false,
  });
  assert.ok(opens);
  near(opens.base.start, 5.1);
  near(opens.base.end, 0.9);
  assert.equal(opens.upper, null);
  assert.ok(opens.lower);
  near(opens.lower.start, 5.1 - 3 * SIGMA);
  near(opens.pearsonR, PEARSON_R);
  // Under two bars there is no regression.
  assert.equal(regressionChannel(BARS, T0 + MINUTE, T0 + MINUTE, inputs), null);
  assert.equal(regressionChannel([], T0, T0 + 4 * MINUTE, inputs), null);
});

test("the regression trend's lines, fill and Pearson's R on the pane", () => {
  const properties = DRAWING_DEFAULTS.regressionTrend();
  const channel = regressionChannel(
    BARS,
    T0 + MINUTE,
    T0 + 4 * MINUTE,
    properties.inputs
  );
  assert.ok(channel && channel.upper && channel.lower);
  const xOf = (timestamp: number) => 50 + ((timestamp - T0) / MINUTE) * 10;
  const yOf = (value: number) => 250 - value;
  const primitives = regressionTrendPrimitives(
    channel,
    properties,
    xOf,
    yOf,
    BOX
  );
  assert.deepEqual(keys(primitives), [
    "fill",
    "line:base",
    "line:upper",
    "line:lower",
    "pearsons_r",
  ]);
  assert.deepEqual(lineOf(primitives, "line:base"), [
    { x: 60, y: yOf(0.9) },
    { x: 90, y: yOf(5.1) },
  ]);
  const upper = lineOf(primitives, "line:upper");
  nearPoint(upper[0], { x: 60, y: yOf(0.9 + 2 * SIGMA) });
  const lower = lineOf(primitives, "line:lower");
  nearPoint(lower[1], { x: 90, y: yOf(5.1 - 2 * SIGMA) });
  const fill = primitives[0];
  if (fill?.kind !== "polygon") {
    assert.fail("a fill");
  }
  assert.deepEqual(fill.points, [upper[0], upper[1], lower[1], lower[0]]);
  const label = primitives[4];
  if (label?.kind !== "text") {
    assert.fail("Pearson's R");
  }
  assert.equal(label.text, "0.9899");
  nearPoint(label.at, { x: 60, y: lower[0].y + 4 });

  // Extend lines: the lines run on to the pane's right edge.
  const extended = regressionTrendPrimitives(
    channel,
    { ...properties, extendLines: true, showPearsonsR: false },
    xOf,
    yOf,
    BOX
  );
  const base = lineOf(extended, "line:base");
  nearPoint(base[0], { x: 60, y: yOf(0.9) });
  nearPoint(base[1], { x: 400, y: yOf(0.9 + 1.4 * 34) });
  assert.equal(
    extended.some((item) => item.key === "pearsons_r"),
    false
  );
});

test("without deviations the regression trend draws its base line only", () => {
  const properties = DRAWING_DEFAULTS.regressionTrend();
  const channel = regressionChannel(BARS, T0 + MINUTE, T0 + 4 * MINUTE, {
    ...properties.inputs,
    useUpper: false,
    useLower: false,
  });
  assert.ok(channel);
  const primitives = regressionTrendPrimitives(
    channel,
    { ...properties, showPearsonsR: false },
    (timestamp) => (timestamp - T0) / 1000,
    (value) => 250 - value,
    BOX
  );
  assert.deepEqual(keys(primitives), ["line:base"]);
});

// ---------------------------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------------------------

test("every CHANNELS drawing survives the stored document with its own properties", () => {
  const tools = [
    "parallelChannel",
    "regressionTrend",
    "flatTopBottom",
    "disjointChannel",
  ] as const;
  const points = [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + 10 * MINUTE, value: 110 },
    { timestamp: T0 + 5 * MINUTE, value: 90 },
  ];
  const drawings = tools.map((tool, index): Drawing => {
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    const count = rule.kind === "fixed" ? rule.count : rule.min;
    const created = newDrawing(
      newDrawingBase({ id: `channel_${index}`, zIndex: index, updatedAt: 1 }),
      tool,
      points.slice(0, count)
    );
    assert.ok(created, `a ${tool} is created`);
    if (created.tool !== "regressionTrend") {
      return created;
    }
    const defaults = DRAWING_DEFAULTS.regressionTrend();
    const edited = drawingWithProperties(created, {
      ...defaults,
      inputs: {
        ...defaults.inputs,
        source: "hlc3",
        upperDeviation: 1.5,
        lowerDeviation: -2.5,
        useLower: false,
      },
      extendLines: true,
    });
    assert.ok(edited);
    return edited;
  });
  const decoded = decodeDrawingsDocument(encodeDrawingsDocument(drawings));
  assert.deepEqual(decoded, drawings);
  const regression = decoded[1];
  assert.ok(regression?.tool === "regressionTrend");
  assert.deepEqual(regression.properties.inputs, {
    source: "hlc3",
    upperDeviation: 1.5,
    lowerDeviation: -2.5,
    useUpper: true,
    useLower: false,
  });
});
