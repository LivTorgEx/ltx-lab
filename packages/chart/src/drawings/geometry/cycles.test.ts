import assert from "node:assert/strict";
import { test } from "node:test";

import type { Coordinate } from "klinecharts";

import { paletteColor } from "../../display/chartColor";
import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import {
  decodeDrawingsDocument,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../serialize";
import type { CycleProperties, CycleTool, Drawing } from "../types";
import {
  cyclePrimitives,
  cyclicLineXs,
  halfCirclePoints,
  sineLinePoints,
  timeCycleArcs,
} from "./cycles";

const PANE = { width: 1000, height: 600 };
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const CYCLE_TOOLS: readonly CycleTool[] = [
  "cyclicLines",
  "timeCycles",
  "sineLine",
];

function close(
  actual: number | undefined,
  expected: number,
  message = ""
): void {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-6,
    `${message} ${String(actual)} is not ${expected}`
  );
}

function kindsOf(primitives: readonly DrawingPrimitive[]): string[] {
  return primitives.map(({ kind }) => kind);
}

function range(from: number, to: number, step: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += step) {
    values.push(value);
  }
  return values;
}

// ---------------------------------------------------------------------------------------------
// Cyclic lines
// ---------------------------------------------------------------------------------------------

test("cyclic lines repeat the anchors' spacing from the first anchor to the pane's end", () => {
  assert.deepEqual(cyclicLineXs(100, 150, PANE.width), range(100, 1000, 50));
  // Anchors placed right to left repeat from the earlier one too.
  assert.deepEqual(cyclicLineXs(150, 100, PANE.width), range(100, 1000, 50));
  assert.deepEqual(cyclicLineXs(0, 300, PANE.width), [0, 300, 600, 900]);
});

test("cyclic lines whose anchors are scrolled off to the left keep their spacing on the pane", () => {
  // Lines at -120, -70, -20 are off the pane; 30 is the first one on it.
  assert.deepEqual(cyclicLineXs(-120, -70, PANE.width), range(30, 980, 50));
  assert.deepEqual(cyclicLineXs(1200, 1300, PANE.width), []);
});

test("cyclic lines without a cycle width draw their anchors only", () => {
  assert.deepEqual(cyclicLineXs(400, 400, PANE.width), [400]);
  assert.deepEqual(cyclicLineXs(400, 400.5, PANE.width), [400, 400.5]);
});

test("each cyclic line runs the pane's full height in the drawing's line style", () => {
  const properties = DRAWING_DEFAULTS.cycle("cyclicLines");
  const primitives = cyclePrimitives(
    "cyclicLines",
    properties,
    [
      { x: 700, y: 100 },
      { x: 900, y: 500 },
    ],
    PANE
  );
  assert.deepEqual(primitives, [
    {
      kind: "segment",
      key: "line:0",
      from: { x: 700, y: 0 },
      to: { x: 700, y: 600 },
      stroke: properties.stroke,
      events: true,
    },
    {
      kind: "segment",
      key: "line:1",
      from: { x: 900, y: 0 },
      to: { x: 900, y: 600 },
      stroke: properties.stroke,
      events: true,
    },
  ]);
  assert.deepEqual(
    cyclePrimitives("cyclicLines", properties, [{ x: 700, y: 100 }], PANE),
    []
  );
});

// ---------------------------------------------------------------------------------------------
// Time cycles
// ---------------------------------------------------------------------------------------------

test("time cycles put one arc per cycle on the first anchor's line, feet one cycle apart", () => {
  const arcs = timeCycleArcs({ x: 100, y: 400 }, { x: 200, y: 380 }, PANE);
  assert.deepEqual(
    arcs.map(({ center }) => center),
    range(150, 1050, 100).map((x) => ({ x, y: 400 }))
  );
  assert.ok(arcs.every(({ radius }) => radius === 50));
  // Placed right to left, they still start at the earlier anchor.
  assert.deepEqual(
    timeCycleArcs({ x: 300, y: 400 }, { x: 200, y: 400 }, PANE)[0],
    { index: 0, center: { x: 250, y: 400 }, radius: 50 }
  );
  assert.deepEqual(
    timeCycleArcs({ x: 300, y: 400 }, { x: 300, y: 400 }, PANE),
    []
  );
});

test("an arc rises from its left foot over the top to its right foot", () => {
  const center = { x: 150, y: 400 };
  const points = halfCirclePoints(center, 50);
  const first = points[0];
  const last = points[points.length - 1];
  close(first?.x, 100, "left foot x");
  close(first?.y, 400, "left foot y");
  close(last?.x, 200, "right foot x");
  close(last?.y, 400, "right foot y");
  points.forEach(({ x, y }) => {
    close(Math.hypot(x - center.x, y - center.y), 50, "on the circle");
    assert.ok(y <= 400 + 1e-9, "above the line");
  });
  const top = Math.min(...points.map(({ y }) => y));
  assert.ok(Math.abs(top - 350) < 0.1, `top at ${top}`);
  // xs grow from the left foot to the right one.
  points.slice(1).forEach((point, index) => {
    const before = points[index];
    assert.ok(before !== undefined && point.x > before.x);
  });
});

test("time cycles fill each arc under its line, the fill taking no pointer events", () => {
  const properties = DRAWING_DEFAULTS.cycle("timeCycles");
  assert.equal(properties.fill.visible, true);
  const anchors: Coordinate[] = [
    { x: 600, y: 300 },
    { x: 800, y: 300 },
  ];
  const primitives = cyclePrimitives("timeCycles", properties, anchors, PANE);
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["fill:0", "fill:1", "fill:2", "arc:0", "arc:1", "arc:2"]
  );
  const fill = primitives[0];
  const arc = primitives[3];
  assert.ok(fill?.kind === "polygon" && arc?.kind === "polyline");
  assert.equal(fill.events, false);
  assert.equal(arc.events, true);
  assert.deepEqual(fill.points, arc.points);
  assert.deepEqual(fill.fill, properties.fill);
  assert.deepEqual(arc.stroke, properties.stroke);

  const unfilled = cyclePrimitives(
    "timeCycles",
    { ...properties, fill: { ...properties.fill, visible: false } },
    anchors,
    PANE
  );
  assert.deepEqual(kindsOf(unfilled), ["polyline", "polyline", "polyline"]);
});

// ---------------------------------------------------------------------------------------------
// Sine line
// ---------------------------------------------------------------------------------------------

test("a sine line passes both anchors, half a period apart, across the whole pane", () => {
  const a = { x: 100, y: 300 };
  const b = { x: 160, y: 200 };
  const points = sineLinePoints(a, b, PANE.width);
  const at = (x: number) =>
    points.find((point) => Math.abs(point.x - x) < 1e-9);
  close(at(100)?.y, 300, "through A");
  close(at(160)?.y, 200, "through B");
  close(at(220)?.y, 300, "a period after A");
  close(at(280)?.y, 200, "a period after B");
  close(at(130)?.y, 250, "the middle between them");
  close(at(40)?.y, 200, "half a period before A");
  close(points[0]?.x, 0, "from the pane's left");
  close(points[points.length - 1]?.x, 1000, "to the pane's right");
  points.forEach(({ y }) => assert.ok(y >= 200 - 1e-9 && y <= 300 + 1e-9));
});

test("a sine line whose second anchor is left of the first keeps both anchors on it", () => {
  const a = { x: 500, y: 100 };
  const b = { x: 420, y: 260 };
  const points = sineLinePoints(a, b, PANE.width);
  const at = (x: number) =>
    points.find((point) => Math.abs(point.x - x) < 1e-9);
  close(at(500)?.y, 100, "through A");
  close(at(420)?.y, 260, "through B");
  close(at(580)?.y, 260, "the next trough after A");
});

test("a sine line without a half period is the segment between its anchors", () => {
  const a = { x: 100, y: 300 };
  const b = { x: 100.5, y: 200 };
  assert.deepEqual(sineLinePoints(a, b, PANE.width), [a, b]);
  const primitives = cyclePrimitives(
    "sineLine",
    DRAWING_DEFAULTS.cycle("sineLine"),
    [a, b],
    PANE
  );
  assert.deepEqual(kindsOf(primitives), ["polyline"]);
  assert.equal(primitives[0]?.key, "wave");
});

// ---------------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------------

const ANCHORS = [
  { timestamp: T0, value: 100 },
  { timestamp: T0 + 20 * MINUTE, value: 120 },
];

function cycleDrawing(tool: CycleTool, properties: CycleProperties): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    ANCHORS
  );
  assert.ok(created, `a ${tool} is created`);
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "its properties decode");
  return edited;
}

test("every cycle tool is stored and read back with its line and background", () => {
  const drawings = CYCLE_TOOLS.map((tool) =>
    cycleDrawing(tool, {
      stroke: { color: paletteColor("#a855f7"), width: 1, style: "dashed" },
      fill: { visible: true, color: paletteColor("#a855f7", 0.3) },
    })
  );
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
});

test("a stored cycle with the wrong points, no properties or a bad colour is dropped; missing fields take the tool's defaults", () => {
  CYCLE_TOOLS.forEach((tool) => {
    const defaults = DRAWING_DEFAULTS.cycle(tool);
    const drawing = cycleDrawing(tool, defaults);
    const document = JSON.stringify({
      schemaVersion: 2,
      drawings: [
        { ...drawing, id: "one-point", points: drawing.points.slice(0, 1) },
        { ...drawing, id: "no-properties", properties: null },
        {
          ...drawing,
          id: "three-points",
          points: [...drawing.points, { timestamp: T0, value: 1 }],
        },
        {
          ...drawing,
          id: "bad-colour",
          properties: {
            ...defaults,
            fill: {
              ...defaults.fill,
              color: { kind: "theme", token: "nope", opacity: 1 },
            },
          },
        },
        {
          ...drawing,
          id: "partial",
          properties: { stroke: { ...defaults.stroke, width: 3 } },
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
      stroke: { ...defaults.stroke, width: 3 },
    });
  });
  // Time cycles draw their background by default; the other cycles do not.
  assert.deepEqual(
    CYCLE_TOOLS.map((tool) => DRAWING_DEFAULTS.cycle(tool).fill.visible),
    [false, true, false]
  );
});
