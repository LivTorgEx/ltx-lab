import assert from "node:assert/strict";
import { test } from "node:test";

import { distanceToSegment, erasedPieces, partiallyErasable } from "./eraser";

/** A horizontal stroke of five vertices, 10 px apart, at y 100. */
const STROKE = [0, 10, 20, 30, 40].map((x) => ({ x, y: 100 }));

test("Ctrl+Eraser erases strokes in part; other tools only whole", () => {
  assert.equal(partiallyErasable("brush"), true);
  assert.equal(partiallyErasable("highlighter"), true);
  assert.equal(partiallyErasable("path"), true);
  assert.equal(partiallyErasable("polyline"), true);
  assert.equal(partiallyErasable("trendLine"), false);
  assert.equal(partiallyErasable("rectangle"), false);
});

test("the distance to a segment is measured to its nearest point", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };
  assert.equal(distanceToSegment({ x: 5, y: 3 }, a, b), 3);
  assert.equal(distanceToSegment({ x: 13, y: 4 }, a, b), 5);
  assert.equal(distanceToSegment({ x: 3, y: 4 }, a, a), 5);
});

test("erasing a segment splits the stroke there", () => {
  assert.deepEqual(erasedPieces(STROKE, { x: 25, y: 102 }, 4), [
    [0, 1, 2],
    [3, 4],
  ]);
});

test("erasing a vertex removes it and its two segments", () => {
  assert.deepEqual(erasedPieces(STROKE, { x: 20, y: 100 }, 3), [
    [0, 1],
    [3, 4],
  ]);
});

test("a piece of one vertex is dropped; nothing touched gives null", () => {
  // The first segment is cut: vertex 0 alone is no stroke.
  assert.deepEqual(erasedPieces(STROKE, { x: 5, y: 100 }, 3), [[1, 2, 3, 4]]);
  assert.equal(erasedPieces(STROKE, { x: 20, y: 150 }, 8), null);
  // An eraser over the whole stroke leaves nothing.
  assert.deepEqual(erasedPieces(STROKE, { x: 20, y: 100 }, 30), []);
});
