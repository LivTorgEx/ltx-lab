import type { Coordinate } from "klinecharts";

import type { DrawingPrimitive } from "../figures";
import type {
  DrawingLevel,
  DrawingStroke,
  PitchforkProperties,
  PitchforkTool,
} from "../types";
import {
  bandPolygon,
  extendedSegment,
  type PaneBox,
  type TrendPrimitive,
} from "./lines";

function middle(a: Coordinate, b: Coordinate): Coordinate {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Where the median line starts (unverified):
 * - Pitchfork: the first point;
 * - Schiff: the first point's time, half way to the second point's price;
 * - Modified Schiff: half way between the first two points, in time and price;
 * - Inside: half way to the second point's time, at the first point's price (the kit icon's
 *   horizontal step).
 */
export function pitchforkOrigin(
  tool: PitchforkTool,
  p1: Coordinate,
  p2: Coordinate
): Coordinate {
  switch (tool) {
    case "pitchfork":
      return { ...p1 };
    case "schiffPitchfork":
      return { x: p1.x, y: (p1.y + p2.y) / 2 };
    case "modifiedSchiffPitchfork":
      return middle(p1, p2);
    case "insidePitchfork":
      return { x: (p1.x + p2.x) / 2, y: p1.y };
  }
}

/** One line of the fork: where it starts and a point further along it (px). */
export type ForkLine = { from: Coordinate; through: Coordinate };

/** The fork's lines: the median from the origin through the middle of the last two points. */
export type PitchforkLines = {
  origin: Coordinate;
  /** The middle of the second and third points. */
  pivot: Coordinate;
  median: ForkLine;
  /** The level at `coeff` on the second point's side (`upper`) and on the third's. */
  level: (coeff: number) => { upper: ForkLine; lower: ForkLine };
};

/**
 * The lines of a pitchfork at its three points (px): the median from the origin through the
 * middle of the second and third points, and each level parallel to it through
 * middle ± coeff × (second point − middle), so level 1 passes the second and third points.
 */
export function pitchforkLines(
  tool: PitchforkTool,
  p1: Coordinate,
  p2: Coordinate,
  p3: Coordinate
): PitchforkLines {
  const origin = pitchforkOrigin(tool, p1, p2);
  const pivot = middle(p2, p3);
  const dx = pivot.x - origin.x;
  const dy = pivot.y - origin.y;
  const hx = p2.x - pivot.x;
  const hy = p2.y - pivot.y;
  const along = (from: Coordinate): ForkLine => ({
    from,
    through: { x: from.x + dx, y: from.y + dy },
  });
  return {
    origin,
    pivot,
    median: { from: origin, through: pivot },
    level: (coeff) => ({
      upper: along({ x: pivot.x + coeff * hx, y: pivot.y + coeff * hy }),
      lower: along({ x: pivot.x - coeff * hx, y: pivot.y - coeff * hy }),
    }),
  };
}

function rayFigure(
  key: string,
  line: ForkLine,
  stroke: DrawingStroke,
  backwards: boolean,
  box: PaneBox
): DrawingPrimitive | null {
  const drawn = extendedSegment(line.from, line.through, backwards, true, box);
  return drawn === null
    ? null
    : {
        kind: "segment",
        key,
        from: drawn[0],
        to: drawn[1],
        stroke,
        events: true,
      };
}

function levelStroke(
  level: DrawingLevel,
  properties: PitchforkProperties
): DrawingStroke {
  return {
    color: level.color,
    width: properties.levelsStroke.width,
    style: properties.levelsStroke.style,
  };
}

/**
 * The fills between consecutive visible levels on each side of the median (the median is
 * the first edge), each in its outer level's colour at the fill opacity.
 */
function levelFills(
  lines: PitchforkLines,
  properties: PitchforkProperties,
  box: PaneBox
): DrawingPrimitive[] {
  if (!properties.fill.visible) {
    return [];
  }
  const visible = properties.levels
    .filter((level) => level.visible && level.coeff > 0)
    .sort((left, right) => left.coeff - right.coeff);
  const fills: DrawingPrimitive[] = [];
  visible.forEach((level, index) => {
    const inner = visible[index - 1]?.coeff ?? 0;
    const near = lines.level(inner);
    const far = lines.level(level.coeff);
    const fill = {
      visible: true,
      color: {
        ...level.color,
        opacity: level.color.opacity * properties.fill.opacity,
      },
    };
    (["upper", "lower"] as const).forEach((side) => {
      const points = bandPolygon(
        [near[side].from, near[side].through],
        [far[side].from, far[side].through],
        properties.extendLines,
        true,
        box
      );
      if (points.length >= 3) {
        fills.push({
          kind: "polygon",
          key: `fill:${level.coeff}:${side}`,
          points,
          fill,
          border: null,
          events: false,
        });
      }
    });
  });
  return fills;
}

/**
 * A pitchfork's shapes at its points (px), in drawing order: the fills between the levels,
 * the level lines (rays from the second and third points' line, forward to the pane's edge,
 * also backwards with "Extend lines"), the median, the line between the second and third
 * points and, when the origin is not the first point, the line from the first point to it.
 * While the third point is not placed, the line from the first to the second point.
 */
export function pitchforkPrimitives(
  tool: PitchforkTool,
  properties: PitchforkProperties,
  points: readonly Coordinate[],
  box: PaneBox
): TrendPrimitive[] {
  const [p1, p2, p3] = points;
  if (p1 === undefined || p2 === undefined) {
    return [];
  }
  const median = properties.median;
  if (p3 === undefined) {
    return [
      {
        kind: "segment",
        key: "handle",
        from: { ...p1 },
        to: { ...p2 },
        stroke: median.stroke,
        events: true,
      },
    ];
  }
  const lines = pitchforkLines(tool, p1, p2, p3);
  const primitives: TrendPrimitive[] = [...levelFills(lines, properties, box)];
  properties.levels.forEach((level, index) => {
    if (!level.visible) {
      return;
    }
    const { upper, lower } = lines.level(level.coeff);
    const stroke = levelStroke(level, properties);
    [
      rayFigure(
        `level:${index}:upper`,
        upper,
        stroke,
        properties.extendLines,
        box
      ),
      rayFigure(
        `level:${index}:lower`,
        lower,
        stroke,
        properties.extendLines,
        box
      ),
    ].forEach((figure) => {
      if (figure !== null) {
        primitives.push(figure);
      }
    });
  });
  if (median.visible) {
    const ray = rayFigure(
      "median",
      lines.median,
      median.stroke,
      properties.extendLines,
      box
    );
    if (ray !== null) {
      primitives.push(ray);
    }
    primitives.push({
      kind: "segment",
      key: "base",
      from: { ...p2 },
      to: { ...p3 },
      stroke: median.stroke,
      events: true,
    });
    if (tool !== "pitchfork") {
      primitives.push({
        kind: "segment",
        key: "origin",
        from: { ...p1 },
        to: { ...lines.origin },
        stroke: median.stroke,
        events: true,
      });
    }
  }
  return primitives;
}
