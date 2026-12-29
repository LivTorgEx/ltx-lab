import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type { BrushProperties, BrushTool } from "../types";
import { arrowHead } from "./lines";

/** The freehand points without repeats (the pointer that stood still adds the same point). */
export function strokePoints(points: readonly Coordinate[]): Coordinate[] {
  return points.filter((point, index) => {
    const previous = points[index - 1];
    return (
      previous === undefined || previous.x !== point.x || previous.y !== point.y
    );
  });
}

/**
 * The stroke smoothed by `smooth` (TradingView's "Smooth" of the brush and the highlighter;
 * default 5, TradingView docs): each point becomes the mean of itself and up to `smooth` points
 * on each side, as many on both sides, so the two ends stay where they were drawn (unverified:
 * TradingView does not document the filter; a later change edits this function only).
 * `smooth` 0 keeps the stroke as drawn.
 */
export function smoothedStroke(
  points: readonly Coordinate[],
  smooth: number
): Coordinate[] {
  const reach = Math.max(0, Math.round(smooth));
  return points.map((point, index) => {
    const side = Math.min(reach, index, points.length - 1 - index);
    if (side === 0) {
      return { ...point };
    }
    let x = 0;
    let y = 0;
    for (let offset = -side; offset <= side; offset += 1) {
      const neighbour = points[index + offset] ?? point;
      x += neighbour.x;
      y += neighbour.y;
    }
    const count = 2 * side + 1;
    return { x: x / count, y: y / count };
  });
}

/**
 * The shapes of a brush or a highlighter at its freehand points (px), in drawing order:
 * - brush: the background inside the stroke (when it is on), the smoothed stroke and its
 *   ends (arrows when asked);
 * - highlighter: the smoothed stroke only (wide and translucent by default).
 * Fewer than two distinct points draw nothing.
 */
export function brushPrimitives(
  tool: BrushTool,
  properties: BrushProperties,
  points: readonly Coordinate[]
): DrawingPrimitive[] {
  const line = smoothedStroke(strokePoints(points), properties.smooth);
  const [first, second] = line;
  const last = line[line.length - 1];
  const beforeLast = line[line.length - 2];
  if (
    first === undefined ||
    second === undefined ||
    last === undefined ||
    beforeLast === undefined
  ) {
    return [];
  }
  const stroke: DrawingPrimitive = {
    kind: "polyline",
    key: "stroke",
    points: line,
    stroke: properties.stroke,
    events: true,
  };
  switch (tool) {
    case "highlighter":
      return [stroke];
    case "brush": {
      const parts: Array<DrawingPrimitive | null> = [
        properties.fill.visible && line.length >= 3
          ? {
              kind: "polygon",
              key: "fill",
              points: line,
              fill: properties.fill,
              border: null,
              events: true,
            }
          : null,
        stroke,
        properties.leftEnd === "arrow"
          ? arrowHead("end:left", first, second, properties.stroke)
          : null,
        properties.rightEnd === "arrow"
          ? arrowHead("end:right", last, beforeLast, properties.stroke)
          : null,
      ];
      return parts.flatMap((part) => (part === null ? [] : [part]));
    }
  }
}
