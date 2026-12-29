import assert from "node:assert/strict";
import { test } from "node:test";

import type { Coordinate } from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import { brushPrimitives, smoothedStroke, strokePoints } from "./brushes";

function keysOf(primitives: readonly DrawingPrimitive[]): string[] {
  return primitives.map(({ key }) => key);
}

function close(actual: number | undefined, expected: number, message = "") {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-9,
    `${message} ${String(actual)} is not ${expected}`
  );
}

/** A zigzag stroke: x steps by 10, y swings between 0 and 20. */
function zigzag(count: number): Coordinate[] {
  return Array.from({ length: count }, (_, index) => ({
    x: index * 10,
    y: index % 2 === 0 ? 0 : 20,
  }));
}

function swing(points: readonly Coordinate[]): number {
  const inner = points.slice(3, -3).map(({ y }) => y);
  return Math.max(...inner) - Math.min(...inner);
}

test("a pointer that stood still adds no point to the stroke", () => {
  assert.deepEqual(
    strokePoints([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 3, y: 1 },
      { x: 3, y: 1 },
      { x: 0, y: 0 },
    ]),
    [
      { x: 0, y: 0 },
      { x: 3, y: 1 },
      { x: 0, y: 0 },
    ]
  );
});

test("smoothing evens the stroke and keeps both ends where they were drawn", () => {
  const raw = zigzag(21);
  const smooth = smoothedStroke(raw, 5);
  assert.equal(smooth.length, raw.length);
  assert.deepEqual(smooth[0], raw[0]);
  assert.deepEqual(smooth[20], raw[20]);
  assert.ok(swing(smooth) < swing(raw) / 4);
  // Near an end the mean takes as many points on both sides: the second point uses one each.
  close(smooth[1]?.y, (0 + 20 + 0) / 3);
  close(smooth[1]?.x, 10);
  // More smoothing evens it more; none keeps it as drawn.
  assert.ok(swing(smoothedStroke(raw, 8)) < swing(smoothedStroke(raw, 2)));
  assert.deepEqual(smoothedStroke(raw, 0), raw);
});

test("a brush draws its smoothed stroke; its background and arrow ends when asked", () => {
  const defaults = DRAWING_DEFAULTS.brush("brush");
  const points = zigzag(12);
  const plain = brushPrimitives("brush", defaults, points);
  assert.deepEqual(keysOf(plain), ["stroke"]);
  const stroke = plain[0];
  assert.ok(stroke?.kind === "polyline");
  assert.deepEqual(stroke.points, smoothedStroke(points, defaults.smooth));
  const full = brushPrimitives(
    "brush",
    {
      ...defaults,
      fill: { ...defaults.fill, visible: true },
      leftEnd: "arrow",
      rightEnd: "arrow",
    },
    points
  );
  assert.deepEqual(keysOf(full), ["fill", "stroke", "end:left", "end:right"]);
  const right = full.find(({ key }) => key === "end:right");
  assert.ok(right?.kind === "polyline");
  // The arrow's tip is the stroke's last point.
  assert.deepEqual(right.points[1], points[points.length - 1]);
});

test("a highlighter draws its wide stroke only; a stroke of one point draws nothing", () => {
  const defaults = DRAWING_DEFAULTS.brush("highlighter");
  const drawn = brushPrimitives(
    "highlighter",
    {
      ...defaults,
      fill: { ...defaults.fill, visible: true },
      rightEnd: "arrow",
    },
    zigzag(6)
  );
  assert.deepEqual(keysOf(drawn), ["stroke"]);
  const stroke = drawn[0];
  assert.ok(stroke?.kind === "polyline");
  assert.equal(stroke.stroke.width, defaults.stroke.width);
  assert.deepEqual(
    brushPrimitives("brush", DRAWING_DEFAULTS.brush("brush"), [
      { x: 1, y: 1 },
      { x: 1, y: 1 },
    ]),
    []
  );
});
