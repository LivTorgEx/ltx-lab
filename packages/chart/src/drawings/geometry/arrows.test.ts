import assert from "node:assert/strict";
import { test } from "node:test";

import type { Coordinate } from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { ArrowMarkProperties } from "../types";
import {
  ARROW_PROPORTIONS,
  ARROW_TEXT_GAP,
  arrowMarkerPrimitives,
  arrowMarkPrimitives,
  arrowPolygon,
  tailTextPlacement,
} from "./arrows";
import type { TrendPrimitive } from "./lines";

function close(actual: number | undefined, expected: number, message = "") {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-9,
    `${message} ${String(actual)} is not ${expected}`
  );
}

function withText(
  properties: ArrowMarkProperties,
  content: string
): ArrowMarkProperties {
  return { ...properties, text: { ...properties.text, content } };
}

function polygonOf(
  primitives: readonly TrendPrimitive[]
): readonly Coordinate[] {
  const arrow = primitives.find(({ key }) => key === "arrow");
  assert.ok(arrow?.kind === "polygon");
  return arrow.points;
}

test("the arrow's tip is its head point; its shaft starts at the tail", () => {
  const size = 24;
  const polygon = arrowPolygon({ x: 0, y: 100 }, { x: 100, y: 100 }, size);
  assert.ok(polygon);
  const tip = polygon[3];
  assert.deepEqual(tip, { x: 100, y: 100 });
  const ys = polygon.map(({ y }) => y);
  // As wide as the size at the head, the shaft narrower, centred on the line.
  close(
    Math.max(...ys) - Math.min(...ys),
    2 * size * ARROW_PROPORTIONS.headHalfWidth
  );
  close(
    Math.abs((polygon[0]?.y ?? 0) - 100),
    size * ARROW_PROPORTIONS.shaftHalfWidth
  );
  close(polygon[0]?.x, 0);
  // The head starts its length before the tip.
  close(polygon[2]?.x, 100 - size * ARROW_PROPORTIONS.headLength);
  // A head longer than the arrow is cut to it; one point draws none.
  const short = arrowPolygon({ x: 0, y: 0 }, { x: 4, y: 0 }, size);
  assert.ok(short);
  close(short[2]?.x, 0);
  assert.equal(arrowPolygon({ x: 1, y: 1 }, { x: 1, y: 1 }, size), null);
});

test("an arrow's text sits behind its tail, away from the head", () => {
  const right = tailTextPlacement({ x: 50, y: 50 }, { x: 150, y: 60 });
  assert.equal(right.align, "right");
  assert.equal(right.baseline, "middle");
  assert.ok(right.at.x < 50);
  const up = tailTextPlacement({ x: 50, y: 50 }, { x: 55, y: 0 });
  assert.equal(up.align, "center");
  assert.equal(up.baseline, "top");
  assert.ok(up.at.y > 50);
  const left = tailTextPlacement({ x: 50, y: 50 }, { x: 0, y: 50 });
  assert.deepEqual(left, {
    at: { x: 50 + ARROW_TEXT_GAP, y: 50 },
    align: "left",
    baseline: "middle",
  });
});

test("an arrow marker draws its filled arrow in its colour, then its text", () => {
  const properties = withText(DRAWING_DEFAULTS.arrowMark("arrowMarker"), "Buy");
  const primitives = arrowMarkerPrimitives(
    properties,
    { x: 0, y: 100 },
    { x: 100, y: 0 }
  );
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["arrow", "text"]
  );
  const arrow = primitives[0];
  assert.ok(arrow?.kind === "polygon");
  assert.deepEqual(arrow.fill, { visible: true, color: properties.color });
  const text = primitives[1];
  assert.ok(text?.kind === "rotated_text");
  assert.equal(text.text, "Buy");
  assert.equal(text.style, properties.text.style);
  // Without text, only the arrow.
  assert.deepEqual(
    arrowMarkerPrimitives(
      DRAWING_DEFAULTS.arrowMark("arrowMarker"),
      { x: 0, y: 100 },
      { x: 100, y: 0 }
    ).map(({ key }) => key),
    ["arrow"]
  );
});

test("an arrow mark up points up at its point from below, its text under it", () => {
  const properties = withText(DRAWING_DEFAULTS.arrowMark("arrowMarkUp"), "Low");
  const at = { x: 200, y: 150 };
  const primitives = arrowMarkPrimitives("arrowMarkUp", properties, at);
  const polygon = polygonOf(primitives);
  assert.deepEqual(polygon[3], at);
  assert.ok(polygon.every(({ y }) => y >= at.y));
  close(
    Math.max(...polygon.map(({ y }) => y)),
    at.y + properties.size * ARROW_PROPORTIONS.length
  );
  const text = primitives.find(({ key }) => key === "text");
  assert.ok(text?.kind === "rotated_text");
  assert.equal(text.baseline, "top");
  close(text.at.y, at.y + properties.size + ARROW_TEXT_GAP);
});

test("an arrow mark down points down at its point from above, its text over it", () => {
  const properties = withText(
    DRAWING_DEFAULTS.arrowMark("arrowMarkDown"),
    "High"
  );
  const at = { x: 200, y: 150 };
  const primitives = arrowMarkPrimitives("arrowMarkDown", properties, at);
  const polygon = polygonOf(primitives);
  assert.deepEqual(polygon[3], at);
  assert.ok(polygon.every(({ y }) => y <= at.y));
  const text = primitives.find(({ key }) => key === "text");
  assert.ok(text?.kind === "rotated_text");
  assert.equal(text.baseline, "bottom");
  close(text.at.y, at.y - properties.size - ARROW_TEXT_GAP);
  // A bigger size draws a bigger arrow.
  const big = polygonOf(
    arrowMarkPrimitives("arrowMarkDown", { ...properties, size: 48 }, at)
  );
  assert.ok(
    Math.min(...big.map(({ y }) => y)) < Math.min(...polygon.map(({ y }) => y))
  );
});
