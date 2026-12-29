import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type {
  DrawingLevel,
  DrawingRatioLevel,
  GannProperties,
  GannTool,
} from "../types";
import {
  areaPrimitive,
  boxPoints,
  byValue,
  coefficientText,
  type IndexedLevel,
  labelPrimitive,
  labelStyle,
  LEVEL_LABEL_GAP,
  levelFill,
  levelStroke,
  type LevelToolFrame,
  neighbours,
  polylinePrimitive,
  rayEnd,
  segmentPrimitive,
  visibleLevels,
} from "./fibonacci";

// ---------------------------------------------------------------------------------------------
// Tool features: which properties each Gann tool uses (geometry and Settings fields)
// ---------------------------------------------------------------------------------------------

/** The properties a Gann tool draws (its Settings dialog shows only these). */
export type GannToolFeatures = {
  tool: GannTool;
  priceLevels: boolean;
  timeLevels: boolean;
  fans: boolean;
  arcs: boolean;
  /** The box diagonals. */
  angles: boolean;
  reverse: boolean;
};

export const GANN_TOOL_FEATURES: {
  readonly [Tool in GannTool]: GannToolFeatures & { tool: Tool };
} = {
  gannBox: {
    tool: "gannBox",
    priceLevels: true,
    timeLevels: true,
    fans: false,
    arcs: false,
    angles: true,
    reverse: true,
  },
  gannSquareFixed: {
    tool: "gannSquareFixed",
    priceLevels: true,
    timeLevels: true,
    fans: true,
    arcs: true,
    angles: false,
    reverse: true,
  },
  gannSquare: {
    tool: "gannSquare",
    priceLevels: true,
    timeLevels: true,
    fans: true,
    arcs: true,
    angles: false,
    reverse: true,
  },
  gannFan: {
    tool: "gannFan",
    priceLevels: false,
    timeLevels: false,
    fans: true,
    arcs: false,
    angles: false,
    reverse: false,
  },
};

// ---------------------------------------------------------------------------------------------
// Box
// ---------------------------------------------------------------------------------------------

/**
 * A Gann box: the corner its levels, fans and arcs start from (`origin`, coefficient 0), the
 * opposite corner (`far`, coefficient 1) and where a price and a time coefficient fall.
 */
export type GannBox = {
  origin: Coordinate;
  far: Coordinate;
  /** The y of price coefficient `coeff`. */
  priceY: (coeff: number) => number;
  /** The x of time coefficient `coeff`. */
  timeX: (coeff: number) => number;
};

/** Font size of the Gann labels (px), the Fibonacci tools' default (unverified). */
const LABEL_SIZE = 12;

/** Arcs of the Gann square are measured in fifths of the box (unverified). */
const GANN_ARC_UNITS = 5;

/**
 * The corner of the fixed Gann square opposite `a`: a square on the screen in `b`'s quadrant.
 * `b` sits on the innermost arc (1x0, one arc unit around `a`) and sets the size, so the side
 * is `GANN_ARC_UNITS` times `b`'s distance from `a`. The corner is derived from both points on
 * every draw, so `b` stays on that arc at any zoom (user decision 2026-12-25, bug 00077).
 */
export function gannSquareFixedCorner(
  a: Coordinate,
  b: Coordinate
): Coordinate {
  const side = GANN_ARC_UNITS * Math.hypot(b.x - a.x, b.y - a.y);
  return {
    x: a.x + (b.x >= a.x ? side : -side),
    y: a.y + (b.y >= a.y ? side : -side),
  };
}

/**
 * The box of a Gann box or Gann square: price levels in value space between the points'
 * prices (so log and percent scales place them right), time levels between their times.
 * `reverse` measures from B. The fixed square is a square on the screen with B on its
 * innermost arc, so its levels are in pixels; `reverse` measures it from the corner.
 */
export function gannBoxOf(
  tool: GannTool,
  properties: Pick<GannProperties, "reverse">,
  frame: LevelToolFrame
): GannBox | null {
  const [a, b] = frame.coordinates;
  const [va, vb] = frame.values;
  if (
    a === undefined ||
    b === undefined ||
    va === undefined ||
    vb === undefined
  ) {
    return null;
  }
  const reverse = GANN_TOOL_FEATURES[tool].reverse && properties.reverse;
  if (tool === "gannSquareFixed") {
    const corner = gannSquareFixedCorner(a, b);
    const origin = reverse ? corner : a;
    const far = reverse ? a : corner;
    return {
      origin,
      far,
      priceY: (coeff) => origin.y + coeff * (far.y - origin.y),
      timeX: (coeff) => origin.x + coeff * (far.x - origin.x),
    };
  }
  const origin = reverse ? b : a;
  const far = reverse ? a : b;
  const zero = reverse ? vb : va;
  const one = reverse ? va : vb;
  return {
    origin,
    far,
    priceY: (coeff) => frame.valueToY(zero + coeff * (one - zero)),
    timeX: (coeff) => origin.x + coeff * (far.x - origin.x),
  };
}

/** A shown level with its place on the box. */
type PlacedLevel = IndexedLevel<DrawingLevel> & { at: number };

function placed(
  levels: readonly DrawingLevel[],
  place: (coeff: number) => number
): PlacedLevel[] {
  return visibleLevels(levels).map((entry) => ({
    ...entry,
    at: place(entry.level.coeff),
  }));
}

/**
 * The end of a fan ray `coeff1` x `coeff2` from the box origin, on the box edge: its slope is
 * the diagonal's times `coeff2 / coeff1` in box units (1x1 ends at the far corner).
 */
export function gannBoxFanEnd(
  box: Pick<GannBox, "origin" | "far">,
  coeff1: number,
  coeff2: number
): Coordinate | null {
  const scale = Math.max(Math.abs(coeff1), Math.abs(coeff2));
  if (scale <= 0) {
    return null;
  }
  return {
    x: box.origin.x + ((box.far.x - box.origin.x) * coeff1) / scale,
    y: box.origin.y + ((box.far.y - box.origin.y) * coeff2) / scale,
  };
}

/**
 * Points of a Gann square arc `coeff1` x `coeff2` around the box origin (radius
 * `hypot(coeff1, coeff2)` arc units), the part inside the box; `[]` when none of it is.
 */
export function gannBoxArcPoints(
  box: Pick<GannBox, "origin" | "far">,
  coeff1: number,
  coeff2: number
): Coordinate[] {
  const radius = Math.hypot(coeff1, coeff2) / GANN_ARC_UNITS;
  if (radius <= 0 || radius >= Math.SQRT2) {
    return [];
  }
  const start = radius <= 1 ? 0 : Math.acos(1 / radius);
  const end = radius <= 1 ? Math.PI / 2 : Math.asin(1 / radius);
  if (end <= start) {
    return [];
  }
  const width = box.far.x - box.origin.x;
  const height = box.far.y - box.origin.y;
  const length = radius * Math.max(Math.abs(width), Math.abs(height));
  const steps = Math.max(
    8,
    Math.min(360, Math.ceil(((end - start) * length) / 4))
  );
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = start + ((end - start) * step) / steps;
    return {
      x: box.origin.x + width * radius * Math.cos(angle),
      y: box.origin.y + height * radius * Math.sin(angle),
    };
  });
}

function boxPrimitives(
  tool: GannTool,
  box: GannBox,
  properties: GannProperties
): DrawingPrimitive[] {
  const features = GANN_TOOL_FEATURES[tool];
  const left = Math.min(box.origin.x, box.far.x);
  const right = Math.max(box.origin.x, box.far.x);
  const top = Math.min(box.origin.y, box.far.y);
  const bottom = Math.max(box.origin.y, box.far.y);
  const prices = features.priceLevels
    ? placed(properties.priceLevels, box.priceY)
    : [];
  const times = features.timeLevels
    ? placed(properties.timeLevels, box.timeX)
    : [];
  const stroke = (level: { color: DrawingLevel["color"] }) =>
    levelStroke(level.color, properties.levelsStroke);

  const bands = (levels: readonly PlacedLevel[], side: "price" | "time") =>
    neighbours(byValue(levels, ({ level }) => level.coeff)).map(([low, high]) =>
      areaPrimitive(
        `gann:fill:${side}:${high.index}`,
        side === "price"
          ? boxPoints({ x: left, y: low.at }, { x: right, y: high.at })
          : boxPoints({ x: low.at, y: top }, { x: high.at, y: bottom }),
        levelFill(high.level.color, properties.fill)
      )
    );
  const fills = properties.fill.visible
    ? [...bands(prices, "price"), ...bands(times, "time")]
    : [];
  const priceLines = prices.map(({ level, index, at }) =>
    segmentPrimitive(
      `gann:price:${index}`,
      { x: left, y: at },
      { x: right, y: at },
      stroke(level)
    )
  );
  const timeLines = times.map(({ level, index, at }) =>
    segmentPrimitive(
      `gann:time:${index}`,
      { x: at, y: top },
      { x: at, y: bottom },
      stroke(level)
    )
  );
  // The diagonals in the colour of the outermost price level (unverified).
  const outer = byValue(visibleLevels(properties.priceLevels), ({ level }) =>
    Math.abs(level.coeff)
  ).pop();
  const angles =
    features.angles && properties.showAngles && outer !== undefined
      ? [
          segmentPrimitive(
            "gann:angle:0",
            box.origin,
            box.far,
            stroke(outer.level)
          ),
          segmentPrimitive(
            "gann:angle:1",
            { x: box.origin.x, y: box.far.y },
            { x: box.far.x, y: box.origin.y },
            stroke(outer.level)
          ),
        ]
      : [];
  const fans = features.fans
    ? visibleLevels(properties.fanLevels).flatMap(({ level, index }) => {
        const end = gannBoxFanEnd(box, level.coeff1, level.coeff2);
        return end === null
          ? []
          : [
              segmentPrimitive(
                `gann:fan:${index}`,
                box.origin,
                end,
                stroke(level)
              ),
            ];
      })
    : [];
  const arcs = features.arcs
    ? visibleLevels(properties.arcs).flatMap(({ level, index }) => {
        const points = gannBoxArcPoints(box, level.coeff1, level.coeff2);
        return points.length < 2
          ? []
          : [polylinePrimitive(`gann:arc:${index}`, points, stroke(level))];
      })
    : [];
  const labels = properties.showLabels
    ? [
        ...prices.map(({ level, index, at }) =>
          labelPrimitive(
            `gann:label:price:${index}`,
            { x: left - LEVEL_LABEL_GAP, y: at },
            coefficientText(level.coeff, false),
            labelStyle(level.color, LABEL_SIZE),
            "right",
            "middle"
          )
        ),
        ...times.map(({ level, index, at }) =>
          labelPrimitive(
            `gann:label:time:${index}`,
            { x: at, y: bottom + LEVEL_LABEL_GAP },
            coefficientText(level.coeff, false),
            labelStyle(level.color, LABEL_SIZE),
            "center",
            "top"
          )
        ),
      ]
    : [];
  return [
    ...fills,
    ...priceLines,
    ...timeLines,
    ...angles,
    ...fans,
    ...arcs,
    ...labels,
  ];
}

// ---------------------------------------------------------------------------------------------
// Fan
// ---------------------------------------------------------------------------------------------

/**
 * The direction of a Gann fan level from A: B sets the 1x1 line and a level's slope is the
 * 1x1 slope times `coeff2 / coeff1`.
 */
export function gannFanDirection(
  a: Coordinate,
  b: Coordinate,
  coeff1: number,
  coeff2: number
): Coordinate {
  return { x: (b.x - a.x) * coeff1, y: (b.y - a.y) * coeff2 };
}

/** The ratio label of a fan level: `1/8`, `2/1`. */
export function ratioText(
  level: Pick<DrawingRatioLevel, "coeff1" | "coeff2">
): string {
  return `${coefficientText(level.coeff1, false)}/${coefficientText(level.coeff2, false)}`;
}

function fanPrimitives(
  properties: GannProperties,
  frame: LevelToolFrame
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  const rays = visibleLevels(properties.fanLevels).flatMap((entry) => {
    const direction = gannFanDirection(
      a,
      b,
      entry.level.coeff1,
      entry.level.coeff2
    );
    const end = rayEnd(
      a,
      { x: a.x + direction.x, y: a.y + direction.y },
      frame
    );
    const length = Math.hypot(direction.x, direction.y);
    return end === null || length <= 0
      ? []
      : [
          {
            ...entry,
            end,
            label: {
              x: a.x + (direction.x / length) * (radius + LEVEL_LABEL_GAP),
              y: a.y + (direction.y / length) * (radius + LEVEL_LABEL_GAP),
            },
            steepness: Math.atan2(entry.level.coeff2, entry.level.coeff1),
          },
        ];
  });
  const fills = properties.fill.visible
    ? neighbours(byValue(rays, ({ steepness }) => steepness)).map(
        ([low, high]) =>
          areaPrimitive(
            `gann:fill:fan:${high.index}`,
            [a, low.end, high.end],
            levelFill(high.level.color, properties.fill)
          )
      )
    : [];
  const lines = rays.map(({ level, index, end }) =>
    segmentPrimitive(
      `gann:fan:${index}`,
      a,
      end,
      levelStroke(level.color, properties.levelsStroke)
    )
  );
  const labels = properties.showLabels
    ? rays.map(({ level, index, label }) =>
        labelPrimitive(
          `gann:label:fan:${index}`,
          label,
          ratioText(level),
          labelStyle(level.color, LABEL_SIZE),
          "center",
          "middle"
        )
      )
    : [];
  return [...fills, ...lines, ...labels];
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/**
 * What a Gann tool draws from its two points and properties, in drawing order (fills under
 * lines, labels on top). Lines catch the pointer; fills and labels do not.
 */
export function gannPrimitives(
  tool: GannTool,
  properties: GannProperties,
  frame: LevelToolFrame
): DrawingPrimitive[] {
  switch (tool) {
    case "gannFan":
      return fanPrimitives(properties, frame);
    case "gannBox":
    case "gannSquareFixed":
    case "gannSquare": {
      const box = gannBoxOf(tool, properties, frame);
      return box === null ? [] : boxPrimitives(tool, box, properties);
    }
  }
}
