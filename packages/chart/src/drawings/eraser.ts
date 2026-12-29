import type { Coordinate } from "klinecharts";

import type { DrawingTool } from "./types";

/**
 * Tools whose strokes Ctrl+Eraser erases in part (TradingView's "Partially erase Ctrl+Eraser");
 * a plain eraser click removes a drawing of any tool.
 */
const PARTIALLY_ERASABLE_TOOLS: readonly DrawingTool[] = [
  "brush",
  "highlighter",
  "path",
  "polyline",
];

export function partiallyErasable(tool: DrawingTool): boolean {
  return PARTIALLY_ERASABLE_TOOLS.includes(tool);
}

/** Distance (px) from `point` to the segment `a`–`b`. */
export function distanceToSegment(
  point: Coordinate,
  a: Coordinate,
  b: Coordinate
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared
          )
        );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/**
 * What a partial erase at `pointer` leaves of a stroke through `points` (pixels): the vertices
 * within `radius` go, a segment within `radius` is cut, and the stroke splits there. Returns
 * the kept pieces as vertex indexes (each of two vertices or more, in stroke order); `null`
 * when the eraser touched nothing, `[]` when nothing is left.
 */
export function erasedPieces(
  points: readonly Coordinate[],
  pointer: Coordinate,
  radius: number
): number[][] | null {
  const pieces: number[][] = [];
  let current: number[] = [];
  let touched = false;
  const close = () => {
    if (current.length >= 2) {
      pieces.push(current);
    }
    current = [];
  };

  points.forEach((point, index) => {
    if (Math.hypot(point.x - pointer.x, point.y - pointer.y) <= radius) {
      touched = true;
      close();
      return;
    }
    current.push(index);
    const next = points[index + 1];
    if (
      next !== undefined &&
      distanceToSegment(pointer, point, next) <= radius
    ) {
      touched = true;
      close();
    }
  });
  close();
  return touched ? pieces : null;
}
