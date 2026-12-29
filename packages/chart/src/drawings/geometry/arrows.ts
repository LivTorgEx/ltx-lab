import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type {
  ArrowMarkOnePointTool,
  ArrowMarkProperties,
  ArrowMarkTool,
  DrawingHorzAlign,
  DrawingText,
  DrawingVertAlign,
} from "../types";
import type { RotatedTextPrimitive, TrendPrimitive } from "./lines";

/**
 * The tools of the ARROWS section, as in TradingView. The Arrow is a segment tool (a trend line
 * with an arrow end, `overlays/lines.ts` `segmentTemplate`); the marks draw a filled arrow.
 */
export type ArrowSectionTool = ArrowMarkTool | "arrow";

/**
 * Proportions of the filled arrows, in parts of the mark's `size` (unverified: TradingView
 * shows the tools gated; one table, so a later change edits one place):
 * - `headLength`: the head, from its tip back to its wings;
 * - `headHalfWidth`: half the head's width at its wings;
 * - `shaftHalfWidth`: half the shaft's width;
 * - `length`: the whole arrow mark, tip to tail (the arrow marker's length is its two points).
 */
export const ARROW_PROPORTIONS = {
  headLength: 0.5,
  headHalfWidth: 0.5,
  shaftHalfWidth: 0.2,
  length: 1,
} as const;

/** Space between an arrow and its text (px, unverified). */
export const ARROW_TEXT_GAP = 4;

/**
 * The filled arrow from `tail` to `head`, `size` px wide at its head: the shaft, then the
 * head whose tip is `head`. A head longer than the arrow is cut to its length. `null` while
 * the two points are one.
 */
export function arrowPolygon(
  tail: Coordinate,
  head: Coordinate,
  size: number
): Coordinate[] | null {
  const dx = head.x - tail.x;
  const dy = head.y - tail.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return null;
  }
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const headLength = Math.min(length, size * ARROW_PROPORTIONS.headLength);
  const neck = { x: head.x - ux * headLength, y: head.y - uy * headLength };
  const shaft = size * ARROW_PROPORTIONS.shaftHalfWidth;
  const wing = size * ARROW_PROPORTIONS.headHalfWidth;
  const at = (from: Coordinate, side: number): Coordinate => ({
    x: from.x + nx * side,
    y: from.y + ny * side,
  });
  return [
    at(tail, shaft),
    at(neck, shaft),
    at(neck, wing),
    { ...head },
    at(neck, -wing),
    at(neck, -shaft),
    at(tail, -shaft),
  ];
}

/** Where a text is anchored and which edge of it sits on the anchor. */
export type TextPlacement = {
  at: Coordinate;
  align: DrawingHorzAlign;
  baseline: DrawingVertAlign;
};

/**
 * Where an arrow's text goes: just behind its tail, on the side away from the head (left of
 * a rightward arrow, under an upward one), so the text reads where the arrow comes from.
 */
export function tailTextPlacement(
  tail: Coordinate,
  head: Coordinate
): TextPlacement {
  const dx = head.x - tail.x;
  const dy = head.y - tail.y;
  const length = Math.hypot(dx, dy);
  const ux = length === 0 ? 0 : dx / length;
  const uy = length === 0 ? -1 : dy / length;
  const at = {
    x: tail.x - ux * ARROW_TEXT_GAP,
    y: tail.y - uy * ARROW_TEXT_GAP,
  };
  if (Math.abs(ux) > Math.abs(uy)) {
    return { at, align: ux > 0 ? "right" : "left", baseline: "middle" };
  }
  return { at, align: "center", baseline: uy > 0 ? "bottom" : "top" };
}

function textAt(
  text: DrawingText,
  placement: TextPlacement
): RotatedTextPrimitive | null {
  return text.content === ""
    ? null
    : {
        kind: "rotated_text",
        key: "text",
        at: placement.at,
        angle: 0,
        text: text.content,
        style: text.style,
        align: placement.align,
        baseline: placement.baseline,
      };
}

function filledArrow(
  points: readonly Coordinate[],
  properties: ArrowMarkProperties
): DrawingPrimitive {
  return {
    kind: "polygon",
    key: "arrow",
    points: [...points],
    fill: { visible: true, color: properties.color },
    border: null,
    events: true,
  };
}

/** The arrow marker from `tail` to `head`: the filled arrow and its text behind the tail. */
export function arrowMarkerPrimitives(
  properties: ArrowMarkProperties,
  tail: Coordinate,
  head: Coordinate
): TrendPrimitive[] {
  const polygon = arrowPolygon(tail, head, properties.size);
  if (polygon === null) {
    return [];
  }
  const text = textAt(properties.text, tailTextPlacement(tail, head));
  return text === null
    ? [filledArrow(polygon, properties)]
    : [filledArrow(polygon, properties), text];
}

/**
 * The arrow mark at `at`: its tip on the point, the arrow below it pointing up (mark up) or
 * above it pointing down (mark down), and its text past the tail (under the up mark, over the
 * down mark).
 */
export function arrowMarkPrimitives(
  tool: ArrowMarkOnePointTool,
  properties: ArrowMarkProperties,
  at: Coordinate
): TrendPrimitive[] {
  const down = tool === "arrowMarkDown";
  const tail = {
    x: at.x,
    y: at.y + (down ? -1 : 1) * properties.size * ARROW_PROPORTIONS.length,
  };
  return arrowMarkerPrimitives(properties, tail, at);
}
