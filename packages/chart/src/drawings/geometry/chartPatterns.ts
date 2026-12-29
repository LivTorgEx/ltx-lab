import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type {
  DrawingStroke,
  DrawingTextStyle,
  PatternProperties,
  PatternTool,
} from "../types";

// ---------------------------------------------------------------------------------------------
// What the Patterns group shares (chart patterns, Elliott waves, cycles)
// ---------------------------------------------------------------------------------------------

/** The size of the pane a drawing is drawn on (px). */
export type PaneSize = { width: number; height: number };

/**
 * The points of a drawing placed so far, in click order: their pixels on the pane and their
 * prices. While a drawing is drawn there are fewer than its tool's count.
 */
export type PlacedPoints = {
  coordinates: readonly Coordinate[];
  values: readonly number[];
};

/** Space between a point and its label (px, unverified). */
export const POINT_LABEL_GAP = 6;

/**
 * Whether the point at `index` is a top of the line through the points: not below the points
 * next to it on the screen. A top's label goes above it, any other point's below.
 */
export function isTopPoint(
  coordinates: readonly Coordinate[],
  index: number
): boolean {
  const point = coordinates[index];
  if (point === undefined) {
    return false;
  }
  const before = coordinates[index - 1];
  const after = coordinates[index + 1];
  return (
    (before === undefined || point.y <= before.y) &&
    (after === undefined || point.y <= after.y)
  );
}

/** A label above (`above`) or below a point, centred on it. It takes no pointer events. */
export function pointLabel(
  key: string,
  at: Coordinate,
  text: string,
  style: DrawingTextStyle,
  above: boolean
): DrawingPrimitive {
  return {
    kind: "text",
    key,
    at: { x: at.x, y: above ? at.y - POINT_LABEL_GAP : at.y + POINT_LABEL_GAP },
    text,
    style,
    align: "center",
    baseline: above ? "bottom" : "top",
    background: null,
    border: null,
    padding: 0,
    events: false,
  };
}

/** The line through the placed points (from two points on), or none. */
export function wavePrimitives(
  key: string,
  coordinates: readonly Coordinate[],
  stroke: DrawingStroke
): DrawingPrimitive[] {
  return coordinates.length < 2
    ? []
    : [{ kind: "polyline", key, points: coordinates, stroke, events: true }];
}

/**
 * Where the lines through `p1`–`p2` and `q1`–`q2` cross, with the crossing's place along each
 * (`t`: 0 at `p1`, 1 at `p2`; `u`: 0 at `q1`, 1 at `q2`); `null` for parallel lines.
 */
export function lineCrossing(
  p1: Coordinate,
  p2: Coordinate,
  q1: Coordinate,
  q2: Coordinate
): { at: Coordinate; t: number; u: number } | null {
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const sx = q2.x - q1.x;
  const sy = q2.y - q1.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-9) {
    return null;
  }
  const qx = q1.x - p1.x;
  const qy = q1.y - p1.y;
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  return { at: { x: p1.x + t * rx, y: p1.y + t * ry }, t, u };
}

// ---------------------------------------------------------------------------------------------
// Chart patterns: what each tool draws
// ---------------------------------------------------------------------------------------------

/** Two points of a pattern (indexes in click order). */
export type PatternPointPair = readonly [number, number];

/**
 * A ratio a pattern shows: the price length of `leg` divided by that of `base`, written on the
 * dashed line that joins the points `line`. The two legs share a point; the line joins their
 * other ends (TradingView XABCD help: "BC … shown along the line AC").
 */
export type PatternRatio = {
  key: string;
  line: PatternPointPair;
  leg: PatternPointPair;
  base: PatternPointPair;
};

/**
 * What a chart pattern draws besides the line through its points:
 * - `labels`: each point's label, `null` for none;
 * - `triangles`: filled triangles (point indexes);
 * - `ratios`: the leg ratios on dashed lines;
 * - `outline`: the head and shoulders neckline, or the triangle pattern's sides that run to
 *   their apex;
 * - `fill`: whether it has a Background (the Settings dialog shows it only then).
 */
export type ChartPatternFeatures = {
  tool: PatternTool;
  labels: readonly (string | null)[];
  triangles: readonly (readonly [number, number, number])[];
  ratios: readonly PatternRatio[];
  outline: "none" | "neckline" | "converging_sides";
  fill: boolean;
};

const XABCD_LABELS = ["X", "A", "B", "C", "D"] as const;
const ABCD_LABELS = ["A", "B", "C", "D"] as const;

/**
 * The chart patterns of the Patterns group, as in TradingView. Points, labels, ratios and
 * fills come from TradingView's tool help pages (XABCD, Cypher, ABCD, Triangle pattern, Three
 * drives pattern) where they say it; the dashed-line placement of the ratios the pages leave
 * open, the head and shoulders shape and the three drives point roles are unverified. Every
 * value sits in this table, so a later change edits one place.
 */
export const CHART_PATTERN_FEATURES: {
  readonly [Tool in PatternTool]: ChartPatternFeatures & { tool: Tool };
} = {
  // XA, AB, BC, CD; AB/XA on XB, BC/AB on AC, CD/BC on BD, AD/XA on XD.
  xabcdPattern: {
    tool: "xabcdPattern",
    labels: XABCD_LABELS,
    triangles: [
      [0, 1, 2],
      [2, 3, 4],
    ],
    ratios: [
      { key: "XB", line: [0, 2], leg: [1, 2], base: [0, 1] },
      { key: "AC", line: [1, 3], leg: [2, 3], base: [1, 2] },
      { key: "BD", line: [2, 4], leg: [3, 4], base: [2, 3] },
      { key: "XD", line: [0, 4], leg: [1, 4], base: [0, 1] },
    ],
    outline: "none",
    fill: true,
  },
  // TradingView Cypher help: B retraces XA, C extends XA (XC/XA), D retraces XC (CD/XC).
  cypherPattern: {
    tool: "cypherPattern",
    labels: XABCD_LABELS,
    triangles: [
      [0, 1, 2],
      [2, 3, 4],
    ],
    ratios: [
      { key: "XB", line: [0, 2], leg: [1, 2], base: [0, 1] },
      { key: "AC", line: [1, 3], leg: [0, 3], base: [0, 1] },
      { key: "XD", line: [0, 4], leg: [3, 4], base: [0, 3] },
    ],
    outline: "none",
    fill: true,
  },
  // Left base, left shoulder, neck, head, neck, right shoulder, right base.
  headAndShoulders: {
    tool: "headAndShoulders",
    labels: [null, "Left Shoulder", null, "Head", null, "Right Shoulder", null],
    triangles: [],
    ratios: [],
    outline: "neckline",
    fill: true,
  },
  // CD/BC on BD, BC/AB on AC; no background (TradingView ABCD help: Label and Border only).
  abcdPattern: {
    tool: "abcdPattern",
    labels: ABCD_LABELS,
    triangles: [],
    ratios: [
      { key: "AC", line: [0, 2], leg: [1, 2], base: [0, 1] },
      { key: "BD", line: [1, 3], leg: [2, 3], base: [1, 2] },
    ],
    outline: "none",
    fill: false,
  },
  // A and C on one side, B and D on the other; the lines AC and BD run to the apex.
  trianglePattern: {
    tool: "trianglePattern",
    labels: ABCD_LABELS,
    triangles: [],
    ratios: [],
    outline: "converging_sides",
    fill: true,
  },
  // Start, drive 1, retracement A, drive 2, retracement C, drive 3, end (TradingView docs:
  // points 1, A, 2, C, 3).
  threeDrives: {
    tool: "threeDrives",
    labels: [null, "1", "A", "2", "C", "3", null],
    triangles: [],
    ratios: [
      { key: "1A", line: [0, 2], leg: [1, 2], base: [0, 1] },
      { key: "A2", line: [1, 3], leg: [2, 3], base: [1, 2] },
      { key: "2C", line: [2, 4], leg: [3, 4], base: [2, 3] },
      { key: "C3", line: [3, 5], leg: [4, 5], base: [3, 4] },
    ],
    outline: "none",
    fill: false,
  },
};

/** Decimals of a shown ratio (unverified). */
const RATIO_DIGITS = 3;

/** Width and style of the ratio lines, in the pattern's line colour (unverified). */
const RATIO_LINE = { width: 1, style: "dashed" } as const;

/** An apex more than this many pane widths away counts as none (the sides are near parallel). */
const MAX_APEX_WIDTHS = 50;

/**
 * The ratio of the price length of `leg` to that of `base`; `null` while a point is not
 * placed or when `base` has no length.
 */
export function legRatio(
  values: readonly number[],
  leg: PatternPointPair,
  base: PatternPointPair
): number | null {
  const [l0, l1] = [values[leg[0]], values[leg[1]]];
  const [b0, b1] = [values[base[0]], values[base[1]]];
  if (
    l0 === undefined ||
    l1 === undefined ||
    b0 === undefined ||
    b1 === undefined
  ) {
    return null;
  }
  const baseLength = Math.abs(b1 - b0);
  return baseLength > 0 ? Math.abs(l1 - l0) / baseLength : null;
}

/** A ratio as the pattern writes it (three decimals, unverified). */
export function ratioText(ratio: number): string {
  return ratio.toFixed(RATIO_DIGITS);
}

/** The y of the line through `a` and `b` at `x` (`a.y` for a vertical line). */
function yOnLine(a: Coordinate, b: Coordinate, x: number): number {
  return b.x === a.x ? a.y : a.y + ((x - a.x) * (b.y - a.y)) / (b.x - a.x);
}

function polygon(
  key: string,
  points: readonly Coordinate[],
  properties: PatternProperties
): DrawingPrimitive {
  return {
    kind: "polygon",
    key,
    points,
    fill: properties.fill,
    border: null,
    events: true,
  };
}

function segment(
  key: string,
  from: Coordinate,
  to: Coordinate,
  stroke: DrawingStroke
): DrawingPrimitive {
  return { kind: "segment", key, from, to, stroke, events: true };
}

/**
 * A head and shoulders' neckline through the two necks (points 2 and 4), from where it
 * crosses the left base leg (points 0–1) to where it crosses the right one (points 5–6). A
 * leg that does not reach it ends the neckline at that leg's base, or at the last placed point
 * while it is drawn.
 */
export type Neckline = {
  from: Coordinate;
  to: Coordinate;
  /** The neckline meets the left base leg (else it starts below the left base). */
  leftCrossing: boolean;
  rightCrossing: boolean;
};

function crossingOnLeg(
  start: Coordinate | undefined,
  end: Coordinate | undefined,
  neckA: Coordinate,
  neckB: Coordinate
): Coordinate | null {
  if (start === undefined || end === undefined) {
    return null;
  }
  const crossing = lineCrossing(start, end, neckA, neckB);
  return crossing !== null && crossing.t >= 0 && crossing.t <= 1
    ? crossing.at
    : null;
}

/** The neckline of a head and shoulders, or `null` until both necks are placed. */
export function headAndShouldersNeckline(
  coordinates: readonly Coordinate[]
): Neckline | null {
  const [p0, p1, p2, , p4, p5, p6] = coordinates;
  if (p2 === undefined || p4 === undefined) {
    return null;
  }
  const left = crossingOnLeg(p0, p1, p2, p4);
  const right = crossingOnLeg(p5, p6, p2, p4);
  const leftX = p0?.x ?? p2.x;
  const rightX = p6?.x ?? p5?.x ?? p4.x;
  return {
    from: left ?? { x: leftX, y: yOnLine(p2, p4, leftX) },
    to: right ?? { x: rightX, y: yOnLine(p2, p4, rightX) },
    leftCrossing: left !== null,
    rightCrossing: right !== null,
  };
}

function headAndShouldersPrimitives(
  properties: PatternProperties,
  coordinates: readonly Coordinate[]
): { fills: DrawingPrimitive[]; outline: DrawingPrimitive[] } {
  const neckline = headAndShouldersNeckline(coordinates);
  const [p0, p1, p2, p3, p4, p5, p6] = coordinates;
  if (neckline === null || p1 === undefined || p2 === undefined) {
    return { fills: [], outline: [] };
  }
  const fills: DrawingPrimitive[] = [];
  if (properties.fill.visible) {
    const leftBase = neckline.leftCrossing || p0 === undefined ? [] : [p0];
    fills.push(
      polygon("fill:left", [neckline.from, ...leftBase, p1, p2], properties)
    );
    if (p3 !== undefined && p4 !== undefined) {
      fills.push(polygon("fill:head", [p2, p3, p4], properties));
      if (p5 !== undefined) {
        const rightBase =
          neckline.rightCrossing || p6 === undefined ? [] : [p6];
        fills.push(
          polygon("fill:right", [p4, p5, ...rightBase, neckline.to], properties)
        );
      }
    }
  }
  return {
    fills,
    outline: [
      segment("neckline", neckline.from, neckline.to, properties.stroke),
    ],
  };
}

/**
 * The sides of a triangle pattern: the lines AC and BD, run on to their apex when they meet
 * ahead of C and D, else between the drawn points.
 */
export type TriangleSides = {
  /** The apex, `null` when the sides do not meet ahead of C and D. */
  apex: Coordinate | null;
  /** The area between the sides: A, the apex (or C and D), B. */
  area: readonly Coordinate[];
  upper: readonly [Coordinate, Coordinate];
  lower: readonly [Coordinate, Coordinate];
};

/** The sides of a triangle pattern, or `null` until its four points are placed. */
export function triangleSides(
  coordinates: readonly Coordinate[],
  pane: PaneSize
): TriangleSides | null {
  const [a, b, c, d] = coordinates;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined
  ) {
    return null;
  }
  const crossing = lineCrossing(a, c, b, d);
  const reach = MAX_APEX_WIDTHS * Math.max(pane.width, 1);
  const apex =
    crossing !== null &&
    crossing.t >= 1 &&
    crossing.u >= 1 &&
    Math.abs(crossing.at.x - a.x) <= reach
      ? crossing.at
      : null;
  return apex === null
    ? { apex, area: [a, c, d, b], upper: [a, c], lower: [b, d] }
    : { apex, area: [a, apex, b], upper: [a, apex], lower: [b, apex] };
}

function triangleSidesPrimitives(
  properties: PatternProperties,
  coordinates: readonly Coordinate[],
  pane: PaneSize
): { fills: DrawingPrimitive[]; outline: DrawingPrimitive[] } {
  const sides = triangleSides(coordinates, pane);
  if (sides === null) {
    return { fills: [], outline: [] };
  }
  return {
    fills: properties.fill.visible
      ? [polygon("fill:triangle", sides.area, properties)]
      : [],
    outline: [
      segment("side:AC", sides.upper[0], sides.upper[1], properties.stroke),
      segment("side:BD", sides.lower[0], sides.lower[1], properties.stroke),
    ],
  };
}

/** Whether a labelled point sits above its neckline (or is a top without one). */
function labelAbove(
  features: ChartPatternFeatures,
  coordinates: readonly Coordinate[],
  index: number
): boolean {
  const point = coordinates[index];
  if (features.outline === "neckline" && point !== undefined) {
    const neckline = headAndShouldersNeckline(coordinates);
    if (neckline !== null) {
      return point.y <= yOnLine(neckline.from, neckline.to, point.x);
    }
  }
  return isTopPoint(coordinates, index);
}

/**
 * What a chart pattern draws, in drawing order: the background, the neckline or the sides,
 * the ratio lines, the line through the points, then the point labels and the ratios. While
 * the pattern is drawn, each part appears once its points are placed.
 */
export function chartPatternPrimitives(
  tool: PatternTool,
  properties: PatternProperties,
  points: PlacedPoints,
  pane: PaneSize
): DrawingPrimitive[] {
  const features: ChartPatternFeatures = CHART_PATTERN_FEATURES[tool];
  const { coordinates, values } = points;

  let shape: { fills: DrawingPrimitive[]; outline: DrawingPrimitive[] } = {
    fills: [],
    outline: [],
  };
  switch (features.outline) {
    case "neckline":
      shape = headAndShouldersPrimitives(properties, coordinates);
      break;
    case "converging_sides":
      shape = triangleSidesPrimitives(properties, coordinates, pane);
      break;
    case "none":
      break;
  }

  const triangleFills: DrawingPrimitive[] =
    features.fill && properties.fill.visible
      ? features.triangles.flatMap(([i, j, k], index) => {
          const [p, q, r] = [coordinates[i], coordinates[j], coordinates[k]];
          return p === undefined || q === undefined || r === undefined
            ? []
            : [polygon(`fill:${index}`, [p, q, r], properties)];
        })
      : [];
  const fills = features.fill ? [...triangleFills, ...shape.fills] : [];

  const ratioStroke: DrawingStroke = {
    color: properties.stroke.color,
    ...RATIO_LINE,
  };
  const ratioLines: DrawingPrimitive[] = [];
  const ratioTexts: DrawingPrimitive[] = [];
  features.ratios.forEach(({ key, line, leg, base }) => {
    const from = coordinates[line[0]];
    const to = coordinates[line[1]];
    const ratio = legRatio(values, leg, base);
    if (from === undefined || to === undefined || ratio === null) {
      return;
    }
    ratioLines.push({
      kind: "segment",
      key: `ratio-line:${key}`,
      from,
      to,
      stroke: ratioStroke,
      events: true,
    });
    if (properties.showRatios) {
      ratioTexts.push({
        kind: "text",
        key: `ratio:${key}`,
        at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        text: ratioText(ratio),
        style: properties.textStyle,
        align: "center",
        baseline: "middle",
        background: null,
        border: null,
        padding: 0,
        events: false,
      });
    }
  });

  const labels = features.labels.flatMap((label, index) => {
    const at = coordinates[index];
    return label === null || at === undefined
      ? []
      : [
          pointLabel(
            `label:${index}`,
            at,
            label,
            properties.textStyle,
            labelAbove(features, coordinates, index)
          ),
        ];
  });

  return [
    ...fills,
    ...shape.outline,
    ...ratioLines,
    ...wavePrimitives("wave", coordinates, properties.stroke),
    ...labels,
    ...ratioTexts,
  ];
}
