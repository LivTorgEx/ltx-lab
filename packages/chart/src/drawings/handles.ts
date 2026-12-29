import type { Coordinate } from "klinecharts";

import { glyphAfterHandleDrag } from "./geometry/icons";
import type { Drawing, DrawingTool } from "./types";

/**
 * A handle a tool draws besides its point handles (unverified): the edge middles of a
 * rectangle, the width of a parallel channel and of a rotated rectangle, and the profit, stop
 * and end edges of a long or short position, whose drag reshapes the drawing from its points;
 * the size corner and the rotation handle of an emoji or icon, whose drag changes its size and
 * angle (`drawingAfterHandleDrag`). A regression trend draws the ends of its base line (`left`,
 * `right`) instead of its point handles: the prices of its points are not used.
 */
export type DrawingHandleName =
  | "left"
  | "right"
  | "top"
  | "bottom"
  | "width"
  | "profit"
  | "stop"
  | "end"
  | "size"
  | "rotation";

/** Figure key prefix of a derived handle (`handle:<name>`). */
export const HANDLE_KEY_PREFIX = "handle:";

const HANDLE_NAMES: readonly DrawingHandleName[] = [
  "left",
  "right",
  "top",
  "bottom",
  "width",
  "profit",
  "stop",
  "end",
  "size",
  "rotation",
];

/** The figure key a template gives the handle `name`. */
export function handleFigureKey(name: DrawingHandleName): string {
  return `${HANDLE_KEY_PREFIX}${name}`;
}

/** The handle a pressed figure is, from its key; `null` for any other figure. */
export function handleNameOf(
  key: string | undefined
): DrawingHandleName | null {
  if (key === undefined || !key.startsWith(HANDLE_KEY_PREFIX)) {
    return null;
  }
  const name = key.slice(HANDLE_KEY_PREFIX.length);
  return HANDLE_NAMES.find((handle) => handle === name) ?? null;
}

/** Key prefix klinecharts gives the point handles it draws (`overlay_figure_point_<index>`). */
const POINT_FIGURE_KEY_PREFIX = "overlay_figure_point_";

/** The point index of a klinecharts point handle, from its figure key; `null` otherwise. */
export function pointIndexOfFigureKey(key: string | undefined): number | null {
  if (key === undefined || !key.startsWith(POINT_FIGURE_KEY_PREFIX)) {
    return null;
  }
  const index = Number(key.slice(POINT_FIGURE_KEY_PREFIX.length));
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/** The derived handles of each tool that has them (the one table to change). */
const TOOL_HANDLES: Partial<
  Readonly<Record<DrawingTool, readonly DrawingHandleName[]>>
> = {
  rectangle: ["left", "right", "top", "bottom"],
  parallelChannel: ["width"],
  regressionTrend: ["left", "right"],
  rotatedRectangle: ["width"],
  longPosition: ["profit", "stop", "end"],
  shortPosition: ["profit", "stop", "end"],
  emoji: ["size", "rotation"],
  icon: ["size", "rotation"],
};

/** The derived handles of `tool`, in drawing order. */
export function drawingHandles(
  tool: DrawingTool
): readonly DrawingHandleName[] {
  return TOOL_HANDLES[tool] ?? [];
}

/** A handle and where it is drawn (pixels). */
export type PlacedHandle = { name: DrawingHandleName; at: Coordinate };

type LineSide = { offset: number; nx: number; ny: number };

/** The pixel `y` of the line through `a` and `b` at `x` (vertical line: `a.y`). */
function lineY(a: Coordinate, b: Coordinate, x: number): number {
  return b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

/** Signed distance of `point` from the line `a`–`b`, with the line's unit normal. */
function sideOf(
  a: Coordinate,
  b: Coordinate,
  point: Coordinate
): LineSide | null {
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const length = Math.hypot(ax, ay);
  if (length === 0) {
    return null;
  }
  const nx = -ay / length;
  const ny = ax / length;
  return { offset: (point.x - a.x) * nx + (point.y - a.y) * ny, nx, ny };
}

function middle(a: Coordinate, b: Coordinate): Coordinate {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Where the handle `name` of a `tool` drawing at `points` (pixels) is drawn; `null` when the
 * tool has no such handle or a point is missing.
 * - rectangle (two corners): the middle of each edge;
 * - parallel channel (base line, then a point of the parallel line): the parallel line's middle;
 * - rotated rectangle (one side, then the width point): the middle of the opposite side;
 * - long / short position (entry, profit level at the end time, stop level at the end time):
 *   the profit and stop edges at the entry time, the end edge at the entry price.
 * An emoji's or icon's handles sit on its square, which its properties size and turn
 * (`glyphHandles`), and a regression trend's on its base line, which the chart's bars place
 * (`regressionTrendHandles`), so they are `null` here.
 */
export function handlePosition(
  tool: DrawingTool,
  name: DrawingHandleName,
  points: readonly Coordinate[]
): Coordinate | null {
  if (!drawingHandles(tool).includes(name) || tool === "regressionTrend") {
    return null;
  }
  const [a, b, c] = points;
  if (a === undefined || b === undefined) {
    return null;
  }
  switch (name) {
    case "left":
      return { x: Math.min(a.x, b.x), y: (a.y + b.y) / 2 };
    case "right":
      return { x: Math.max(a.x, b.x), y: (a.y + b.y) / 2 };
    case "top":
      return { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) };
    case "bottom":
      return { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) };
    case "width": {
      if (c === undefined) {
        return null;
      }
      const mid = middle(a, b);
      if (tool === "parallelChannel") {
        const offset = c.y - lineY(a, b, c.x);
        return { x: mid.x, y: mid.y + offset };
      }
      const side = sideOf(a, b, c);
      return side === null
        ? null
        : {
            x: mid.x + side.nx * side.offset,
            y: mid.y + side.ny * side.offset,
          };
    }
    case "profit":
      return { x: a.x, y: b.y };
    case "stop":
      return c === undefined ? null : { x: a.x, y: c.y };
    case "end":
      return { x: b.x, y: a.y };
    case "size":
    case "rotation":
      return null;
  }
}

/**
 * The points (pixels) after the handle `name` was dragged to `pointer`, from the points when
 * the press started; `null` when the tool has no such handle, a point is missing, or the
 * handle changes properties instead (`drawingAfterHandleDrag`).
 */
export function pointsAfterHandleDrag(
  tool: DrawingTool,
  name: DrawingHandleName,
  snapshot: readonly Coordinate[],
  pointer: Coordinate
): Coordinate[] | null {
  if (!drawingHandles(tool).includes(name)) {
    return null;
  }
  const [a, b, c] = snapshot;
  if (a === undefined || b === undefined) {
    return null;
  }
  const points = snapshot.map((point) => ({ ...point }));
  switch (name) {
    case "left":
    case "right": {
      // The corner on that edge takes the pointer's x; passing the other edge flips the box. A
      // regression trend's end moves along the bars the same way (its price is not used).
      const leftIndex = a.x <= b.x ? 0 : 1;
      const index = name === "left" ? leftIndex : 1 - leftIndex;
      const point = points[index];
      if (point !== undefined) {
        point.x = pointer.x;
      }
      return points;
    }
    case "top":
    case "bottom": {
      const topIndex = a.y <= b.y ? 0 : 1;
      const index = name === "top" ? topIndex : 1 - topIndex;
      const point = points[index];
      if (point !== undefined) {
        point.y = pointer.y;
      }
      return points;
    }
    case "width": {
      if (c === undefined) {
        return null;
      }
      if (tool === "parallelChannel") {
        // The parallel line keeps its slope and passes the pointer; its point keeps its time.
        const offset = pointer.y - lineY(a, b, pointer.x);
        points[2] = { x: c.x, y: lineY(a, b, c.x) + offset };
        return points;
      }
      const from = sideOf(a, b, c);
      const to = sideOf(a, b, pointer);
      if (from === null || to === null) {
        return null;
      }
      const change = to.offset - from.offset;
      points[2] = { x: c.x + from.nx * change, y: c.y + from.ny * change };
      return points;
    }
    case "profit": {
      points[1] = { x: b.x, y: pointer.y };
      return points;
    }
    case "stop": {
      if (c === undefined) {
        return null;
      }
      points[2] = { x: c.x, y: pointer.y };
      return points;
    }
    case "end": {
      // The profit and stop levels share the end time.
      points[1] = { x: pointer.x, y: b.y };
      if (c !== undefined) {
        points[2] = { x: pointer.x, y: c.y };
      }
      return points;
    }
    case "size":
    case "rotation":
      return null;
  }
}

/**
 * The drawing after a handle that changes its properties was dragged to `pointer` (pixels),
 * from the drawing and its points (pixels) when the press started: the size corner and the
 * rotation handle of an emoji or icon (`glyphAfterHandleDrag`); its point stays. `null` for a
 * handle that moves points, or one the tool does not have.
 */
export function drawingAfterHandleDrag(
  drawing: Drawing,
  name: DrawingHandleName,
  snapshot: readonly Coordinate[],
  pointer: Coordinate
): Drawing | null {
  const [center] = snapshot;
  if (
    center === undefined ||
    (name !== "size" && name !== "rotation") ||
    !drawingHandles(drawing.tool).includes(name)
  ) {
    return null;
  }
  switch (drawing.tool) {
    case "emoji":
    case "icon":
      return {
        ...drawing,
        properties: glyphAfterHandleDrag(
          drawing.properties,
          center,
          name,
          pointer
        ),
      };
    default:
      return null;
  }
}
