import assert from "node:assert/strict";
import { test } from "node:test";

import type { Coordinate } from "klinecharts";

import { circleThirdPoint } from "../constraints";
import { DRAWING_DEFAULTS } from "../drawingDefaults";
import { pointsAfterHandleDrag } from "../handles";
import type { ShapeProperties } from "../types";
import type { TrendPrimitive } from "./lines";
import {
  arcPointsThrough,
  boxText,
  circleThrough,
  closesOnFirstVertex,
  cubicBezierPoints,
  ellipseBounds,
  ellipseFrame,
  ellipsePoints,
  openVertices,
  pathPrimitives,
  polylineVertices,
  quadraticBezierPoints,
  rectangleEdges,
  rectangleHandles,
  rectanglePrimitives,
  rotatedRectangleCorners,
  rotatedRectangleHandles,
  SHAPE_TEXT_PADDING,
  shapePrimitives,
} from "./shapes";

const PANE = { width: 800, height: 400 };

function close(actual: number | undefined, expected: number, message = "") {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-6,
    `${message} ${String(actual)} is not ${expected}`
  );
}

function closePoint(
  actual: Coordinate | undefined,
  expected: Coordinate,
  message = ""
) {
  close(actual?.x, expected.x, `${message} x`);
  close(actual?.y, expected.y, `${message} y`);
}

function keysOf(primitives: readonly TrendPrimitive[]): string[] {
  return primitives.map(({ key }) => key);
}

function primitive(
  primitives: readonly TrendPrimitive[],
  key: string
): TrendPrimitive {
  const found = primitives.find((entry) => entry.key === key);
  assert.ok(found, `${key} is drawn`);
  return found;
}

function pointsOf(item: TrendPrimitive): readonly Coordinate[] {
  switch (item.kind) {
    case "polyline":
    case "polygon":
      return item.points;
    case "segment":
      return [item.from, item.to];
    default:
      return [];
  }
}

function withText(
  properties: ShapeProperties,
  content: string,
  horzAlign: "left" | "center" | "right",
  vertAlign: "top" | "middle" | "bottom"
): ShapeProperties {
  return {
    ...properties,
    text: { ...properties.text, content, horzAlign, vertAlign },
  };
}

// ---------------------------------------------------------------------------------------------
// Rectangle
// ---------------------------------------------------------------------------------------------

test("a rectangle draws its background, a closed border and its text inside", () => {
  const properties = withText(
    DRAWING_DEFAULTS.shape("rectangle"),
    "Zone",
    "left",
    "top"
  );
  const primitives = rectanglePrimitives(
    properties,
    { x: 300, y: 250 },
    { x: 100, y: 50 },
    PANE
  );
  assert.deepEqual(keysOf(primitives), ["fill", "border", "text"]);
  assert.deepEqual(pointsOf(primitive(primitives, "fill")), [
    { x: 100, y: 50 },
    { x: 300, y: 50 },
    { x: 300, y: 250 },
    { x: 100, y: 250 },
  ]);
  // The border is a closed line, so a rectangle without background is hit on its edges only.
  const border = pointsOf(primitive(primitives, "border"));
  assert.equal(border.length, 5);
  assert.deepEqual(border[0], border[4]);
  const text = primitive(primitives, "text");
  assert.ok(text.kind === "rotated_text");
  assert.deepEqual(text.at, {
    x: 100 + SHAPE_TEXT_PADDING,
    y: 50 + SHAPE_TEXT_PADDING,
  });
  assert.equal(text.angle, 0);
  assert.equal(text.text, "Zone");
});

test("an extended rectangle runs to the pane's edge and has no border on that side", () => {
  const defaults = DRAWING_DEFAULTS.shape("rectangle");
  const right = rectanglePrimitives(
    {
      ...defaults,
      extendRight: true,
      fill: { ...defaults.fill, visible: false },
    },
    { x: 100, y: 50 },
    { x: 300, y: 250 },
    PANE
  );
  assert.deepEqual(keysOf(right), [
    "border:top",
    "border:bottom",
    "border:left",
  ]);
  assert.deepEqual(pointsOf(primitive(right, "border:top")), [
    { x: 100, y: 50 },
    { x: PANE.width, y: 50 },
  ]);
  assert.deepEqual(
    rectangleEdges({ x: 100, y: 50 }, { x: 300, y: 250 }, true, true, PANE),
    { left: 0, right: PANE.width, top: 50, bottom: 250 }
  );
  // A rectangle beyond the pane's right edge still reaches it when it extends left.
  assert.equal(
    rectangleEdges({ x: 900, y: 0 }, { x: 950, y: 10 }, true, false, PANE).left,
    0
  );
});

test("dragging a rectangle's edge handle moves that edge only", () => {
  const a = { x: 100, y: 50 };
  const b = { x: 300, y: 250 };
  const handles = rectangleHandles(a, b);
  assert.deepEqual(handles, [
    { name: "left", at: { x: 100, y: 150 } },
    { name: "right", at: { x: 300, y: 150 } },
    { name: "top", at: { x: 200, y: 50 } },
    { name: "bottom", at: { x: 200, y: 250 } },
  ]);
  const moved = pointsAfterHandleDrag("rectangle", "top", [a, b], {
    x: 260,
    y: 20,
  });
  assert.ok(moved);
  const [first, second] = moved;
  assert.ok(first && second);
  assert.deepEqual(rectangleEdges(first, second, false, false, PANE), {
    left: 100,
    right: 300,
    top: 20,
    bottom: 250,
  });
  // Past the other edge the box flips and keeps its new height.
  const flipped = pointsAfterHandleDrag("rectangle", "left", [a, b], {
    x: 400,
    y: 0,
  });
  assert.ok(flipped);
  const [left, right] = flipped;
  assert.ok(left && right);
  assert.deepEqual(rectangleEdges(left, right, false, false, PANE), {
    left: 300,
    right: 400,
    top: 50,
    bottom: 250,
  });
});

test("a rectangle's text follows its alignment in the box of its corners", () => {
  const box = { left: 0, right: 100, top: 0, bottom: 60 };
  const properties = DRAWING_DEFAULTS.shape("rectangle");
  const at = (
    horzAlign: "left" | "center" | "right",
    vertAlign: "top" | "middle" | "bottom"
  ) =>
    boxText("text", withText(properties, "x", horzAlign, vertAlign).text, box);
  assert.deepEqual(at("center", "middle")?.at, { x: 50, y: 30 });
  assert.deepEqual(at("right", "bottom")?.at, {
    x: 100 - SHAPE_TEXT_PADDING,
    y: 60 - SHAPE_TEXT_PADDING,
  });
  assert.equal(at("right", "bottom")?.baseline, "bottom");
  assert.equal(boxText("text", properties.text, box), null);
});

// ---------------------------------------------------------------------------------------------
// Rotated rectangle
// ---------------------------------------------------------------------------------------------

test("a rotated rectangle lies around its centre line, as wide as the third point says", () => {
  const corners = rotatedRectangleCorners(
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 40, y: 30 }
  );
  assert.ok(corners);
  const [first, second, third, fourth] = corners;
  closePoint(first, { x: 0, y: 30 });
  closePoint(second, { x: 100, y: 30 });
  closePoint(third, { x: 100, y: -30 });
  closePoint(fourth, { x: 0, y: -30 });
  // Turned 45 degrees: every corner is the half width away from the centre line's ends.
  const tilted = rotatedRectangleCorners(
    { x: 0, y: 0 },
    { x: 100, y: 100 },
    { x: 100, y: 0 }
  );
  assert.ok(tilted);
  const half = Math.hypot(50, 50);
  close(Math.hypot(tilted[0]?.x ?? 0, tilted[0]?.y ?? 0), half);
  assert.equal(
    rotatedRectangleCorners({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 0, y: 0 }),
    null
  );
});

test("a rotated rectangle's width handles sit on both long sides and drag the width", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };
  const c = { x: 40, y: 30 };
  const handles = rotatedRectangleHandles(a, b, c);
  assert.equal(handles.length, 2);
  assert.ok(handles.every(({ name }) => name === "width"));
  closePoint(handles[0]?.at, { x: 50, y: 30 });
  closePoint(handles[1]?.at, { x: 50, y: -30 });
  const halfWidth = (points: readonly Coordinate[]) => {
    const [p, q, r] = points;
    assert.ok(p && q && r);
    const corners = rotatedRectangleCorners(p, q, r);
    assert.ok(corners);
    return Math.abs(corners[0]?.y ?? 0);
  };
  // Either handle dragged outward by 20 px widens both sides by 20 px.
  const fromNear = pointsAfterHandleDrag(
    "rotatedRectangle",
    "width",
    [a, b, c],
    {
      x: 50,
      y: 50,
    }
  );
  assert.ok(fromNear);
  close(halfWidth(fromNear), 50);
  const fromFar = pointsAfterHandleDrag(
    "rotatedRectangle",
    "width",
    [a, b, c],
    {
      x: 50,
      y: -50,
    }
  );
  assert.ok(fromFar);
  close(halfWidth(fromFar), 50);
});

test("a rotated rectangle being placed draws its centre line, then the box", () => {
  const properties = DRAWING_DEFAULTS.shape("rotatedRectangle");
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };
  assert.deepEqual(
    keysOf(shapePrimitives("rotatedRectangle", properties, [a, b], PANE)),
    ["line"]
  );
  assert.deepEqual(
    keysOf(
      shapePrimitives(
        "rotatedRectangle",
        properties,
        [a, b, { x: 0, y: 10 }],
        PANE
      )
    ),
    ["fill", "border"]
  );
});

// ---------------------------------------------------------------------------------------------
// Circle and ellipse
// ---------------------------------------------------------------------------------------------

test("a circle goes round its centre through its edge point, its text in the square around it", () => {
  const properties = withText(
    DRAWING_DEFAULTS.shape("circle"),
    "Orbit",
    "center",
    "top"
  );
  const primitives = shapePrimitives(
    "circle",
    properties,
    [
      { x: 200, y: 200 },
      { x: 230, y: 240 },
    ],
    PANE
  );
  assert.deepEqual(keysOf(primitives), ["fill", "border", "text"]);
  const border = primitive(primitives, "border");
  assert.ok(border.kind === "arc");
  assert.equal(border.radius, 50);
  close(border.endAngle - border.startAngle, 2 * Math.PI);
  const text = primitive(primitives, "text");
  assert.ok(text.kind === "rotated_text");
  assert.deepEqual(text.at, { x: 200, y: 150 + SHAPE_TEXT_PADDING });
  // Without a background only the border is drawn (and hit).
  const outlined = shapePrimitives(
    "circle",
    { ...properties, fill: { ...properties.fill, visible: false } },
    [
      { x: 200, y: 200 },
      { x: 230, y: 240 },
    ],
    PANE
  );
  assert.deepEqual(keysOf(outlined), ["border", "text"]);
});

test("an ellipse has the axis as its long diameter and the third point's distance across", () => {
  const frame = ellipseFrame(
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    {
      x: 150,
      y: 140,
    }
  );
  assert.ok(frame);
  closePoint(frame.center, { x: 200, y: 100 });
  close(frame.radiusAlong, 100);
  close(frame.radiusAcross, 40);
  // Every sample lies on the ellipse.
  ellipsePoints(frame).forEach((point) => {
    const x = (point.x - 200) / 100;
    const y = (point.y - 100) / 40;
    close(x * x + y * y, 1, "on the ellipse");
  });
  assert.deepEqual(ellipseBounds(frame), {
    left: 100,
    right: 300,
    top: 60,
    bottom: 140,
  });
});

test("Shift's third point makes the ellipse a circle", () => {
  const a = { x: 50, y: 80 };
  const b = { x: 170, y: 20 };
  const frame = ellipseFrame(a, b, circleThirdPoint(a, b, { x: 0, y: 0 }));
  assert.ok(frame);
  close(frame.radiusAcross, frame.radiusAlong);
  const turned = ellipseFrame(a, b, { x: 0, y: 0 });
  assert.ok(turned);
  const bounds = ellipseBounds(turned);
  // The upright box holds every sample of the turned ellipse.
  ellipsePoints(turned).forEach(({ x, y }) => {
    assert.ok(x >= bounds.left - 1e-6 && x <= bounds.right + 1e-6);
    assert.ok(y >= bounds.top - 1e-6 && y <= bounds.bottom + 1e-6);
  });
});

test("an ellipse being placed draws its axis, then the ellipse and its text", () => {
  const properties = withText(
    DRAWING_DEFAULTS.shape("ellipse"),
    "E",
    "center",
    "middle"
  );
  const a = { x: 100, y: 100 };
  const b = { x: 300, y: 100 };
  assert.deepEqual(
    keysOf(shapePrimitives("ellipse", properties, [a, b], PANE)),
    ["line"]
  );
  const drawn = shapePrimitives(
    "ellipse",
    properties,
    [a, b, { x: 200, y: 160 }],
    PANE
  );
  assert.deepEqual(keysOf(drawn), ["fill", "border", "text"]);
  const text = primitive(drawn, "text");
  assert.ok(text.kind === "rotated_text");
  assert.deepEqual(text.at, { x: 200, y: 100 });
});

// ---------------------------------------------------------------------------------------------
// Triangle
// ---------------------------------------------------------------------------------------------

test("a triangle is the polygon of its three points", () => {
  const properties = DRAWING_DEFAULTS.shape("triangle");
  const points = [
    { x: 0, y: 100 },
    { x: 100, y: 100 },
    { x: 50, y: 0 },
  ];
  const drawn = shapePrimitives("triangle", properties, points, PANE);
  assert.deepEqual(pointsOf(primitive(drawn, "fill")), points);
  assert.deepEqual(pointsOf(primitive(drawn, "border")), [
    ...points,
    { x: 0, y: 100 },
  ]);
  assert.deepEqual(
    keysOf(shapePrimitives("triangle", properties, points.slice(0, 2), PANE)),
    ["line"]
  );
});

// ---------------------------------------------------------------------------------------------
// Arc and curves
// ---------------------------------------------------------------------------------------------

test("an arc passes its start, its bulge and its end, round the circle through them", () => {
  const start = { x: 0, y: 100 };
  const end = { x: 200, y: 100 };
  const above = { x: 100, y: 0 };
  const samples = arcPointsThrough(start, end, above);
  assert.deepEqual(samples[0], start);
  assert.deepEqual(samples[samples.length - 1], end);
  assert.ok(
    samples.some((point) => point.x === above.x && point.y === above.y)
  );
  const circle = circleThrough(start, end, above);
  assert.ok(circle);
  closePoint(circle.center, { x: 100, y: 100 });
  samples.forEach((point) =>
    close(
      Math.hypot(point.x - circle.center.x, point.y - circle.center.y),
      circle.radius,
      "on the circle"
    )
  );
  // It goes the way of the bulge: over the top here, under the chord for a bulge below.
  assert.ok(samples.every(({ y }) => y <= 100 + 1e-6));
  const below = arcPointsThrough(start, end, { x: 100, y: 130 });
  assert.ok(below.every(({ y }) => y >= 100 - 1e-6));
  // A bulge far past a short chord takes the long way round (more than half the circle).
  const from = { x: 0, y: 0 };
  const to = { x: 10, y: 0 };
  const bulge = { x: 5, y: 60 };
  const long = arcPointsThrough(from, to, bulge);
  const round = circleThrough(from, to, bulge);
  assert.ok(round);
  const length = long.reduce((sum, point, index) => {
    const previous = long[index - 1];
    return previous === undefined
      ? sum
      : sum + Math.hypot(point.x - previous.x, point.y - previous.y);
  }, 0);
  assert.ok(length > Math.PI * round.radius);
});

test("points on one line draw the path through them; an arc being placed draws its chord", () => {
  assert.deepEqual(
    arcPointsThrough({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 40, y: 0 }),
    [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 100, y: 0 },
    ]
  );
  assert.equal(
    circleThrough({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }),
    null
  );
  const properties = DRAWING_DEFAULTS.shape("arc");
  assert.deepEqual(
    keysOf(
      shapePrimitives(
        "arc",
        properties,
        [
          { x: 0, y: 0 },
          { x: 9, y: 9 },
        ],
        PANE
      )
    ),
    ["line"]
  );
  assert.deepEqual(
    keysOf(
      shapePrimitives(
        "arc",
        properties,
        [
          { x: 0, y: 100 },
          { x: 200, y: 100 },
          { x: 100, y: 0 },
        ],
        PANE
      )
    ),
    ["fill", "arc"]
  );
});

test("a curve bends toward its control: half way it is between the chord and the control", () => {
  const start = { x: 0, y: 100 };
  const end = { x: 200, y: 100 };
  const control = { x: 100, y: 0 };
  const samples = quadraticBezierPoints(start, control, end);
  assert.deepEqual(samples[0], start);
  assert.deepEqual(samples[samples.length - 1], end);
  // The curve's top is B(1/2) = (start + 2 control + end) / 4 = (100, 50).
  const top = samples.reduce((best, point) =>
    point.y < best.y ? point : best
  );
  close(top.x, 100);
  close(top.y, 50);
  // A curve without a background (its default) draws its line only.
  assert.deepEqual(
    keysOf(
      shapePrimitives(
        "curve",
        DRAWING_DEFAULTS.shape("curve"),
        [start, end, control],
        PANE
      )
    ),
    ["curve"]
  );
});

test("a double curve passes its ends and bends by both controls", () => {
  const start = { x: 0, y: 100 };
  const end = { x: 200, y: 100 };
  const samples = cubicBezierPoints(
    start,
    { x: 50, y: 0 },
    { x: 150, y: 0 },
    end
  );
  assert.deepEqual(samples[0], start);
  assert.deepEqual(samples[samples.length - 1], end);
  // B(1/2) = (start + 3 c1 + 3 c2 + end) / 8 = (100, 25).
  const top = samples.reduce((best, point) =>
    point.y < best.y ? point : best
  );
  close(top.x, 100);
  close(top.y, 25);
  // An S curve: controls on both sides of the chord cross it in the middle.
  const s = cubicBezierPoints(start, { x: 50, y: 0 }, { x: 150, y: 200 }, end);
  assert.ok(s.some(({ y }) => y < 100) && s.some(({ y }) => y > 100));
  // With its first control placed it draws as a curve; the second one bends it again.
  const properties = DRAWING_DEFAULTS.shape("doubleCurve");
  const placing = shapePrimitives(
    "doubleCurve",
    properties,
    [start, end, { x: 100, y: 0 }],
    PANE
  );
  const curve = primitive(placing, "curve");
  assert.ok(pointsOf(curve).length > 3);
});

// ---------------------------------------------------------------------------------------------
// Path and polyline
// ---------------------------------------------------------------------------------------------

test("a double-click's trailing point is not a vertex", () => {
  const vertices = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  assert.deepEqual(openVertices([...vertices, { x: 103, y: 101 }]), vertices);
  assert.deepEqual(openVertices([...vertices, { x: 110, y: 100 }]), [
    ...vertices,
    { x: 110, y: 100 },
  ]);
});

test("a polyline closes on its first vertex", () => {
  const vertices = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  const back = [...vertices, { x: 4, y: 3 }];
  assert.equal(closesOnFirstVertex(back), true);
  assert.deepEqual(polylineVertices(back), vertices);
  // The same with the double-click's trailing point after the closing click.
  assert.deepEqual(polylineVertices([...back, { x: 5, y: 3 }]), vertices);
  // A far last vertex is a corner of its own.
  assert.equal(closesOnFirstVertex([...vertices, { x: 0, y: 100 }]), false);
  // Three points cannot close into a polygon.
  assert.equal(
    closesOnFirstVertex([...vertices.slice(0, 2), { x: 2, y: 2 }]),
    false
  );
  const drawn = pathPrimitives(
    "polyline",
    DRAWING_DEFAULTS.path("polyline"),
    back
  );
  assert.deepEqual(pointsOf(primitive(drawn, "fill")), vertices);
  assert.deepEqual(pointsOf(primitive(drawn, "border")), [
    ...vertices,
    { x: 0, y: 0 },
  ]);
});

test("a polyline of two vertices draws their line", () => {
  const drawn = pathPrimitives("polyline", DRAWING_DEFAULTS.path("polyline"), [
    { x: 0, y: 0 },
    { x: 50, y: 50 },
  ]);
  assert.deepEqual(keysOf(drawn), ["border"]);
});

test("a path is an open line with an arrow at its end", () => {
  const properties = DRAWING_DEFAULTS.path("path");
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 101, y: 102 },
  ];
  const drawn = pathPrimitives("path", properties, points);
  assert.deepEqual(keysOf(drawn), ["path", "end:right"]);
  assert.deepEqual(pointsOf(primitive(drawn, "path")), points.slice(0, 3));
  // The arrow points down the last segment, its tip on the last vertex.
  const head = pointsOf(primitive(drawn, "end:right"));
  assert.deepEqual(head[1], { x: 100, y: 100 });
  assert.ok((head[0]?.y ?? 200) < 100 && (head[2]?.y ?? 200) < 100);
  const both = pathPrimitives(
    "path",
    { ...properties, leftEnd: "arrow", rightEnd: "normal" },
    points
  );
  assert.deepEqual(keysOf(both), ["path", "end:left"]);
  assert.deepEqual(pathPrimitives("path", properties, [{ x: 1, y: 1 }]), []);
});
