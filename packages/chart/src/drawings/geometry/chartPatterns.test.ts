import assert from "node:assert/strict";
import { test } from "node:test";

import type { Coordinate } from "klinecharts";

import { paletteColor } from "../../display/chartColor";
import { DRAWING_DEFAULTS } from "../drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import type { DrawingPrimitive } from "../figures";
import {
  decodeDrawingsDocument,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../serialize";
import type { Drawing, PatternProperties, PatternTool } from "../types";
import {
  chartPatternPrimitives,
  headAndShouldersNeckline,
  POINT_LABEL_GAP,
  triangleSides,
} from "./chartPatterns";

const PANE = { width: 1000, height: 600 };
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);

const PATTERN_TOOLS: readonly PatternTool[] = [
  "xabcdPattern",
  "cypherPattern",
  "headAndShoulders",
  "abcdPattern",
  "trianglePattern",
  "threeDrives",
];

/** Pixels of prices on a pane where one price unit is two pixels. */
function pixelsOf(values: readonly number[]): Coordinate[] {
  return values.map((value, index) => ({
    x: 100 + index * 100,
    y: 700 - 2 * value,
  }));
}

function find(
  primitives: readonly DrawingPrimitive[],
  key: string
): DrawingPrimitive | undefined {
  return primitives.find((item) => item.key === key);
}

function textsOf(
  primitives: readonly DrawingPrimitive[],
  prefix: string
): Record<string, string> {
  const texts: Record<string, string> = {};
  primitives.forEach((item) => {
    if (item.kind === "text" && item.key.startsWith(prefix)) {
      texts[item.key.slice(prefix.length)] = item.text;
    }
  });
  return texts;
}

function keysOf(primitives: readonly DrawingPrimitive[]): string[] {
  return primitives.map(({ key }) => key);
}

function near(actual: number, expected: number, message: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${message}: ${actual} is not ${expected}`
  );
}

function defaultsWith(
  tool: PatternTool,
  change: Partial<PatternProperties>
): PatternProperties {
  return { ...DRAWING_DEFAULTS.pattern(tool), ...change };
}

// ---------------------------------------------------------------------------------------------
// XABCD and Cypher
// ---------------------------------------------------------------------------------------------

// A Gartley: AB 61.8 % of XA, BC 61.8 % of AB, CD 144 % of BC, D at 78.6 % of XA.
const GARTLEY = [100, 200, 138.2, 176.4, 121.4];

test("an XABCD pattern writes its leg ratios on the dashed lines XB, AC, BD and XD", () => {
  const coordinates = pixelsOf(GARTLEY);
  const primitives = chartPatternPrimitives(
    "xabcdPattern",
    DRAWING_DEFAULTS.pattern("xabcdPattern"),
    { coordinates, values: GARTLEY },
    PANE
  );
  assert.deepEqual(textsOf(primitives, "ratio:"), {
    XB: "0.618",
    AC: "0.618",
    BD: "1.440",
    XD: "0.786",
  });
  const [x, , b] = coordinates;
  assert.ok(x !== undefined && b !== undefined);
  const xb = find(primitives, "ratio-line:XB");
  assert.ok(xb?.kind === "segment");
  assert.deepEqual([xb.from, xb.to], [x, b]);
  assert.equal(xb.stroke.style, "dashed");
  assert.equal(xb.stroke.width, 1);
  const label = find(primitives, "ratio:XB");
  assert.ok(label?.kind === "text");
  assert.deepEqual(label.at, { x: (x.x + b.x) / 2, y: (x.y + b.y) / 2 });
});

test("an XABCD pattern fills XAB and BCD and labels its tops above and its bottoms below", () => {
  const coordinates = pixelsOf(GARTLEY);
  const [x, a, b, c, d] = coordinates;
  assert.ok(
    x !== undefined &&
      a !== undefined &&
      b !== undefined &&
      c !== undefined &&
      d !== undefined
  );
  const properties = DRAWING_DEFAULTS.pattern("xabcdPattern");
  const primitives = chartPatternPrimitives(
    "xabcdPattern",
    properties,
    { coordinates, values: GARTLEY },
    PANE
  );
  const first = find(primitives, "fill:0");
  const second = find(primitives, "fill:1");
  assert.ok(first?.kind === "polygon" && second?.kind === "polygon");
  assert.deepEqual(first.points, [x, a, b]);
  assert.deepEqual(second.points, [b, c, d]);
  assert.deepEqual(first.fill, properties.fill);

  assert.deepEqual(textsOf(primitives, "label:"), {
    "0": "X",
    "1": "A",
    "2": "B",
    "3": "C",
    "4": "D",
  });
  const labelX = find(primitives, "label:0");
  const labelA = find(primitives, "label:1");
  assert.ok(labelX?.kind === "text" && labelA?.kind === "text");
  assert.deepEqual(labelX.at, { x: x.x, y: x.y + POINT_LABEL_GAP });
  assert.equal(labelX.baseline, "top");
  assert.deepEqual(labelA.at, { x: a.x, y: a.y - POINT_LABEL_GAP });
  assert.equal(labelA.baseline, "bottom");

  const wave = find(primitives, "wave");
  assert.ok(wave?.kind === "polyline");
  assert.deepEqual(wave.points, coordinates);
});

test("a pattern without its background or ratios keeps its lines and letters", () => {
  const primitives = chartPatternPrimitives(
    "xabcdPattern",
    defaultsWith("xabcdPattern", {
      fill: { visible: false, color: paletteColor("#3b82f6", 0.2) },
      showRatios: false,
    }),
    { coordinates: pixelsOf(GARTLEY), values: GARTLEY },
    PANE
  );
  assert.equal(primitives.filter(({ kind }) => kind === "polygon").length, 0);
  assert.deepEqual(textsOf(primitives, "ratio:"), {});
  assert.deepEqual(keysOf(primitives), [
    "ratio-line:XB",
    "ratio-line:AC",
    "ratio-line:BD",
    "ratio-line:XD",
    "wave",
    "label:0",
    "label:1",
    "label:2",
    "label:3",
    "label:4",
  ]);
});

test("while an XABCD pattern is drawn, each part shows once its points are placed", () => {
  const values = GARTLEY.slice(0, 3);
  const primitives = chartPatternPrimitives(
    "xabcdPattern",
    DRAWING_DEFAULTS.pattern("xabcdPattern"),
    { coordinates: pixelsOf(values), values },
    PANE
  );
  assert.deepEqual(keysOf(primitives), [
    "fill:0",
    "ratio-line:XB",
    "wave",
    "label:0",
    "label:1",
    "label:2",
    "ratio:XB",
  ]);
  const one = chartPatternPrimitives(
    "xabcdPattern",
    DRAWING_DEFAULTS.pattern("xabcdPattern"),
    { coordinates: pixelsOf([100]), values: [100] },
    PANE
  );
  assert.deepEqual(keysOf(one), ["label:0"]);
});

test("a Cypher pattern shows AB/XA, XC/XA and CD/XC", () => {
  // B retraces half of XA, C extends XA to 130 %, D retraces 78.6 % of XC.
  const values = [100, 200, 150, 230, 230 - 0.786 * 130];
  const primitives = chartPatternPrimitives(
    "cypherPattern",
    DRAWING_DEFAULTS.pattern("cypherPattern"),
    { coordinates: pixelsOf(values), values },
    PANE
  );
  assert.deepEqual(textsOf(primitives, "ratio:"), {
    XB: "0.500",
    AC: "1.300",
    XD: "0.786",
  });
  assert.deepEqual(textsOf(primitives, "label:"), {
    "0": "X",
    "1": "A",
    "2": "B",
    "3": "C",
    "4": "D",
  });
});

// ---------------------------------------------------------------------------------------------
// ABCD and three drives
// ---------------------------------------------------------------------------------------------

test("an ABCD pattern shows BC/AB and CD/BC and draws no background", () => {
  const values = [100, 150, 130, 180];
  const primitives = chartPatternPrimitives(
    "abcdPattern",
    DRAWING_DEFAULTS.pattern("abcdPattern"),
    { coordinates: pixelsOf(values), values },
    PANE
  );
  assert.deepEqual(textsOf(primitives, "ratio:"), { AC: "0.400", BD: "2.500" });
  assert.equal(primitives.filter(({ kind }) => kind === "polygon").length, 0);
});

test("a leg without length shows no ratio", () => {
  const values = [100, 100, 130, 180];
  const primitives = chartPatternPrimitives(
    "abcdPattern",
    DRAWING_DEFAULTS.pattern("abcdPattern"),
    { coordinates: pixelsOf(values), values },
    PANE
  );
  assert.deepEqual(textsOf(primitives, "ratio:"), { BD: "1.667" });
  assert.equal(find(primitives, "ratio-line:AC"), undefined);
});

test("three drives label 1, A, 2, C, 3 and show the retracement and extension ratios", () => {
  // Drives of 100, retracements of 61.8, drives 2 and 3 at 127.2 % of the retracements.
  const values = [100, 200, 138.2, 216.8, 155, 233.6, 180];
  const primitives = chartPatternPrimitives(
    "threeDrives",
    DRAWING_DEFAULTS.pattern("threeDrives"),
    { coordinates: pixelsOf(values), values },
    PANE
  );
  assert.deepEqual(textsOf(primitives, "label:"), {
    "1": "1",
    "2": "A",
    "3": "2",
    "4": "C",
    "5": "3",
  });
  assert.deepEqual(textsOf(primitives, "ratio:"), {
    "1A": "0.618",
    A2: "1.272",
    "2C": "0.786",
    C3: "1.272",
  });
  assert.equal(primitives.filter(({ kind }) => kind === "polygon").length, 0);
});

// ---------------------------------------------------------------------------------------------
// Head and shoulders
// ---------------------------------------------------------------------------------------------

const HEAD_AND_SHOULDERS: Coordinate[] = [
  { x: 0, y: 300 },
  { x: 50, y: 150 },
  { x: 100, y: 200 },
  { x: 150, y: 50 },
  { x: 200, y: 200 },
  { x: 250, y: 150 },
  { x: 300, y: 300 },
];

function priceValues(coordinates: readonly Coordinate[]): number[] {
  return coordinates.map(({ y }) => 600 - y);
}

test("a head and shoulders' neckline runs through the necks to the base legs", () => {
  const neckline = headAndShouldersNeckline(HEAD_AND_SHOULDERS);
  assert.ok(neckline);
  near(neckline.from.x, 100 / 3, "left end");
  near(neckline.from.y, 200, "left end y");
  near(neckline.to.x, 800 / 3, "right end");
  near(neckline.to.y, 200, "right end y");

  const primitives = chartPatternPrimitives(
    "headAndShoulders",
    DRAWING_DEFAULTS.pattern("headAndShoulders"),
    {
      coordinates: HEAD_AND_SHOULDERS,
      values: priceValues(HEAD_AND_SHOULDERS),
    },
    PANE
  );
  const [, p1, p2, p3, p4, p5] = HEAD_AND_SHOULDERS;
  const left = find(primitives, "fill:left");
  const head = find(primitives, "fill:head");
  const right = find(primitives, "fill:right");
  assert.ok(
    left?.kind === "polygon" &&
      head?.kind === "polygon" &&
      right?.kind === "polygon"
  );
  assert.deepEqual(left.points, [neckline.from, p1, p2]);
  assert.deepEqual(head.points, [p2, p3, p4]);
  assert.deepEqual(right.points, [p4, p5, neckline.to]);
  assert.deepEqual(textsOf(primitives, "label:"), {
    "1": "Left Shoulder",
    "3": "Head",
    "5": "Right Shoulder",
  });
  const headLabel = find(primitives, "label:3");
  assert.ok(headLabel?.kind === "text");
  assert.equal(headLabel.baseline, "bottom");
});

test("an inverse head and shoulders labels below the neckline", () => {
  const inverse = HEAD_AND_SHOULDERS.map(({ x, y }) => ({ x, y: 400 - y }));
  const primitives = chartPatternPrimitives(
    "headAndShoulders",
    DRAWING_DEFAULTS.pattern("headAndShoulders"),
    { coordinates: inverse, values: priceValues(inverse) },
    PANE
  );
  ["label:1", "label:3", "label:5"].forEach((key) => {
    const label = find(primitives, key);
    assert.ok(label?.kind === "text");
    assert.equal(label.baseline, "top", key);
  });
});

test("a base leg that does not reach the neckline ends it below the base", () => {
  const shallow = [{ x: 0, y: 180 }, ...HEAD_AND_SHOULDERS.slice(1)];
  const neckline = headAndShouldersNeckline(shallow);
  assert.ok(neckline);
  assert.deepEqual(neckline.from, { x: 0, y: 200 });
  assert.equal(neckline.leftCrossing, false);
  const primitives = chartPatternPrimitives(
    "headAndShoulders",
    DRAWING_DEFAULTS.pattern("headAndShoulders"),
    { coordinates: shallow, values: priceValues(shallow) },
    PANE
  );
  const left = find(primitives, "fill:left");
  assert.ok(left?.kind === "polygon");
  assert.deepEqual(left.points, [{ x: 0, y: 200 }, ...shallow.slice(0, 3)]);
});

// ---------------------------------------------------------------------------------------------
// Triangle pattern
// ---------------------------------------------------------------------------------------------

test("a triangle pattern runs AC and BD to their apex and fills between them", () => {
  const coordinates = [
    { x: 0, y: 100 },
    { x: 0, y: 300 },
    { x: 200, y: 150 },
    { x: 200, y: 250 },
  ];
  const sides = triangleSides(coordinates, PANE);
  assert.ok(sides?.apex);
  assert.deepEqual(sides.apex, { x: 400, y: 200 });
  const primitives = chartPatternPrimitives(
    "trianglePattern",
    DRAWING_DEFAULTS.pattern("trianglePattern"),
    { coordinates, values: priceValues(coordinates) },
    PANE
  );
  const area = find(primitives, "fill:triangle");
  const upper = find(primitives, "side:AC");
  const lower = find(primitives, "side:BD");
  assert.ok(
    area?.kind === "polygon" &&
      upper?.kind === "segment" &&
      lower?.kind === "segment"
  );
  assert.deepEqual(area.points, [coordinates[0], sides.apex, coordinates[1]]);
  assert.deepEqual(upper.to, sides.apex);
  assert.deepEqual(lower.to, sides.apex);
  assert.deepEqual(textsOf(primitives, "label:"), {
    "0": "A",
    "1": "B",
    "2": "C",
    "3": "D",
  });
});

test("triangle sides that widen fill between the drawn points", () => {
  const coordinates = [
    { x: 0, y: 150 },
    { x: 0, y: 250 },
    { x: 200, y: 50 },
    { x: 200, y: 350 },
  ];
  const sides = triangleSides(coordinates, PANE);
  assert.ok(sides);
  assert.equal(sides.apex, null);
  assert.deepEqual(sides.area, [
    coordinates[0],
    coordinates[2],
    coordinates[3],
    coordinates[1],
  ]);
  assert.equal(triangleSides(coordinates.slice(0, 3), PANE), null);
});

// ---------------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------------

function storedPoints(tool: PatternTool) {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 + index * MINUTE,
    value: 100 + (index % 2 === 0 ? 0 : 50) + index,
  }));
}

function patternDrawing(
  tool: PatternTool,
  properties: PatternProperties
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    storedPoints(tool)
  );
  assert.ok(created, `a ${tool} is created`);
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "its properties decode");
  return edited;
}

test("every chart pattern is stored and read back with its properties", () => {
  const drawings = PATTERN_TOOLS.map((tool) =>
    patternDrawing(
      tool,
      defaultsWith(tool, {
        stroke: { color: paletteColor("#ef4444"), width: 3, style: "dotted" },
        showRatios: false,
      })
    )
  );
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
});

test("a stored chart pattern with the wrong points, no properties or a bad colour is dropped; missing fields take the defaults", () => {
  PATTERN_TOOLS.forEach((tool) => {
    const defaults = DRAWING_DEFAULTS.pattern(tool);
    const drawing = patternDrawing(tool, defaults);
    const document = JSON.stringify({
      schemaVersion: 2,
      drawings: [
        { ...drawing, id: "short", points: drawing.points.slice(1) },
        { ...drawing, id: "no-properties", properties: null },
        {
          ...drawing,
          id: "bad-colour",
          properties: {
            ...defaults,
            stroke: {
              ...defaults.stroke,
              color: { kind: "palette", hex: "blue", opacity: 1 },
            },
          },
        },
        {
          ...drawing,
          id: "partial",
          properties: { stroke: { ...defaults.stroke, width: 4 } },
        },
      ],
    });
    const decoded = decodeDrawingsDocument(document);
    assert.deepEqual(
      decoded.map(({ id }) => id),
      ["partial"],
      tool
    );
    const [partial] = decoded;
    assert.ok(partial?.tool === tool);
    assert.deepEqual(partial.properties, {
      ...defaults,
      stroke: { ...defaults.stroke, width: 4 },
    });
  });
});
