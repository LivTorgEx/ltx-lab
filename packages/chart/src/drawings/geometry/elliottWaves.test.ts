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
import type { Drawing, ElliottProperties, ElliottTool } from "../types";
import { POINT_LABEL_GAP } from "./chartPatterns";
import {
  ELLIOTT_DEGREES,
  ELLIOTT_LABEL_SIZE,
  elliottDegreeOf,
  elliottWavePrimitives,
  type ElliottTextMeasure,
} from "./elliottWaves";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);

const ELLIOTT_TOOLS: readonly ElliottTool[] = [
  "elliottImpulse",
  "elliottCorrection",
  "elliottTriangle",
  "elliottDoubleCombo",
  "elliottTripleCombo",
];

/** Eight pixels per character. */
const MEASURE: ElliottTextMeasure = (text) => text.length * 8;

/** A wave that rises from a low origin: the odd points are tops, the even ones bottoms. */
function zigzag(count: number): Coordinate[] {
  return Array.from({ length: count }, (_, index) => ({
    x: 100 + index * 50,
    y: index % 2 === 0 ? 400 - index * 20 : 300 - index * 20,
  }));
}

const IMPULSE = zigzag(6);

function withDegree(tool: ElliottTool, degree: number): ElliottProperties {
  return { ...DRAWING_DEFAULTS.elliott(tool), degree };
}

function labelTexts(primitives: readonly DrawingPrimitive[]): string[] {
  return primitives.flatMap((item) =>
    item.kind === "text" && item.key.startsWith("label:") ? [item.text] : []
  );
}

function rings(primitives: readonly DrawingPrimitive[]) {
  return primitives.flatMap((item) => (item.kind === "circle" ? [item] : []));
}

function pointCount(tool: ElliottTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count : rule.min;
}

/** A finished wave of `tool` in `degree`. */
function waveLabels(
  tool: ElliottTool,
  degree: number,
  showOrigin = false
): DrawingPrimitive[] {
  return elliottWavePrimitives(
    tool,
    withDegree(tool, degree),
    zigzag(pointCount(tool)),
    { showOrigin, measure: MEASURE }
  );
}

// ---------------------------------------------------------------------------------------------
// The label of each degree
// ---------------------------------------------------------------------------------------------

test("TradingView's fifteen degrees run from Supermillennium to Miniscule, Intermediate the default", () => {
  assert.equal(ELLIOTT_DEGREES.length, 15);
  assert.equal(ELLIOTT_DEGREES[0]?.name, "Supermillennium");
  assert.equal(ELLIOTT_DEGREES[14]?.name, "Miniscule");
  assert.equal(
    elliottDegreeOf(DRAWING_DEFAULTS.elliott("elliottImpulse").degree).name,
    "Intermediate"
  );
});

test("an impulse wave is labelled in its degree's notation", () => {
  const cases: [number, string[]][] = [
    [7, ["(1)", "(2)", "(3)", "(4)", "(5)"]], // Intermediate
    [8, ["1", "2", "3", "4", "5"]], // Minor
    [6, ["1", "2", "3", "4", "5"]], // Primary, circled
    [5, ["I", "II", "III", "IV", "V"]], // Cycle
    [4, ["(I)", "(II)", "(III)", "(IV)", "(V)"]], // Supercycle
    [9, ["i", "ii", "iii", "iv", "v"]], // Minute, circled
    [10, ["(i)", "(ii)", "(iii)", "(iv)", "(v)"]], // Minuette
    [11, ["i", "ii", "iii", "iv", "v"]], // Subminuette
    [14, ["1", "2", "3", "4", "5"]], // Miniscule
  ];
  cases.forEach(([degree, expected]) =>
    assert.deepEqual(
      labelTexts(waveLabels("elliottImpulse", degree)),
      expected,
      ELLIOTT_DEGREES[degree]?.name
    )
  );
});

test("only every third degree draws its labels in circles", () => {
  const circled = ELLIOTT_DEGREES.flatMap((_, degree) =>
    rings(waveLabels("elliottImpulse", degree)).length > 0 ? [degree] : []
  );
  assert.deepEqual(circled, [0, 3, 6, 9, 12]);
  assert.equal(rings(waveLabels("elliottImpulse", 6)).length, 5);
});

test("corrections and combinations take their degree's letter case", () => {
  assert.deepEqual(labelTexts(waveLabels("elliottCorrection", 7)), [
    "(A)",
    "(B)",
    "(C)",
  ]);
  assert.deepEqual(labelTexts(waveLabels("elliottCorrection", 5)), [
    "a",
    "b",
    "c",
  ]);
  assert.deepEqual(labelTexts(waveLabels("elliottTriangle", 8)), [
    "A",
    "B",
    "C",
    "D",
    "E",
  ]);
  assert.deepEqual(labelTexts(waveLabels("elliottDoubleCombo", 10)), [
    "(w)",
    "(x)",
    "(y)",
  ]);
  assert.deepEqual(labelTexts(waveLabels("elliottTripleCombo", 8)), [
    "W",
    "X",
    "Y",
    "X",
    "Z",
  ]);
});

test("a stored degree past the smallest one labels as the smallest degree", () => {
  assert.equal(elliottDegreeOf(99).name, "Miniscule");
  assert.deepEqual(labelTexts(waveLabels("elliottImpulse", 99)), [
    "1",
    "2",
    "3",
    "4",
    "5",
  ]);
});

// ---------------------------------------------------------------------------------------------
// Placement, the origin and the wave line
// ---------------------------------------------------------------------------------------------

test("labels sit above the tops and below the bottoms, in the wave's colour", () => {
  const properties = {
    ...DRAWING_DEFAULTS.elliott("elliottImpulse"),
    stroke: {
      color: paletteColor("#22c55e"),
      width: 2,
      style: "solid" as const,
    },
  };
  const primitives = elliottWavePrimitives(
    "elliottImpulse",
    properties,
    IMPULSE,
    { showOrigin: true, measure: MEASURE }
  );
  const half = ELLIOTT_LABEL_SIZE / 2;
  IMPULSE.forEach((point, index) => {
    const label = primitives.find(({ key }) => key === `label:${index}`);
    assert.ok(label?.kind === "text", `label ${index}`);
    const above = index % 2 === 1;
    assert.deepEqual(label.at, {
      x: point.x,
      y: above
        ? point.y - POINT_LABEL_GAP - half
        : point.y + POINT_LABEL_GAP + half,
    });
    assert.equal(label.baseline, "middle");
    assert.deepEqual(label.style.color, properties.stroke.color);
    assert.equal(label.style.size, ELLIOTT_LABEL_SIZE);
  });
});

test("a circle fits its label and moves the label off the point", () => {
  const primitives = elliottWavePrimitives(
    "elliottImpulse",
    withDegree("elliottImpulse", 9),
    IMPULSE,
    { showOrigin: false, measure: MEASURE }
  );
  // "iii" is 24 px wide: radius 12 + 3; "i" is narrower than the font, so 6 + 3.
  const third = primitives.find(({ key }) => key === "ring:3");
  const first = primitives.find(({ key }) => key === "ring:1");
  assert.ok(third?.kind === "circle" && first?.kind === "circle");
  assert.equal(third.radius, 15);
  assert.equal(first.radius, 9);
  const top = IMPULSE[3];
  assert.ok(top !== undefined);
  assert.deepEqual(third.center, { x: top.x, y: top.y - POINT_LABEL_GAP - 15 });
  const label = primitives.find(({ key }) => key === "label:3");
  assert.ok(label?.kind === "text");
  assert.deepEqual(label.at, third.center);
  assert.equal(third.fill, null);
  assert.equal(third.border?.width, 1);
  // The circle is drawn under its label.
  assert.ok(
    primitives.indexOf(third) < primitives.indexOf(label),
    "ring before label"
  );
});

test("the origin's 0 shows only when asked and the wave line follows Show wave", () => {
  const hidden = waveLabels("elliottImpulse", 8, false);
  assert.equal(
    hidden.some(({ key }) => key === "label:0"),
    false
  );
  const shown = waveLabels("elliottImpulse", 8, true);
  assert.deepEqual(labelTexts(shown), ["0", "1", "2", "3", "4", "5"]);
  assert.deepEqual(
    labelTexts(waveLabels("elliottCorrection", 7, true))[0],
    "(0)"
  );

  const wave = shown.find(({ key }) => key === "wave");
  assert.ok(wave?.kind === "polyline");
  assert.deepEqual(wave.points, IMPULSE);
  const noWave = elliottWavePrimitives(
    "elliottImpulse",
    { ...withDegree("elliottImpulse", 8), showWave: false },
    IMPULSE,
    { showOrigin: true, measure: MEASURE }
  );
  assert.equal(
    noWave.some(({ key }) => key === "wave"),
    false
  );
  assert.equal(labelTexts(noWave).length, 6);
});

test("a wave being drawn labels the points placed so far", () => {
  const primitives = elliottWavePrimitives(
    "elliottImpulse",
    DRAWING_DEFAULTS.elliott("elliottImpulse"),
    IMPULSE.slice(0, 3),
    { showOrigin: true, measure: MEASURE }
  );
  assert.deepEqual(labelTexts(primitives), ["(0)", "(1)", "(2)"]);
  const one = elliottWavePrimitives(
    "elliottImpulse",
    DRAWING_DEFAULTS.elliott("elliottImpulse"),
    IMPULSE.slice(0, 1),
    { showOrigin: true, measure: MEASURE }
  );
  assert.deepEqual(
    one.map(({ key }) => key),
    ["label:0"]
  );
});

// ---------------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------------

function storedPoints(tool: ElliottTool) {
  return Array.from({ length: pointCount(tool) }, (_, index) => ({
    timestamp: T0 + index * MINUTE,
    value: 100 + (index % 2 === 0 ? 0 : 40) + index * 5,
  }));
}

function waveDrawing(
  tool: ElliottTool,
  properties: ElliottProperties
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

test("every Elliott wave is stored and read back with its degree, wave and line", () => {
  const drawings = ELLIOTT_TOOLS.map((tool) =>
    waveDrawing(tool, {
      degree: 3,
      showWave: false,
      stroke: { color: paletteColor("#f97316"), width: 3, style: "dashed" },
    })
  );
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
});

test("a stored Elliott wave with the wrong points, no properties or a bad colour is dropped; missing fields take the defaults", () => {
  ELLIOTT_TOOLS.forEach((tool) => {
    const defaults = DRAWING_DEFAULTS.elliott(tool);
    const drawing = waveDrawing(tool, defaults);
    const document = JSON.stringify({
      schemaVersion: 2,
      drawings: [
        { ...drawing, id: "short", points: drawing.points.slice(1) },
        { ...drawing, id: "no-properties", properties: null },
        {
          ...drawing,
          id: "long",
          points: [...drawing.points, { timestamp: T0, value: 1 }],
        },
        {
          ...drawing,
          id: "bad-colour",
          properties: {
            ...defaults,
            stroke: {
              ...defaults.stroke,
              color: { kind: "palette", hex: "#12", opacity: 1 },
            },
          },
        },
        { ...drawing, id: "partial", properties: { degree: 2 } },
        { ...drawing, id: "negative-degree", properties: { degree: -1 } },
      ],
    });
    const decoded = decodeDrawingsDocument(document);
    assert.deepEqual(
      decoded.map(({ id }) => id),
      ["partial", "negative-degree"],
      tool
    );
    const [partial, negative] = decoded;
    assert.ok(partial?.tool === tool && negative?.tool === tool);
    assert.deepEqual(partial.properties, { ...defaults, degree: 2 });
    assert.deepEqual(negative.properties, defaults);
  });
});
