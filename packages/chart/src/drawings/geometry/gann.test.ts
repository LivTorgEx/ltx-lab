import assert from "node:assert/strict";
import { test } from "node:test";

import { gannDefaults } from "../drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import type { DrawingPrimitive } from "../figures";
import { newDrawing, newDrawingBase } from "../serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldValue,
} from "../settings/fieldTypes";
import { GANN_FIELD_TABLES } from "../settings/gannFields";
import type { GannProperties, GannTool } from "../types";
import type { LevelToolFrame } from "./fibonacci";
import {
  GANN_TOOL_FEATURES,
  gannBoxArcPoints,
  gannBoxFanEnd,
  gannFanDirection,
  gannPrimitives,
  gannSquareFixedCorner,
  ratioText,
} from "./gann";

const WIDTH = 1000;
const HEIGHT = 500;

/** A linear pane: price 0 at the bottom, one pixel per price unit. */
const linearY = (value: number) => HEIGHT - value;

function frame(
  points: readonly { x: number; value: number }[],
  valueToY: (value: number) => number = linearY
): LevelToolFrame {
  return {
    coordinates: points.map(({ x, value }) => ({ x, y: valueToY(value) })),
    values: points.map(({ value }) => value),
    width: WIDTH,
    height: HEIGHT,
    valueToY,
    logScale: false,
    barSpace: null,
    formatPrice: (price) => price.toFixed(2),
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

function countOf(primitives: readonly DrawingPrimitive[], kind: string) {
  return primitives.filter((primitive) => primitive.kind === kind).length;
}

function priceIndex(properties: GannProperties, coeff: number): number {
  return properties.priceLevels.findIndex((level) => level.coeff === coeff);
}

function ratioIndex(
  levels: GannProperties["fanLevels"],
  coeff1: number,
  coeff2: number
): number {
  return levels.findIndex(
    (level) => level.coeff1 === coeff1 && level.coeff2 === coeff2
  );
}

// --- Gann fan -----------------------------------------------------------------------------------

test("Gann fan slopes are the 1x1 slope of A-B times coeff2 / coeff1", () => {
  const properties = gannDefaults("gannFan");
  // B is 100 bars right and 100 up: the 1x1 line rises one pixel per pixel.
  const primitives = gannPrimitives(
    "gannFan",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 200, value: 200 },
    ])
  );
  const rays = segments(primitives, "gann:fan:");
  assert.equal(rays.length, 9);
  properties.fanLevels.forEach(({ coeff1, coeff2 }, index) => {
    const ray = segmentAt(primitives, `gann:fan:${index}`);
    assert.ok(ray !== undefined);
    assert.deepEqual(ray.from, { x: 100, y: linearY(100) });
    close(
      (ray.to.y - ray.from.y) / (ray.to.x - ray.from.x),
      -coeff2 / coeff1,
      1e-9
    );
  });
  assert.deepEqual(gannFanDirection({ x: 0, y: 0 }, { x: 10, y: -20 }, 2, 1), {
    x: 20,
    y: -20,
  });
  // A wedge between each pair of neighbouring rays, and a ratio label per ray.
  assert.equal(countOf(primitives, "polygon"), 8);
  assert.deepEqual(
    primitives.flatMap((primitive) =>
      primitive.kind === "text" ? [primitive.text] : []
    ),
    properties.fanLevels.map(ratioText)
  );
  assert.equal(ratioText({ coeff1: 1, coeff2: 8 }), "1/8");
});

// --- Gann box -----------------------------------------------------------------------------------

test("Gann box price levels are placed in value space, time levels between the times", () => {
  const properties = gannDefaults("gannBox");
  const logY = (value: number) => HEIGHT - 100 * Math.log(value);
  const primitives = gannPrimitives(
    "gannBox",
    properties,
    frame(
      [
        { x: 100, value: 100 },
        { x: 300, value: 400 },
      ],
      logY
    )
  );
  const half = segmentAt(
    primitives,
    `gann:price:${priceIndex(properties, 0.5)}`
  );
  assert.ok(half !== undefined);
  close(half.from.y, logY(250));
  assert.equal(half.from.x, 100);
  assert.equal(half.to.x, 300);

  const time = segmentAt(
    primitives,
    `gann:time:${priceIndex(properties, 0.25)}`
  );
  assert.ok(time !== undefined);
  assert.equal(time.from.x, 150);
  close(time.from.y, logY(400));
  close(time.to.y, logY(100));
  // Price and time bands, no diagonals by default, a label per level.
  assert.equal(countOf(primitives, "polygon"), 12);
  assert.equal(segments(primitives, "gann:angle:").length, 0);
  assert.equal(countOf(primitives, "text"), 14);
});

test("Reverse measures a Gann box from B; Angles draws its diagonals", () => {
  const properties: GannProperties = {
    ...gannDefaults("gannBox"),
    reverse: true,
    showAngles: true,
  };
  const primitives = gannPrimitives(
    "gannBox",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 300, value: 400 },
    ])
  );
  const quarter = priceIndex(properties, 0.25);
  assert.equal(
    segmentAt(primitives, `gann:price:${quarter}`)?.from.y,
    linearY(325)
  );
  assert.equal(segmentAt(primitives, `gann:time:${quarter}`)?.from.x, 250);
  assert.equal(segments(primitives, "gann:angle:").length, 2);
});

// --- Gann squares -------------------------------------------------------------------------------

test("the fixed Gann square is square on the screen in B's quadrant, B on its innermost arc", () => {
  // B is 50 px from A, so the side is 5 arc units of 50 px.
  assert.deepEqual(gannSquareFixedCorner({ x: 0, y: 0 }, { x: 30, y: -40 }), {
    x: 250,
    y: -250,
  });
  assert.deepEqual(gannSquareFixedCorner({ x: 0, y: 0 }, { x: -60, y: 80 }), {
    x: -500,
    y: 500,
  });

  const properties = gannDefaults("gannSquareFixed");
  // B is 30 bars right and 40 up: 50 px from A at (100, 400).
  const primitives = gannPrimitives(
    "gannSquareFixed",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 130, value: 140 },
    ])
  );
  const bottom = segmentAt(
    primitives,
    `gann:price:${priceIndex(properties, 0)}`
  );
  const top = segmentAt(primitives, `gann:price:${priceIndex(properties, 1)}`);
  assert.ok(bottom !== undefined && top !== undefined);
  const width = bottom.to.x - bottom.from.x;
  assert.equal(width, 250);
  assert.equal(bottom.from.y - top.from.y, 250);
  // The 1x1 fan is the square's diagonal.
  const diagonal = segmentAt(
    primitives,
    `gann:fan:${ratioIndex(properties.fanLevels, 1, 1)}`
  );
  assert.deepEqual(diagonal?.to, { x: 350, y: linearY(100) - 250 });
});

test("the fixed Gann square's B stays on its innermost arc when the price scale changes", () => {
  const defaults = gannDefaults("gannSquareFixed");
  const properties: GannProperties = {
    ...defaults,
    arcs: defaults.arcs.map((arc) => ({ ...arc, visible: true })),
  };
  const points = [
    { x: 100, value: 100 },
    { x: 130, value: 140 },
  ];
  const innermost = `gann:arc:${ratioIndex(properties.arcs, 1, 0)}`;
  // One and two pixels per price unit: B moves on the screen, the square follows it.
  [linearY, (value: number) => HEIGHT - 2 * value].forEach((valueToY) => {
    const drawn = frame(points, valueToY);
    const [a, b] = drawn.coordinates;
    assert.ok(a !== undefined && b !== undefined);
    const arc = polylines(
      gannPrimitives("gannSquareFixed", properties, drawn),
      "gann:arc:"
    ).find(({ key }) => key === innermost);
    assert.ok(arc !== undefined && arc.points.length > 1);
    // The 1x0 arc is the quarter circle through B's distance, on B's side of A.
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    arc.points.forEach(({ x, y }) => {
      close(Math.hypot(x - a.x, y - a.y), distance, 1e-6);
      assert.ok(x >= a.x - 1e-9 && y <= a.y + 1e-9);
    });
  });
});

test("Gann square fans end on the box edges", () => {
  const box = { origin: { x: 100, y: 400 }, far: { x: 300, y: 200 } };
  assert.deepEqual(gannBoxFanEnd(box, 1, 1), { x: 300, y: 200 });
  assert.deepEqual(gannBoxFanEnd(box, 1, 2), { x: 200, y: 200 });
  assert.deepEqual(gannBoxFanEnd(box, 2, 1), { x: 300, y: 300 });
  assert.equal(gannBoxFanEnd(box, 0, 0), null);

  const properties = gannDefaults("gannSquare");
  const primitives = gannPrimitives(
    "gannSquare",
    properties,
    frame([
      { x: 100, value: 100 },
      { x: 300, value: 300 },
    ])
  );
  assert.equal(segments(primitives, "gann:fan:").length, 9);
  assert.deepEqual(
    segmentAt(primitives, `gann:fan:${ratioIndex(properties.fanLevels, 1, 2)}`)
      ?.to,
    { x: 200, y: 200 }
  );
});

test("Gann square arcs are hidden by default and drawn inside the box when shown", () => {
  const properties = gannDefaults("gannSquare");
  const points = frame([
    { x: 100, value: 100 },
    { x: 300, value: 300 },
  ]);
  assert.equal(
    polylines(gannPrimitives("gannSquare", properties, points), "gann:arc:")
      .length,
    0
  );

  const shown: GannProperties = {
    ...properties,
    arcs: properties.arcs.map((arc) => ({ ...arc, visible: true })),
  };
  const arcs = polylines(
    gannPrimitives("gannSquare", shown, points),
    "gann:arc:"
  );
  assert.ok(arcs.length > 0);
  arcs.forEach(({ points: arc }) =>
    arc.forEach(({ x, y }) => {
      assert.ok(x >= 100 - 1e-9 && x <= 300 + 1e-9);
      assert.ok(y >= 200 - 1e-9 && y <= 400 + 1e-9);
    })
  );

  // 5x0 is the quarter circle through the box's two other corners.
  const box = { origin: { x: 100, y: 400 }, far: { x: 300, y: 200 } };
  const quarter = gannBoxArcPoints(box, 5, 0);
  close(quarter[0]?.x, 300);
  close(quarter[0]?.y, 400);
  close(quarter[quarter.length - 1]?.x, 100);
  close(quarter[quarter.length - 1]?.y, 200);
  // 5x1 reaches just past the corners: only its middle is drawn.
  const partial = gannBoxArcPoints(box, 5, 1);
  assert.ok(partial.length > 0 && (partial[0]?.y ?? 400) < 400);
});

// --- Settings fields ----------------------------------------------------------------------------

function drawingOf(tool: GannTool) {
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

test("every Settings field and toolbar control of a Gann tool edits its properties", () => {
  Object.values(GANN_TOOL_FEATURES).forEach(({ tool }) => {
    const drawing = drawingOf(tool);
    assert.ok(drawing !== null, tool);
    const values = drawingFieldValues(drawing);
    const table = GANN_FIELD_TABLES[tool];
    const paths = [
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
    paths.forEach((path) =>
      assert.notEqual(
        fieldValue(values, path),
        undefined,
        `${tool} ${path.join(".")}`
      )
    );
  });
});

test("Labels switched off in the Settings dialog leave the Gann fan without labels", () => {
  const drawing = drawingOf("gannFan");
  assert.ok(drawing?.tool === "gannFan");
  const field = GANN_FIELD_TABLES.gannFan.style.find(
    ({ label }) => label === "Labels"
  );
  assert.ok(field !== undefined);
  const edited = drawingWithValue(drawing, field.path, false);
  assert.ok(edited?.tool === "gannFan");
  const points = frame([
    { x: 100, value: 100 },
    { x: 200, value: 200 },
  ]);

  assert.equal(
    countOf(gannPrimitives("gannFan", drawing.properties, points), "text"),
    9
  );
  assert.equal(
    countOf(gannPrimitives("gannFan", edited.properties, points), "text"),
    0
  );
});
