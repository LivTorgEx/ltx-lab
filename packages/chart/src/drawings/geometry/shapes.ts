import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import { drawingHandles, handlePosition, type PlacedHandle } from "../handles";
import type {
  DrawingFill,
  DrawingStroke,
  DrawingText,
  PathProperties,
  PathTool,
  ShapeProperties,
  ShapeTool,
} from "../types";
import {
  arrowHead,
  type PaneBox,
  type RotatedTextPrimitive,
  type TrendPrimitive,
} from "./lines";

/** The tools of the SHAPES section of Geometric shapes, as in TradingView. */
export type ShapeSectionTool = ShapeTool | PathTool;

// ---------------------------------------------------------------------------------------------
// Sampling
// ---------------------------------------------------------------------------------------------

/** Length of one sampled step of a curve, an arc or an ellipse (px). */
const CURVE_STEP = 2;
/** Fewest and most steps of one sampled curve, arc or ellipse. */
const MIN_CURVE_STEPS = 8;
const MAX_CURVE_STEPS = 360;

/** The steps that sample a curve of about `length` px. */
function curveSteps(length: number): number {
  return Math.min(
    MAX_CURVE_STEPS,
    Math.max(MIN_CURVE_STEPS, Math.ceil(length / CURVE_STEP))
  );
}

function distance(a: Coordinate, b: Coordinate): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function middle(a: Coordinate, b: Coordinate): Coordinate {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// ---------------------------------------------------------------------------------------------
// Shared parts: outlines, fills, the line while a shape is placed, text inside a box
// ---------------------------------------------------------------------------------------------

/**
 * The outline of a closed shape: its points and the first one again, drawn as a line, so a
 * shape without a background is hit on its border only.
 */
function outline(
  key: string,
  points: readonly Coordinate[],
  stroke: DrawingStroke
): DrawingPrimitive | null {
  const [first] = points;
  return first === undefined || points.length < 2
    ? null
    : {
        kind: "polyline",
        key,
        points: [...points, { ...first }],
        stroke,
        events: true,
      };
}

/** The background of a closed shape (drawn when it is on; then a click inside hits it). */
function area(
  key: string,
  points: readonly Coordinate[],
  fill: DrawingFill
): DrawingPrimitive | null {
  return fill.visible && points.length >= 3
    ? {
        kind: "polygon",
        key,
        points: [...points],
        fill,
        border: null,
        events: true,
      }
    : null;
}

/** The line between the first two points while the next point of a shape is placed. */
function placingLine(
  a: Coordinate,
  b: Coordinate,
  stroke: DrawingStroke
): DrawingPrimitive {
  return {
    kind: "segment",
    key: "line",
    from: { ...a },
    to: { ...b },
    stroke,
    events: true,
  };
}

function present<Item>(items: ReadonlyArray<Item | null>): Item[] {
  return items.flatMap((item) => (item === null ? [] : [item]));
}

/** A box on the pane (px): its left and right `x`, its top and bottom `y`. */
export type BoxEdges = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

/** The box between two corners. */
export function boxEdges(a: Coordinate, b: Coordinate): BoxEdges {
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
}

/** Space between a shape's edge and its text (px, unverified). */
export const SHAPE_TEXT_PADDING = 4;

/**
 * The text of a shape inside `box`: `horzAlign` puts it at the left edge, the middle or the
 * right edge, `vertAlign` at the top, the middle or the bottom; the lines of a multiline text
 * stack from there. `null` when the text is empty.
 */
export function boxText(
  key: string,
  text: DrawingText,
  box: BoxEdges
): RotatedTextPrimitive | null {
  if (text.content === "") {
    return null;
  }
  const x =
    text.horzAlign === "left"
      ? box.left + SHAPE_TEXT_PADDING
      : text.horzAlign === "right"
        ? box.right - SHAPE_TEXT_PADDING
        : (box.left + box.right) / 2;
  const y =
    text.vertAlign === "top"
      ? box.top + SHAPE_TEXT_PADDING
      : text.vertAlign === "bottom"
        ? box.bottom - SHAPE_TEXT_PADDING
        : (box.top + box.bottom) / 2;
  return {
    kind: "rotated_text",
    key,
    at: { x, y },
    angle: 0,
    text: text.content,
    style: text.style,
    align: text.horzAlign,
    baseline: text.vertAlign,
  };
}

// ---------------------------------------------------------------------------------------------
// Rectangle
// ---------------------------------------------------------------------------------------------

/**
 * The box a rectangle draws: the box of its corners, stretched to the pane's left and right
 * edges when it extends that way.
 */
export function rectangleEdges(
  a: Coordinate,
  b: Coordinate,
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): BoxEdges {
  const edges = boxEdges(a, b);
  return {
    ...edges,
    left: extendLeft ? Math.min(edges.left, 0) : edges.left,
    right: extendRight ? Math.max(edges.right, box.width) : edges.right,
  };
}

/**
 * A rectangle's shapes: the background and the border of its (extended) box, then its text
 * inside the box of its corners. An extended side has no border edge: the box runs on.
 */
export function rectanglePrimitives(
  properties: ShapeProperties,
  a: Coordinate,
  b: Coordinate,
  box: PaneBox
): TrendPrimitive[] {
  const { left, right, top, bottom } = rectangleEdges(
    a,
    b,
    properties.extendLeft,
    properties.extendRight,
    box
  );
  const topLeft = { x: left, y: top };
  const topRight = { x: right, y: top };
  const bottomRight = { x: right, y: bottom };
  const bottomLeft = { x: left, y: bottom };
  const corners = [topLeft, topRight, bottomRight, bottomLeft];
  const extended = properties.extendLeft || properties.extendRight;
  const edge = (
    key: string,
    from: Coordinate,
    to: Coordinate
  ): DrawingPrimitive => ({
    kind: "segment",
    key,
    from,
    to,
    stroke: properties.stroke,
    events: true,
  });
  const border: Array<DrawingPrimitive | null> = extended
    ? [
        edge("border:top", topLeft, topRight),
        edge("border:bottom", bottomLeft, bottomRight),
        properties.extendLeft ? null : edge("border:left", topLeft, bottomLeft),
        properties.extendRight
          ? null
          : edge("border:right", topRight, bottomRight),
      ]
    : [outline("border", corners, properties.stroke)];
  return [
    ...present([area("fill", corners, properties.fill), ...border]),
    ...present([boxText("text", properties.text, boxEdges(a, b))]),
  ];
}

/** Where a rectangle's edge handles are drawn (the middle of each edge, `drawings/handles.ts`). */
export function rectangleHandles(a: Coordinate, b: Coordinate): PlacedHandle[] {
  return drawingHandles("rectangle").flatMap((name) => {
    const at = handlePosition("rectangle", name, [a, b]);
    return at === null ? [] : [{ name, at }];
  });
}

// ---------------------------------------------------------------------------------------------
// Rotated rectangle
// ---------------------------------------------------------------------------------------------

/**
 * The corners of a rotated rectangle: its centre line runs from `a` to `b` (the middles of
 * two opposite sides), and `c` sets the half width, its distance from that line.
 * `null` while `a` and `b` are one point.
 */
export function rotatedRectangleCorners(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): Coordinate[] | null {
  const length = distance(a, b);
  if (length === 0) {
    return null;
  }
  const nx = -(b.y - a.y) / length;
  const ny = (b.x - a.x) / length;
  const offset = (c.x - a.x) * nx + (c.y - a.y) * ny;
  const dx = nx * offset;
  const dy = ny * offset;
  return [
    { x: a.x + dx, y: a.y + dy },
    { x: b.x + dx, y: b.y + dy },
    { x: b.x - dx, y: b.y - dy },
    { x: a.x - dx, y: a.y - dy },
  ];
}

/**
 * The width handles of a rotated rectangle: the middles of its two long sides. Both reshape
 * the drawing as the `width` handle of `drawings/handles.ts` (the half width follows the
 * pointer's distance from the centre line on either side).
 */
export function rotatedRectangleHandles(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): PlacedHandle[] {
  const at = handlePosition("rotatedRectangle", "width", [a, b, c]);
  if (at === null) {
    return [];
  }
  const mid = middle(a, b);
  return [
    { name: "width", at },
    { name: "width", at: { x: 2 * mid.x - at.x, y: 2 * mid.y - at.y } },
  ];
}

// ---------------------------------------------------------------------------------------------
// Circle and ellipse
// ---------------------------------------------------------------------------------------------

/**
 * A circle around `center` through `edge` (screen space): its background, its border and its
 * text inside the square around it.
 */
export function circlePrimitives(
  properties: ShapeProperties,
  center: Coordinate,
  edge: Coordinate
): TrendPrimitive[] {
  const radius = distance(center, edge);
  if (radius === 0) {
    return [];
  }
  return present<TrendPrimitive>([
    properties.fill.visible
      ? {
          kind: "circle",
          key: "fill",
          center: { ...center },
          radius,
          fill: properties.fill,
          border: null,
          events: true,
        }
      : null,
    {
      kind: "arc",
      key: "border",
      center: { ...center },
      radius,
      startAngle: 0,
      endAngle: 2 * Math.PI,
      stroke: properties.stroke,
      events: true,
    },
    boxText("text", properties.text, {
      left: center.x - radius,
      right: center.x + radius,
      top: center.y - radius,
      bottom: center.y + radius,
    }),
  ]);
}

/** An ellipse on the pane: its centre, radii along and across its axis, and the axis angle. */
export type EllipseFrame = {
  center: Coordinate;
  /** Half the axis `a`–`b`. */
  radiusAlong: number;
  /** The third point's distance from the axis. */
  radiusAcross: number;
  /** Direction of the axis (radians, clockwise as canvas angles). */
  angle: number;
};

/**
 * The ellipse of an axis from `a` to `b` whose other radius is the distance of `c` from that
 * axis (unverified); `null` while `a` and `b` are one point. Shift places `c` half the axis
 * away (`circleThirdPoint`), which makes it a circle.
 */
export function ellipseFrame(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): EllipseFrame | null {
  const length = distance(a, b);
  if (length === 0) {
    return null;
  }
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const across = Math.abs(
    (c.x - a.x) * -Math.sin(angle) + (c.y - a.y) * Math.cos(angle)
  );
  return {
    center: middle(a, b),
    radiusAlong: length / 2,
    radiusAcross: across,
    angle,
  };
}

/** The ellipse sampled into points a few pixels apart, going round once (not closed). */
export function ellipsePoints(frame: EllipseFrame): Coordinate[] {
  const { center, radiusAlong, radiusAcross, angle } = frame;
  const steps = curveSteps(2 * Math.PI * Math.max(radiusAlong, radiusAcross));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return Array.from({ length: steps }, (_, step) => {
    const turn = (2 * Math.PI * step) / steps;
    const along = radiusAlong * Math.cos(turn);
    const across = radiusAcross * Math.sin(turn);
    return {
      x: center.x + along * cos - across * sin,
      y: center.y + along * sin + across * cos,
    };
  });
}

/** The upright box around the ellipse (its text is placed in it). */
export function ellipseBounds(frame: EllipseFrame): BoxEdges {
  const { center, radiusAlong, radiusAcross, angle } = frame;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = Math.hypot(radiusAlong * cos, radiusAcross * sin);
  const halfHeight = Math.hypot(radiusAlong * sin, radiusAcross * cos);
  return {
    left: center.x - halfWidth,
    right: center.x + halfWidth,
    top: center.y - halfHeight,
    bottom: center.y + halfHeight,
  };
}

// ---------------------------------------------------------------------------------------------
// Arc and curves
// ---------------------------------------------------------------------------------------------

/** A circle on the pane. */
export type CircleOnPane = { center: Coordinate; radius: number };

/** The circle through three points; `null` when they lie on one line. */
export function circleThrough(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): CircleOnPane | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) {
    return null;
  }
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
  return { center, radius: distance(center, a) };
}

/** The turn from angle `from` to angle `to` going clockwise (canvas angles), 0 to 2π. */
function clockwiseTurn(from: number, to: number): number {
  const turn = (to - from) % (2 * Math.PI);
  return turn < 0 ? turn + 2 * Math.PI : turn;
}

/** Points of the arc around `circle` from angle `from`, turning by `sweep`, without the start. */
function arcSteps(
  circle: CircleOnPane,
  from: number,
  sweep: number
): Coordinate[] {
  const steps = curveSteps(Math.abs(sweep) * circle.radius);
  return Array.from({ length: steps }, (_, index) => {
    const angle = from + (sweep * (index + 1)) / steps;
    return {
      x: circle.center.x + circle.radius * Math.cos(angle),
      y: circle.center.y + circle.radius * Math.sin(angle),
    };
  });
}

/**
 * The arc from `start` to `end` through `bulge`, sampled a few pixels apart; the three points
 * are samples themselves, so the arc passes them exactly. Points on one line give the path
 * `start`–`bulge`–`end`.
 */
export function arcPointsThrough(
  start: Coordinate,
  end: Coordinate,
  bulge: Coordinate
): Coordinate[] {
  const circle = circleThrough(start, end, bulge);
  if (circle === null) {
    return [{ ...start }, { ...bulge }, { ...end }];
  }
  const angleOf = (point: Coordinate) =>
    Math.atan2(point.y - circle.center.y, point.x - circle.center.x);
  const from = angleOf(start);
  const via = angleOf(bulge);
  const to = angleOf(end);
  // Turn the way that meets the bulge before the end.
  const clockwise = clockwiseTurn(from, via) < clockwiseTurn(from, to);
  const first = clockwise
    ? clockwiseTurn(from, via)
    : -clockwiseTurn(via, from);
  const second = clockwise ? clockwiseTurn(via, to) : -clockwiseTurn(to, via);
  const toBulge = arcSteps(circle, from, first).slice(0, -1);
  const toEnd = arcSteps(circle, via, second).slice(0, -1);
  return [{ ...start }, ...toBulge, { ...bulge }, ...toEnd, { ...end }];
}

/** The quadratic Bezier curve from `start` to `end` with `control`, sampled (both ends kept). */
export function quadraticBezierPoints(
  start: Coordinate,
  control: Coordinate,
  end: Coordinate
): Coordinate[] {
  const steps = curveSteps(distance(start, control) + distance(control, end));
  return Array.from({ length: steps + 1 }, (_, index) => {
    if (index === 0) {
      return { ...start };
    }
    if (index === steps) {
      return { ...end };
    }
    const t = index / steps;
    const u = 1 - t;
    return {
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    };
  });
}

/**
 * The cubic Bezier curve from `start` to `end` with `first` (by the start) and `second` (by
 * the end) as controls, sampled (both ends kept).
 */
export function cubicBezierPoints(
  start: Coordinate,
  first: Coordinate,
  second: Coordinate,
  end: Coordinate
): Coordinate[] {
  const steps = curveSteps(
    distance(start, first) + distance(first, second) + distance(second, end)
  );
  return Array.from({ length: steps + 1 }, (_, index) => {
    if (index === 0) {
      return { ...start };
    }
    if (index === steps) {
      return { ...end };
    }
    const t = index / steps;
    const u = 1 - t;
    const k0 = u * u * u;
    const k1 = 3 * u * u * t;
    const k2 = 3 * u * t * t;
    const k3 = t * t * t;
    return {
      x: k0 * start.x + k1 * first.x + k2 * second.x + k3 * end.x,
      y: k0 * start.y + k1 * first.y + k2 * second.y + k3 * end.y,
    };
  });
}

/** An open line (arc, curve) and the background between it and its chord. */
function chordShape(
  points: readonly Coordinate[],
  properties: ShapeProperties,
  key: string
): DrawingPrimitive[] {
  return present([
    area("fill", points, properties.fill),
    points.length >= 2
      ? {
          kind: "polyline",
          key,
          points: [...points],
          stroke: properties.stroke,
          events: true,
        }
      : null,
  ]);
}

// ---------------------------------------------------------------------------------------------
// Every tool of the section
// ---------------------------------------------------------------------------------------------

/** A closed polygon shape: background and border. */
function polygonShape(
  points: readonly Coordinate[],
  properties: ShapeProperties
): DrawingPrimitive[] {
  return present([
    area("fill", points, properties.fill),
    outline("border", points, properties.stroke),
  ]);
}

/**
 * The shapes of a SHAPES tool at its points (px), in drawing order. While a shape is placed
 * (fewer points than it needs) the line between its first two points is drawn; a double
 * curve with its first control placed draws as a curve.
 */
export function shapePrimitives(
  tool: ShapeTool,
  properties: ShapeProperties,
  points: readonly Coordinate[],
  box: PaneBox
): TrendPrimitive[] {
  const [a, b, c, d] = points;
  if (a === undefined || b === undefined) {
    return [];
  }
  switch (tool) {
    case "rectangle":
      return rectanglePrimitives(properties, a, b, box);
    case "circle":
      return circlePrimitives(properties, a, b);
    case "rotatedRectangle": {
      if (c === undefined) {
        return [placingLine(a, b, properties.stroke)];
      }
      const corners = rotatedRectangleCorners(a, b, c);
      return corners === null ? [] : polygonShape(corners, properties);
    }
    case "ellipse": {
      if (c === undefined) {
        return [placingLine(a, b, properties.stroke)];
      }
      const frame = ellipseFrame(a, b, c);
      return frame === null
        ? []
        : [
            ...polygonShape(ellipsePoints(frame), properties),
            ...present([
              boxText("text", properties.text, ellipseBounds(frame)),
            ]),
          ];
    }
    case "triangle":
      return c === undefined
        ? [placingLine(a, b, properties.stroke)]
        : polygonShape([a, b, c], properties);
    case "arc":
      return c === undefined
        ? [placingLine(a, b, properties.stroke)]
        : chordShape(arcPointsThrough(a, b, c), properties, "arc");
    case "curve":
      return c === undefined
        ? [placingLine(a, b, properties.stroke)]
        : chordShape(quadraticBezierPoints(a, c, b), properties, "curve");
    case "doubleCurve":
      if (c === undefined) {
        return [placingLine(a, b, properties.stroke)];
      }
      return chordShape(
        d === undefined
          ? quadraticBezierPoints(a, c, b)
          : cubicBezierPoints(a, c, d, b),
        properties,
        "curve"
      );
  }
}

// ---------------------------------------------------------------------------------------------
// Path and polyline (open point counts)
// ---------------------------------------------------------------------------------------------

/**
 * Distance (px) within which a double-click's second click counts as the first, the
 * library's double-click distance (klinecharts `ManhattanDistance.DoubleClick`).
 */
export const DOUBLE_CLICK_DISTANCE = 5;

/** Distance (px) of a polyline's last vertex from its first that closes it there (unverified). */
export const POLYLINE_CLOSE_DISTANCE = 8;

/**
 * The vertices of a path or polyline as drawn: the trailing point a double-click leaves on
 * the last vertex is not a vertex of its own.
 */
export function openVertices(points: readonly Coordinate[]): Coordinate[] {
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  return last !== undefined &&
    before !== undefined &&
    distance(before, last) <= DOUBLE_CLICK_DISTANCE
    ? points.slice(0, -1)
    : [...points];
}

/** Whether the polyline's last vertex is on its first (a click there closes it). */
export function closesOnFirstVertex(points: readonly Coordinate[]): boolean {
  const vertices = openVertices(points);
  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  return (
    vertices.length > 3 &&
    first !== undefined &&
    last !== undefined &&
    distance(first, last) <= POLYLINE_CLOSE_DISTANCE
  );
}

/**
 * The corners of a polyline: its vertices without a double-click's trailing point and
 * without a last vertex on the first one (it closes the polygon there).
 */
export function polylineVertices(points: readonly Coordinate[]): Coordinate[] {
  const vertices = openVertices(points);
  return closesOnFirstVertex(points) ? vertices.slice(0, -1) : vertices;
}

/**
 * The shapes of a path or a polyline at its points (px): a path is an open line with its
 * ends (an arrow at the end by default); a polyline is a closed polygon with a background
 * (two vertices draw their line).
 */
export function pathPrimitives(
  tool: PathTool,
  properties: PathProperties,
  points: readonly Coordinate[]
): DrawingPrimitive[] {
  switch (tool) {
    case "path": {
      const vertices = openVertices(points);
      const [first, second] = vertices;
      const last = vertices[vertices.length - 1];
      const beforeLast = vertices[vertices.length - 2];
      if (
        first === undefined ||
        second === undefined ||
        last === undefined ||
        beforeLast === undefined
      ) {
        return [];
      }
      return present([
        {
          kind: "polyline",
          key: "path",
          points: vertices,
          stroke: properties.stroke,
          events: true,
        },
        properties.leftEnd === "arrow"
          ? arrowHead("end:left", first, second, properties.stroke)
          : null,
        properties.rightEnd === "arrow"
          ? arrowHead("end:right", last, beforeLast, properties.stroke)
          : null,
      ]);
    }
    case "polyline": {
      const vertices = polylineVertices(points);
      const [a, b] = vertices;
      if (a === undefined || b === undefined) {
        return [];
      }
      return vertices.length === 2
        ? [
            {
              kind: "segment",
              key: "border",
              from: { ...a },
              to: { ...b },
              stroke: properties.stroke,
              events: true,
            },
          ]
        : present([
            area("fill", vertices, properties.fill),
            outline("border", vertices, properties.stroke),
          ]);
    }
  }
}
