import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { paletteColor } from "../../display/chartColor";
import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { GlyphProperties } from "../types";
import { HIT_FILL } from "./annotations";
import {
  emojiPrimitives,
  glyphAfterHandleDrag,
  glyphCorners,
  glyphFrame,
  glyphHandles,
  GLYPH_ROTATION_HANDLE_OFFSET,
  iconPrimitives,
} from "./icons";

const AT: Coordinate = { x: 100, y: 80 };

function glyph(patch: Partial<GlyphProperties>): GlyphProperties {
  return { ...DRAWING_DEFAULTS.glyph("emoji"), ...patch };
}

function closePoints(
  actual: readonly Coordinate[],
  expected: readonly Coordinate[]
): void {
  assert.equal(actual.length, expected.length);
  expected.forEach((point, index) => {
    const got = actual[index];
    assert.ok(
      got !== undefined &&
        Math.abs(got.x - point.x) < 1e-9 &&
        Math.abs(got.y - point.y) < 1e-9,
      `corner ${index}: ${JSON.stringify(got)}`
    );
  });
}

test("a glyph is a square of its size centred on its point, turned by its angle in degrees", () => {
  const upright = glyphFrame(AT, glyph({ size: 40, angle: 0 }));
  assert.deepEqual(upright, { center: AT, size: 40, angle: 0 });
  closePoints(glyphCorners(upright), [
    { x: 80, y: 60 },
    { x: 120, y: 60 },
    { x: 120, y: 100 },
    { x: 80, y: 100 },
  ]);
  // A quarter turn clockwise: the top left corner goes to the top right.
  const quarter = glyphFrame(AT, glyph({ size: 40, angle: 90 }));
  assert.equal(quarter.angle, Math.PI / 2);
  closePoints(glyphCorners(quarter), [
    { x: 120, y: 60 },
    { x: 120, y: 100 },
    { x: 80, y: 100 },
    { x: 80, y: 60 },
  ]);
  // An eighth turn: a diamond whose corners are half a diagonal from the centre.
  const half = 20 * Math.SQRT2;
  closePoints(glyphCorners(glyphFrame(AT, glyph({ size: 40, angle: 45 }))), [
    { x: 100, y: 80 - half },
    { x: 100 + half, y: 80 },
    { x: 100, y: 80 + half },
    { x: 100 - half, y: 80 },
  ]);
});

test("an emoji is its glyph as text of its size, turned with its square", () => {
  const properties = glyph({ glyph: "🚀", size: 60, angle: 30 });
  const [hit, emoji] = emojiPrimitives(properties, AT);
  assert.equal(hit?.kind, "polygon");
  assert.equal(hit?.kind === "polygon" && hit.fill, HIT_FILL);
  assert.equal(hit?.events, true);
  closePoints(
    hit?.kind === "polygon" ? hit.points : [],
    glyphCorners(glyphFrame(AT, properties))
  );
  assert.equal(emoji?.kind, "rotated_text");
  if (emoji?.kind === "rotated_text") {
    assert.equal(emoji.text, "🚀");
    assert.deepEqual(emoji.at, AT);
    assert.equal(emoji.angle, Math.PI / 6);
    assert.equal(emoji.style.size, 60);
    assert.equal(emoji.align, "center");
    assert.equal(emoji.baseline, "middle");
  }
});

test("an icon draws its picture in its square at its colour's opacity once it has one", () => {
  const properties = glyph({
    glyph: "star",
    size: 32,
    angle: 90,
    color: paletteColor("#ff0000", 0.5),
  });
  assert.deepEqual(
    iconPrimitives(properties, AT, null).map(({ key }) => key),
    ["glyph"]
  );
  const [, icon] = iconPrimitives(properties, AT, "data:image/svg+xml,x");
  assert.equal(icon?.kind, "rotated_image");
  if (icon?.kind === "rotated_image") {
    assert.deepEqual(icon.frame, {
      center: AT,
      size: 32,
      angle: Math.PI / 2,
    });
    assert.equal(icon.source, "data:image/svg+xml,x");
    assert.equal(icon.opacity, 0.5);
  }
});

test("a glyph's size handle sits on its bottom right corner, its rotation handle above its top, turned with it", () => {
  const reach = 20 + GLYPH_ROTATION_HANDLE_OFFSET;
  const upright = glyphHandles(glyphFrame(AT, glyph({ size: 40, angle: 0 })));
  assert.deepEqual(
    upright.map(({ name }) => name),
    ["size", "rotation"]
  );
  closePoints(
    upright.map(({ at }) => at),
    [
      { x: 120, y: 100 },
      { x: 100, y: 80 - reach },
    ]
  );
  // A quarter turn clockwise: the rotation handle goes to the right.
  const quarter = glyphHandles(glyphFrame(AT, glyph({ size: 40, angle: 90 })));
  closePoints(
    quarter.map(({ at }) => at),
    [
      { x: 80, y: 100 },
      { x: 100 + reach, y: 80 },
    ]
  );
});

test("dragging the size handle puts the corner at the pointer; the rotation handle turns the glyph towards it", () => {
  const upright = glyph({ size: 40, angle: 0 });
  // The corner 30 px right and 20 px below the centre: a 50 px square (whole pixels).
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "size", { x: 130.2, y: 100 }).size,
    50
  );
  // Past the centre the square keeps its smallest size.
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "size", { x: 60, y: 50 }).size,
    1
  );
  // A turned square measures the pointer in its own axes.
  const turned = glyph({ size: 40, angle: 90 });
  assert.equal(
    glyphAfterHandleDrag(turned, AT, "size", { x: 75, y: 105 }).size,
    50
  );
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "rotation", { x: 130, y: 80 }).angle,
    90
  );
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "rotation", { x: 100, y: 120 }).angle,
    180
  );
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "rotation", { x: 70, y: 50 }).angle,
    -45
  );
  // On the point the angle stays; the other properties always do.
  const kept = glyphAfterHandleDrag(turned, AT, "rotation", AT);
  assert.deepEqual(kept, turned);
  assert.equal(
    glyphAfterHandleDrag(upright, AT, "rotation", { x: 130, y: 80 }).size,
    40
  );
});
