import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import {
  decodeDrawingsDocument,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../serialize";
import type { Drawing, PitchforkTool } from "../types";
import type { TrendPrimitive } from "./lines";
import {
  pitchforkLines,
  pitchforkOrigin,
  pitchforkPrimitives,
} from "./pitchforks";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 1000, height: 600 };
const P1 = { x: 100, y: 300 };
const P2 = { x: 200, y: 100 };
const P3 = { x: 300, y: 200 };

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

function keys(primitives: readonly TrendPrimitive[]): string[] {
  return primitives.map(({ key }) => key);
}

test("the origins of the pitchfork variants", () => {
  assert.deepEqual(pitchforkOrigin("pitchfork", P1, P2), { x: 100, y: 300 });
  // Schiff: the first point's time, half way to the second point's price.
  assert.deepEqual(pitchforkOrigin("schiffPitchfork", P1, P2), {
    x: 100,
    y: 200,
  });
  // Modified Schiff: half way between the first two points in time and price.
  assert.deepEqual(pitchforkOrigin("modifiedSchiffPitchfork", P1, P2), {
    x: 150,
    y: 200,
  });
  // Inside: half way to the second point's time, at the first point's price.
  assert.deepEqual(pitchforkOrigin("insidePitchfork", P1, P2), {
    x: 150,
    y: 300,
  });
});

test("the median runs through the middle of the last two points; level 1 passes them", () => {
  const lines = pitchforkLines("pitchfork", P1, P2, P3);
  assert.deepEqual(lines.pivot, { x: 250, y: 150 });
  assert.deepEqual(lines.median, { from: P1, through: { x: 250, y: 150 } });
  const one = lines.level(1);
  assert.deepEqual(one.upper, { from: P2, through: { x: 350, y: -50 } });
  assert.deepEqual(one.lower, { from: P3, through: { x: 450, y: 50 } });
  const half = lines.level(0.5);
  assert.deepEqual(half.upper.from, { x: 225, y: 125 });
  assert.deepEqual(half.lower.from, { x: 275, y: 175 });
  // Every line of the fork is parallel to the median.
  const schiff = pitchforkLines("schiffPitchfork", P1, P2, P3);
  const direction = {
    x: schiff.pivot.x - schiff.origin.x,
    y: schiff.pivot.y - schiff.origin.y,
  };
  const level = schiff.level(2).upper;
  assert.deepEqual(
    { x: level.through.x - level.from.x, y: level.through.y - level.from.y },
    direction
  );
});

test("a default pitchfork: fills between its visible levels, the levels, median and base", () => {
  const properties = DRAWING_DEFAULTS.pitchfork("pitchfork");
  const primitives = pitchforkPrimitives(
    "pitchfork",
    properties,
    [P1, P2, P3],
    BOX
  );
  assert.deepEqual(keys(primitives), [
    "fill:0.5:upper",
    "fill:0.5:lower",
    "fill:1:upper",
    "fill:1:lower",
    "level:2:upper",
    "level:2:lower",
    "level:5:upper",
    "level:5:lower",
    "median",
    "base",
  ]);
  // The median and the levels are rays to the pane's edge.
  const median = lineOf(primitives, "median");
  nearPoint(median[0], P1);
  nearPoint(median[1], { x: 400, y: 0 });
  const upper = lineOf(primitives, "level:5:upper");
  nearPoint(upper[0], P2);
  nearPoint(upper[1], { x: 300, y: 0 });
  const lower = lineOf(primitives, "level:5:lower");
  nearPoint(lower[0], P3);
  nearPoint(lower[1], { x: 500, y: 0 });
  assert.deepEqual(lineOf(primitives, "base"), [P2, P3]);
  // Each fill takes its outer level's colour at the fill opacity.
  const fill = primitives.find((item) => item.key === "fill:1:lower");
  const levelOne = properties.levels[5];
  assert.ok(fill?.kind === "polygon" && levelOne);
  assert.deepEqual(fill.fill?.color, {
    ...levelOne.color,
    opacity: levelOne.color.opacity * properties.fill.opacity,
  });
  assert.ok(fill.points.length >= 3);
  const levelStroke = primitives.find((item) => item.key === "level:2:upper");
  assert.deepEqual(
    levelStroke?.kind === "segment" ? levelStroke.stroke : null,
    {
      color: properties.levels[2]?.color,
      width: properties.levelsStroke.width,
      style: properties.levelsStroke.style,
    }
  );
});

test("a Schiff variant draws the line from the first point to its origin", () => {
  const properties = DRAWING_DEFAULTS.pitchfork("schiffPitchfork");
  const primitives = pitchforkPrimitives(
    "schiffPitchfork",
    properties,
    [P1, P2, P3],
    BOX
  );
  assert.deepEqual(lineOf(primitives, "origin"), [P1, { x: 100, y: 200 }]);
  const median = lineOf(primitives, "median");
  nearPoint(median[0], { x: 100, y: 200 });
  nearPoint(median[1], { x: 700, y: 0 });
  const inside = pitchforkPrimitives(
    "insidePitchfork",
    DRAWING_DEFAULTS.pitchfork("insidePitchfork"),
    [P1, P2, P3],
    BOX
  );
  assert.deepEqual(lineOf(inside, "origin"), [P1, { x: 150, y: 300 }]);
});

test("extend lines, hidden median, no fill and the fork before its third point", () => {
  const defaults = DRAWING_DEFAULTS.pitchfork("pitchfork");
  const extended = pitchforkPrimitives(
    "pitchfork",
    { ...defaults, extendLines: true },
    [P1, P2, P3],
    BOX
  );
  const median = lineOf(extended, "median");
  nearPoint(median[0], { x: 0, y: 400 });
  nearPoint(median[1], { x: 400, y: 0 });

  const bare = pitchforkPrimitives(
    "pitchfork",
    {
      ...defaults,
      median: { ...defaults.median, visible: false },
      fill: { ...defaults.fill, visible: false },
    },
    [P1, P2, P3],
    BOX
  );
  assert.deepEqual(keys(bare), [
    "level:2:upper",
    "level:2:lower",
    "level:5:upper",
    "level:5:lower",
  ]);
  assert.deepEqual(
    keys(pitchforkPrimitives("pitchfork", defaults, [P1, P2], BOX)),
    ["handle"]
  );
  assert.deepEqual(pitchforkPrimitives("pitchfork", defaults, [P1], BOX), []);
});

test("every pitchfork survives the stored document with its levels", () => {
  const tools: readonly PitchforkTool[] = [
    "pitchfork",
    "schiffPitchfork",
    "modifiedSchiffPitchfork",
    "insidePitchfork",
  ];
  const drawings = tools.map((tool, index): Drawing => {
    const created = newDrawing(
      newDrawingBase({ id: `fork_${index}`, zIndex: index, updatedAt: 1 }),
      tool,
      [
        { timestamp: T0, value: 100 },
        { timestamp: T0 + 10 * MINUTE, value: 120 },
        { timestamp: T0 + 20 * MINUTE, value: 110 },
      ]
    );
    assert.ok(created, `a ${tool} is created`);
    const defaults = DRAWING_DEFAULTS.pitchfork(tool);
    const edited = drawingWithProperties(created, {
      ...defaults,
      levels: defaults.levels.map((level) =>
        level.coeff === 0.25 ? { ...level, visible: true, coeff: 0.3 } : level
      ),
      extendLines: true,
    });
    assert.ok(edited);
    return edited;
  });
  const decoded = decodeDrawingsDocument(encodeDrawingsDocument(drawings));
  assert.deepEqual(decoded, drawings);
  const first = decoded[0];
  assert.ok(first?.tool === "pitchfork");
  assert.deepEqual(first.properties.levels[0], {
    ...DRAWING_DEFAULTS.pitchfork("pitchfork").levels[0],
    coeff: 0.3,
    visible: true,
  });
});
