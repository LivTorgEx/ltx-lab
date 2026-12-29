import type { Coordinate } from "klinecharts";

import type { ChartDrawingPoint, DrawingTool } from "./types";

/**
 * What Shift does while a point of a tool is placed or dragged (TradingView's shortcut list):
 * - `angle`: "Draw at 45 degrees or horizontally" (trend lines and the channel's base line);
 * - `square`: "Square" (rectangle), and the Gann box "in fixed increments" (unverified: read as
 *   the box kept square, one bar per price step of the scale);
 * - `circle`: "Circle" (ellipse).
 */
export type ShiftConstraint = "angle" | "square" | "circle";

/** The Shift constraint of each tool that has one (the one table to change). */
const SHIFT_CONSTRAINTS: Partial<
  Readonly<Record<DrawingTool, ShiftConstraint>>
> = {
  trendLine: "angle",
  ray: "angle",
  infoLine: "angle",
  extendedLine: "angle",
  trendAngle: "angle",
  arrow: "angle",
  parallelChannel: "angle",
  rectangle: "square",
  gannBox: "square",
  ellipse: "circle",
};

/** The Shift constraint of `tool`; `null` when Shift does nothing for it. */
export function shiftConstraintOf(tool: DrawingTool): ShiftConstraint | null {
  return SHIFT_CONSTRAINTS[tool] ?? null;
}

/** Angle step of the `angle` constraint (degrees). */
const ANGLE_STEP = 45;

/**
 * `pointer` moved onto the nearest direction from `anchor` that is a multiple of 45 degrees,
 * keeping its distance along that direction (its projection).
 */
export function snapToAngle(
  anchor: Coordinate,
  pointer: Coordinate
): Coordinate {
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  if (dx === 0 && dy === 0) {
    return { ...pointer };
  }
  const step = (ANGLE_STEP * Math.PI) / 180;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const length = dx * ux + dy * uy;
  return { x: anchor.x + ux * length, y: anchor.y + uy * length };
}

/** The corner opposite `anchor` that makes a square: the longer side wins, signs kept. */
export function squareCorner(
  anchor: Coordinate,
  pointer: Coordinate
): Coordinate {
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: anchor.x + (dx < 0 ? -side : side),
    y: anchor.y + (dy < 0 ? -side : side),
  };
}

/**
 * The third point of an ellipse (axis `first`–`second`, the other radius set by `third`) that
 * makes a circle: on the perpendicular through the axis middle, half the axis away, on the
 * side of `third`.
 */
export function circleThirdPoint(
  first: Coordinate,
  second: Coordinate,
  third: Coordinate
): Coordinate {
  const mx = (first.x + second.x) / 2;
  const my = (first.y + second.y) / 2;
  const ax = second.x - first.x;
  const ay = second.y - first.y;
  const length = Math.hypot(ax, ay);
  if (length === 0) {
    return { ...third };
  }
  // Unit normal of the axis, turned to the side of the third point.
  let nx = -ay / length;
  let ny = ax / length;
  if ((third.x - mx) * nx + (third.y - my) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const radius = length / 2;
  return { x: mx + nx * radius, y: my + ny * radius };
}

/**
 * The point at `index` of a tool's points (pixels) under its Shift constraint, the other
 * points fixed; `null` when the constraint does not apply to that point.
 */
export function constrainedPoint(
  constraint: ShiftConstraint,
  points: readonly Coordinate[],
  index: number
): Coordinate | null {
  const point = points[index];
  if (point === undefined) {
    return null;
  }
  switch (constraint) {
    case "angle":
    case "square": {
      // The other end of the first two points (a channel's base line, a box's corners).
      if (index > 1) {
        return null;
      }
      const anchor = points[index === 0 ? 1 : 0];
      if (anchor === undefined) {
        return null;
      }
      return constraint === "angle"
        ? snapToAngle(anchor, point)
        : squareCorner(anchor, point);
    }
    case "circle": {
      const [first, second] = points;
      return index === 2 && first !== undefined && second !== undefined
        ? circleThirdPoint(first, second, point)
        : null;
    }
  }
}

/**
 * Shift+Drag "Move drawing only horizontally or vertically": the move from `snapshot` to
 * `moved` (both pixels, same length) kept along its longer axis.
 */
export function straightMove(
  snapshot: readonly Coordinate[],
  moved: readonly Coordinate[]
): Coordinate[] {
  const [from] = snapshot;
  const [to] = moved;
  if (from === undefined || to === undefined) {
    return [...moved];
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  return snapshot.map(({ x, y }) =>
    horizontal ? { x: x + dx, y } : { x, y: y + dy }
  );
}

/**
 * The index of `timestamp` among the bar times (ascending), fractional between two bars and
 * extrapolated with `barMs` before the first and after the last bar.
 */
export function barIndexOf(
  timestamp: number,
  barTimes: readonly number[],
  barMs: number
): number {
  const first = barTimes[0];
  const lastIndex = barTimes.length - 1;
  const last = barTimes[lastIndex];
  if (first === undefined || last === undefined) {
    return timestamp / barMs;
  }
  if (timestamp <= first) {
    return (timestamp - first) / barMs;
  }
  if (timestamp >= last) {
    return lastIndex + (timestamp - last) / barMs;
  }
  let low = 0;
  let high = lastIndex;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    const time = barTimes[middle] ?? last;
    if (time <= timestamp) {
      low = middle;
    } else {
      high = middle;
    }
  }
  const lowTime = barTimes[low] ?? first;
  const highTime = barTimes[high] ?? last;
  return highTime === lowTime
    ? low
    : low + (timestamp - lowTime) / (highTime - lowTime);
}

/** The time at bar `index` (see `barIndexOf`): exact on a bar, linear between and outside. */
export function timestampAtBarIndex(
  index: number,
  barTimes: readonly number[],
  barMs: number
): number {
  const first = barTimes[0];
  const lastIndex = barTimes.length - 1;
  const last = barTimes[lastIndex];
  if (first === undefined || last === undefined) {
    return index * barMs;
  }
  if (index <= 0) {
    return first + index * barMs;
  }
  if (index >= lastIndex) {
    return last + (index - lastIndex) * barMs;
  }
  const low = Math.floor(index);
  const lowTime = barTimes[low] ?? first;
  const highTime = barTimes[low + 1] ?? last;
  return lowTime + (index - low) * (highTime - lowTime);
}

/** `timestamp` moved by `bars` bars (fractional positions between bars are kept). */
export function shiftTimestampByBars(
  timestamp: number,
  bars: number,
  barTimes: readonly number[],
  barMs: number
): number {
  return timestampAtBarIndex(
    barIndexOf(timestamp, barTimes, barMs) + bars,
    barTimes,
    barMs
  );
}

/** An arrow key that moves the selected drawings. */
export type NudgeDirection = "left" | "right" | "up" | "down";

/** What one arrow-key step is on this chart. */
export type NudgeStep = {
  barTimes: readonly number[];
  /** One bar of the chart's interval (ms), for times outside the bars. */
  barMs: number;
  /** One price step: the symbol's tick size, else the smallest price the chart shows. */
  tick: number;
};

/**
 * The points after one arrow key, TradingView's "Move selected drawing with arrow keys": one
 * bar left or right, one price tick up or down (units unverified).
 */
export function nudgedPoints<Point extends ChartDrawingPoint>(
  points: readonly Point[],
  direction: NudgeDirection,
  step: NudgeStep
): Point[] {
  return points.map((point) => {
    switch (direction) {
      case "left":
      case "right":
        return {
          ...point,
          timestamp: shiftTimestampByBars(
            point.timestamp,
            direction === "left" ? -1 : 1,
            step.barTimes,
            step.barMs
          ),
        };
      case "up":
        return { ...point, value: point.value + step.tick };
      case "down":
        return { ...point, value: point.value - step.tick };
    }
  });
}
