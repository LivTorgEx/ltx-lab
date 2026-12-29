import type { Coordinate } from "klinecharts";

import type { DrawingHandleName, PlacedHandle } from "../handles";
import type { GlyphProperties } from "../types";
import { HIT_FILL } from "./annotations";
import type { TrendPrimitive } from "./lines";

/** Where a glyph is drawn: a square of `size` px centred on its point, turned by `angle`. */
export type GlyphFrame = {
  center: Coordinate;
  size: number;
  /** Radians, clockwise (canvas angles). */
  angle: number;
};

/** The frame of an emoji or icon at `at` (the drawing's `angle` is in degrees). */
export function glyphFrame(
  at: Coordinate,
  properties: GlyphProperties
): GlyphFrame {
  return {
    center: { ...at },
    size: properties.size,
    angle: (properties.angle * Math.PI) / 180,
  };
}

/** The corners of a glyph's turned square, from its top left corner clockwise. */
export function glyphCorners(frame: GlyphFrame): Coordinate[] {
  const half = frame.size / 2;
  const cos = Math.cos(frame.angle);
  const sin = Math.sin(frame.angle);
  return [
    { x: -half, y: -half },
    { x: half, y: -half },
    { x: half, y: half },
    { x: -half, y: half },
  ].map(({ x, y }) => ({
    x: frame.center.x + x * cos - y * sin,
    y: frame.center.y + x * sin + y * cos,
  }));
}

/** Distance (px) of a glyph's rotation handle from the middle of its top edge (unverified). */
export const GLYPH_ROTATION_HANDLE_OFFSET = 16;

/** The smallest size (px) the size handle gives a glyph (the Size field's minimum). */
const MIN_GLYPH_SIZE = 1;

/** The handles of a glyph: they change its size and angle, not its point. */
export type GlyphHandleName = Extract<DrawingHandleName, "size" | "rotation">;

/**
 * Where a glyph's handles are drawn (unverified): the size handle
 * on the bottom right corner of its turned square, the rotation handle above the middle of
 * its top edge, turned with it.
 */
export function glyphHandles(frame: GlyphFrame): PlacedHandle[] {
  const [, , corner] = glyphCorners(frame);
  const reach = frame.size / 2 + GLYPH_ROTATION_HANDLE_OFFSET;
  const rotation: PlacedHandle = {
    name: "rotation",
    at: {
      x: frame.center.x + reach * Math.sin(frame.angle),
      y: frame.center.y - reach * Math.cos(frame.angle),
    },
  };
  return corner === undefined
    ? [rotation]
    : [{ name: "size", at: corner }, rotation];
}

/**
 * A glyph's size and angle after its handle `name` was dragged to `pointer` (px), its point
 * at `center`: the size handle puts the corner of the turned square at the pointer (the
 * square stays centred on the point; whole pixels, at least 1 px); the rotation handle turns
 * the glyph towards the pointer (whole degrees clockwise from up, -179 to 180). A pointer on
 * the point leaves the angle as it is.
 */
export function glyphAfterHandleDrag(
  properties: GlyphProperties,
  center: Coordinate,
  name: GlyphHandleName,
  pointer: Coordinate
): GlyphProperties {
  const dx = pointer.x - center.x;
  const dy = pointer.y - center.y;
  switch (name) {
    case "size": {
      const angle = (properties.angle * Math.PI) / 180;
      // The pointer in the square's own axes, where its corner is (size / 2, size / 2).
      const x = dx * Math.cos(angle) + dy * Math.sin(angle);
      const y = -dx * Math.sin(angle) + dy * Math.cos(angle);
      return {
        ...properties,
        size: Math.max(MIN_GLYPH_SIZE, Math.round(x + y)),
      };
    }
    case "rotation": {
      if (dx === 0 && dy === 0) {
        return properties;
      }
      const degrees = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
      return { ...properties, angle: degrees === -180 ? 180 : degrees };
    }
  }
}

/**
 * An icon picture turned around its centre (the `ltxImage` figure with an angle): `source`
 * is the icon's SVG data URL, `opacity` the icon colour's.
 */
export type RotatedImagePrimitive = {
  kind: "rotated_image";
  key: string;
  frame: GlyphFrame;
  source: string;
  opacity: number;
};

/** A shape of the glyph tools. */
export type GlyphPrimitive = TrendPrimitive | RotatedImagePrimitive;

/** The glyph's square: it draws nothing and takes the pointer. */
function glyphHitArea(frame: GlyphFrame): TrendPrimitive {
  return {
    kind: "polygon",
    key: "glyph",
    points: glyphCorners(frame),
    fill: HIT_FILL,
    border: null,
    events: true,
  };
}

/** Emoji: the glyph as text of `size` px centred on the point, turned by `angle`. */
export function emojiPrimitives(
  properties: GlyphProperties,
  at: Coordinate
): TrendPrimitive[] {
  const frame = glyphFrame(at, properties);
  return [
    glyphHitArea(frame),
    {
      kind: "rotated_text",
      key: "emoji",
      at: frame.center,
      angle: frame.angle,
      text: properties.glyph,
      style: {
        color: properties.color,
        size: properties.size,
        bold: false,
        italic: false,
      },
      align: "center",
      baseline: "middle",
    },
  ];
}

/**
 * Icon: the picture of the icon (`source`, its SVG in the drawing's colour) in the glyph's
 * square, at the colour's opacity. Only the square while the picture is not ready (`null`).
 */
export function iconPrimitives(
  properties: GlyphProperties,
  at: Coordinate,
  source: string | null
): GlyphPrimitive[] {
  const frame = glyphFrame(at, properties);
  const hit = glyphHitArea(frame);
  return source === null
    ? [hit]
    : [
        hit,
        {
          kind: "rotated_image",
          key: "icon",
          frame,
          source,
          opacity: properties.color.opacity,
        },
      ];
}
