import type { Coordinate } from "klinecharts";

import { themeColor } from "../../display/chartColor";
import {
  PRICE_LABEL_PADDING,
  PRICE_LABEL_TEXT_SIZE,
} from "../../display/priceScaleLabels";
import type { ChartColor } from "../../types/client/color";
import type { DrawingPrimitive } from "../figures";
import type {
  ChartDrawingPoint,
  DrawingFill,
  DrawingHorzAlign,
  DrawingStroke,
  DrawingText,
  DrawingTextStyle,
  DrawingVertAlign,
  LevelLineProperties,
  LevelLineTool,
  SegmentProperties,
  SegmentStats,
  SegmentTool,
} from "../types";

/** The trend tools of the LINES section (the Arrow segment belongs to the shapes). */
export type LineTool = Exclude<SegmentTool, "arrow"> | LevelLineTool;

/** The area of the pane a drawing is drawn in (px, from its top left corner). */
export type PaneBox = { width: number; height: number };

/**
 * Text drawn along a line: turned by `angle` (radians, clockwise as canvas angles) around
 * `at`. `align` and `baseline` place the text box edge at `at` in the turned frame (a
 * `bottom` baseline puts the text above the line). Lines of a multiline text stack away
 * from the line. Takes no pointer events.
 */
export type RotatedTextPrimitive = {
  kind: "rotated_text";
  key: string;
  at: Coordinate;
  angle: number;
  text: string;
  style: DrawingTextStyle;
  align: DrawingHorzAlign;
  baseline: DrawingVertAlign;
};

/** A shape of the trend tools: the shared primitives and text along a line. */
export type TrendPrimitive = DrawingPrimitive | RotatedTextPrimitive;

/** The width (px) of `text` drawn in `style`. */
export type TextMeasure = (text: string, style: DrawingTextStyle) => number;

// ---------------------------------------------------------------------------------------------
// Extending and clipping
// ---------------------------------------------------------------------------------------------

/**
 * The line through `a` and `b`, extended far past `a` (extend left) and past `b` (extend
 * right; unverified: TradingView extends a trend line beyond its first and its second point).
 * The far ends lie outside `box` whatever the line's position; a point line stays as it is.
 */
export function farLine(
  a: Coordinate,
  b: Coordinate,
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): [Coordinate, Coordinate] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0 || (!extendLeft && !extendRight)) {
    return [{ ...a }, { ...b }];
  }
  const reach =
    (box.width +
      box.height +
      Math.abs(a.x) +
      Math.abs(a.y) +
      Math.abs(b.x) +
      Math.abs(b.y)) /
      length +
    1;
  return [
    extendLeft ? { x: a.x - dx * reach, y: a.y - dy * reach } : { ...a },
    extendRight ? { x: b.x + dx * reach, y: b.y + dy * reach } : { ...b },
  ];
}

/** The part of the segment inside `box` (Liang–Barsky); `null` when none is. */
export function clipSegment(
  from: Coordinate,
  to: Coordinate,
  box: PaneBox
): [Coordinate, Coordinate] | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let enter = 0;
  let exit = 1;
  const edges: readonly (readonly [number, number])[] = [
    [-dx, from.x],
    [dx, box.width - from.x],
    [-dy, from.y],
    [dy, box.height - from.y],
  ];
  for (const [direction, distance] of edges) {
    if (direction === 0) {
      if (distance < 0) {
        return null;
      }
      continue;
    }
    const t = distance / direction;
    if (direction < 0) {
      if (t > exit) {
        return null;
      }
      enter = Math.max(enter, t);
    } else {
      if (t < enter) {
        return null;
      }
      exit = Math.min(exit, t);
    }
  }
  return [
    { x: from.x + enter * dx, y: from.y + enter * dy },
    { x: from.x + exit * dx, y: from.y + exit * dy },
  ];
}

/**
 * The drawn part of the line `a`–`b`: the segment itself, or with an extension the part of
 * the extended line inside `box` (`null` when it misses the pane).
 */
export function extendedSegment(
  a: Coordinate,
  b: Coordinate,
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): [Coordinate, Coordinate] | null {
  if (!extendLeft && !extendRight) {
    return [{ ...a }, { ...b }];
  }
  const [from, to] = farLine(a, b, extendLeft, extendRight, box);
  return clipSegment(from, to, box);
}

type ClipEdge = {
  inside: (point: Coordinate) => boolean;
  cross: (from: Coordinate, to: Coordinate) => Coordinate;
};

function crossAtX(from: Coordinate, to: Coordinate, x: number): Coordinate {
  const t = (x - from.x) / (to.x - from.x);
  return { x, y: from.y + t * (to.y - from.y) };
}

function crossAtY(from: Coordinate, to: Coordinate, y: number): Coordinate {
  const t = (y - from.y) / (to.y - from.y);
  return { x: from.x + t * (to.x - from.x), y };
}

/** The part of a polygon inside `box` (Sutherland–Hodgman); fewer than 3 points when none. */
export function clipPolygon(
  points: readonly Coordinate[],
  box: PaneBox
): Coordinate[] {
  const edges: readonly ClipEdge[] = [
    { inside: (p) => p.x >= 0, cross: (a, b) => crossAtX(a, b, 0) },
    {
      inside: (p) => p.x <= box.width,
      cross: (a, b) => crossAtX(a, b, box.width),
    },
    { inside: (p) => p.y >= 0, cross: (a, b) => crossAtY(a, b, 0) },
    {
      inside: (p) => p.y <= box.height,
      cross: (a, b) => crossAtY(a, b, box.height),
    },
  ];
  let result: Coordinate[] = points.map((point) => ({ ...point }));
  for (const edge of edges) {
    const input = result;
    result = [];
    input.forEach((current, index) => {
      const previous = input[(index + input.length - 1) % input.length];
      if (previous === undefined) {
        return;
      }
      const currentIn = edge.inside(current);
      const previousIn = edge.inside(previous);
      if (currentIn) {
        if (!previousIn) {
          result.push(edge.cross(previous, current));
        }
        result.push(current);
      } else if (previousIn) {
        result.push(edge.cross(previous, current));
      }
    });
  }
  return result;
}

/** A filled area between two lines: their far ends, clipped to the pane when extended. */
export function bandPolygon(
  first: readonly [Coordinate, Coordinate],
  second: readonly [Coordinate, Coordinate],
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): Coordinate[] {
  const [a, b] = farLine(first[0], first[1], extendLeft, extendRight, box);
  const [c, d] = farLine(second[0], second[1], extendLeft, extendRight, box);
  const polygon = [a, b, d, c];
  return extendLeft || extendRight ? clipPolygon(polygon, box) : polygon;
}

// ---------------------------------------------------------------------------------------------
// Text along a line
// ---------------------------------------------------------------------------------------------

/** Space between a line and its text (px, unverified). */
export const LINE_TEXT_GAP = 4;

/**
 * The text of a line from `a` to `b`, or `null` when it is empty. It reads left to right
 * (a vertical line: upwards); `horzAlign` puts it at the left end, the middle or the right
 * end, `vertAlign` above (`bottom`), on (`middle`) or below (`top`) the line.
 */
export function lineText(
  key: string,
  text: DrawingText,
  a: Coordinate,
  b: Coordinate
): RotatedTextPrimitive | null {
  if (text.content === "") {
    return null;
  }
  const aFirst = a.x < b.x || (a.x === b.x && a.y >= b.y);
  const left = aFirst ? a : b;
  const right = aFirst ? b : a;
  const angle = Math.atan2(right.y - left.y, right.x - left.x);
  const anchor =
    text.horzAlign === "left"
      ? left
      : text.horzAlign === "right"
        ? right
        : { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const offset =
    text.vertAlign === "bottom"
      ? -LINE_TEXT_GAP
      : text.vertAlign === "top"
        ? LINE_TEXT_GAP
        : 0;
  return {
    kind: "rotated_text",
    key,
    at: {
      x: anchor.x - Math.sin(angle) * offset,
      y: anchor.y + Math.cos(angle) * offset,
    },
    angle,
    text: text.content,
    style: text.style,
    align: text.horzAlign,
    baseline: text.vertAlign,
  };
}

// ---------------------------------------------------------------------------------------------
// Trend line stats
// ---------------------------------------------------------------------------------------------

/** What the stats of a segment are computed from. */
export type SegmentMeasureInput = {
  from: ChartDrawingPoint;
  to: ChartDrawingPoint;
  fromPixel: Coordinate;
  toPixel: Coordinate;
  /** Bars from the first point to the second (negative when it is earlier). */
  bars: number;
  /** The symbol's price tick; `null` when the symbol has none. */
  tickSize: number | null;
};

/** The values the stats of a segment show, from its first point to its second. */
export type SegmentMeasures = {
  priceChange: number;
  /** `null` when the first price is 0. */
  percentChange: number | null;
  /** Whole ticks; `null` without a tick size (the stat is then not shown). */
  ticks: number | null;
  bars: number;
  /** Milliseconds. */
  duration: number;
  /** Length on the screen (px). */
  distance: number;
  /** Screen angle (degrees, counter-clockwise from the right). */
  angle: number;
};

export function segmentMeasures(input: SegmentMeasureInput): SegmentMeasures {
  const priceChange = input.to.value - input.from.value;
  const dx = input.toPixel.x - input.fromPixel.x;
  const dy = input.toPixel.y - input.fromPixel.y;
  const tick = input.tickSize;
  return {
    priceChange,
    percentChange:
      input.from.value === 0
        ? null
        : (priceChange / Math.abs(input.from.value)) * 100,
    ticks: tick === null || tick <= 0 ? null : Math.round(priceChange / tick),
    bars: input.bars,
    duration: input.to.timestamp - input.from.timestamp,
    distance: Math.hypot(dx, dy),
    angle: dx === 0 && dy === 0 ? 0 : (Math.atan2(-dy, dx) * 180) / Math.PI,
  };
}

const DURATION_UNITS: readonly (readonly [string, number])[] = [
  ["d", 86_400],
  ["h", 3_600],
  ["m", 60],
  ["s", 1],
];

/**
 * A time span in its two largest units (unverified): "1d 10h", "45m", "-2h 5m"; "0s" for none.
 */
export function formatDuration(milliseconds: number): string {
  const sign = milliseconds < 0 ? "-" : "";
  let rest = Math.round(Math.abs(milliseconds) / 1000);
  const counts = DURATION_UNITS.map(([unit, size]) => {
    const count = Math.floor(rest / size);
    rest -= count * size;
    return { unit, count };
  });
  const first = counts.findIndex(({ count }) => count > 0);
  if (first < 0) {
    return "0s";
  }
  const parts = counts
    .slice(first, first + 2)
    .filter(({ count }, index) => index === 0 || count > 0)
    .map(({ unit, count }) => `${count}${unit}`);
  return `${sign}${parts.join(" ")}`;
}

/**
 * The rows of a segment's stats box (formats unverified): the price row
 * ("12.50 (2.04%) 1250": price range, percent change, ticks), the time row ("24 bars, 1d"),
 * and the shape row ("152 px, 45.00°"). Only the stats that are on (and a tick count with a
 * tick size) show; empty rows are left out.
 */
export function segmentStatsRows(
  stats: SegmentStats,
  measures: SegmentMeasures,
  formatPrice: (price: number) => string
): string[] {
  const price: string[] = [];
  if (stats.priceRange) {
    price.push(formatPrice(measures.priceChange));
  }
  if (stats.percentChange && measures.percentChange !== null) {
    const percent = `${measures.percentChange.toFixed(2)}%`;
    price.push(stats.priceRange ? `(${percent})` : percent);
  }
  if (stats.ticksChange && measures.ticks !== null) {
    price.push(String(measures.ticks));
  }
  const time: string[] = [];
  if (stats.barsRange) {
    time.push(`${measures.bars} bars`);
  }
  if (stats.dateTimeRange) {
    time.push(formatDuration(measures.duration));
  }
  const shape: string[] = [];
  if (stats.distance) {
    shape.push(`${Math.round(measures.distance)} px`);
  }
  if (stats.angle) {
    shape.push(`${measures.angle.toFixed(2)}°`);
  }
  return [price.join(" "), time.join(", "), shape.join(", ")].filter(
    (row) => row !== ""
  );
}

/**
 * Whether a segment shows its stats: one of them is on, and "Always show stats" is on or the
 * line is selected or being drawn.
 */
export function segmentStatsShown(
  properties: Pick<SegmentProperties, "stats" | "alwaysShowStats">,
  state: { selected: boolean; inProgress: boolean }
): boolean {
  const hasRows = Object.values(properties.stats).some((on) => on);
  return (
    hasRows &&
    (properties.alwaysShowStats || state.selected || state.inProgress)
  );
}

/** Text of the stats box (unverified). */
export const STATS_TEXT_STYLE: DrawingTextStyle = {
  color: themeColor("foreground"),
  size: 12,
  bold: false,
  italic: false,
};
const STATS_BACKGROUND: DrawingFill = {
  visible: true,
  color: themeColor("background", 0.85),
};
/** Space inside the stats box (px, unverified). */
const STATS_PADDING = 6;
/** Space between two rows (px, unverified). */
const STATS_ROW_GAP = 4;
/** Distance of the box from its point (px, unverified). */
const STATS_OFFSET = 10;

/**
 * The stats box of a segment from `a` to `b`: below its left point, its middle or its right
 * point (`position`), beside the point, kept inside the pane. A box with a border in the
 * line's colour and one text row per stats row; it takes no pointer events.
 */
export function statsBoxPrimitives(
  rows: readonly string[],
  a: Coordinate,
  b: Coordinate,
  position: DrawingHorzAlign,
  color: ChartColor,
  box: PaneBox,
  measure: TextMeasure
): DrawingPrimitive[] {
  if (rows.length === 0) {
    return [];
  }
  const rowHeight = STATS_TEXT_STYLE.size + STATS_ROW_GAP;
  const width =
    Math.max(...rows.map((row) => measure(row, STATS_TEXT_STYLE))) +
    2 * STATS_PADDING;
  const height = rows.length * rowHeight - STATS_ROW_GAP + 2 * STATS_PADDING;
  const left = a.x <= b.x ? a : b;
  const right = a.x <= b.x ? b : a;
  const anchor =
    position === "left"
      ? left
      : position === "right"
        ? right
        : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const preferredX =
    position === "left"
      ? anchor.x - STATS_OFFSET - width
      : position === "right"
        ? anchor.x + STATS_OFFSET
        : anchor.x - width / 2;
  const x = Math.max(0, Math.min(box.width - width, preferredX));
  const y = Math.max(0, Math.min(box.height - height, anchor.y + STATS_OFFSET));
  const background: DrawingPrimitive = {
    kind: "polygon",
    key: "stats:box",
    points: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
    fill: STATS_BACKGROUND,
    border: { color, width: 1, style: "solid" },
    events: false,
  };
  const texts = rows.map(
    (row, index): DrawingPrimitive => ({
      kind: "text",
      key: `stats:${index}`,
      at: { x: x + STATS_PADDING, y: y + STATS_PADDING + index * rowHeight },
      text: row,
      style: STATS_TEXT_STYLE,
      align: "left",
      baseline: "top",
      background: null,
      border: null,
      padding: 0,
      events: false,
    })
  );
  return [background, ...texts];
}

// ---------------------------------------------------------------------------------------------
// Segments: trendline, ray, info line, extended line, trend angle (and the arrow)
// ---------------------------------------------------------------------------------------------

/**
 * Length of an arrow head (px): the larger of a minimum and a multiple of the width
 * (unverified).
 */
export function arrowHeadLength(width: number): number {
  return Math.max(8, 4 * width);
}

/** Half angle of an arrow head (unverified). */
const ARROW_HALF_ANGLE = Math.PI / 6;

/** An open arrow head at `tip`, pointing away from `tail`; `null` for a point line. */
export function arrowHead(
  key: string,
  tip: Coordinate,
  tail: Coordinate,
  stroke: DrawingStroke
): DrawingPrimitive | null {
  const dx = tip.x - tail.x;
  const dy = tip.y - tail.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return null;
  }
  const ux = dx / length;
  const uy = dy / length;
  const size = arrowHeadLength(stroke.width);
  const wing = (turn: number): Coordinate => ({
    x: tip.x - size * (ux * Math.cos(turn) - uy * Math.sin(turn)),
    y: tip.y - size * (ux * Math.sin(turn) + uy * Math.cos(turn)),
  });
  return {
    kind: "polyline",
    key,
    points: [wing(ARROW_HALF_ANGLE), { ...tip }, wing(-ARROW_HALF_ANGLE)],
    stroke: { ...stroke, style: "solid" },
    events: true,
  };
}

/** Radius of the trend angle's arc (px, unverified). */
export const TREND_ANGLE_ARC_RADIUS = 40;
const TREND_ANGLE_LABEL_GAP = 6;
const MIDDLE_POINT_RADIUS = 3;

/**
 * The trend angle's parts: a dashed horizontal reference from `a` (as long as the line), the
 * arc from it to the line and the screen angle ("26.57°") beside the arc.
 */
export function trendAnglePrimitives(
  a: Coordinate,
  b: Coordinate,
  stroke: DrawingStroke
): DrawingPrimitive[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length === 0) {
    return [];
  }
  const turn = Math.atan2(b.y - a.y, b.x - a.x);
  const radius = Math.min(TREND_ANGLE_ARC_RADIUS, length);
  const half = turn / 2;
  const reach = radius + TREND_ANGLE_LABEL_GAP;
  return [
    {
      kind: "segment",
      key: "angle:reference",
      from: { ...a },
      to: { x: a.x + length, y: a.y },
      stroke: { color: stroke.color, width: 1, style: "dashed" },
      events: false,
    },
    {
      kind: "arc",
      key: "angle:arc",
      center: { ...a },
      radius,
      startAngle: Math.min(turn, 0),
      endAngle: Math.max(turn, 0),
      stroke: { color: stroke.color, width: 1, style: "solid" },
      events: false,
    },
    {
      kind: "text",
      key: "angle:label",
      at: { x: a.x + reach * Math.cos(half), y: a.y + reach * Math.sin(half) },
      text: `${((-turn * 180) / Math.PI).toFixed(2)}°`,
      style: { ...STATS_TEXT_STYLE, color: stroke.color },
      align: "left",
      baseline: "middle",
      background: null,
      border: null,
      padding: 0,
      events: false,
    },
  ];
}

/** What a segment tool draws besides its axis labels. */
export type SegmentGeometryInput = {
  tool: SegmentTool;
  properties: SegmentProperties;
  /** The two points (px). */
  a: Coordinate;
  b: Coordinate;
  box: PaneBox;
  /** The stats rows to show (`segmentStatsRows`); empty when the stats are hidden. */
  stats: readonly string[];
  measure: TextMeasure;
};

/**
 * A segment tool's shapes, in drawing order: the line (extended to the pane's edges when
 * asked), the arrow heads, the trend angle's reference and arc, the middle point, the text
 * along the line and the stats box.
 */
export function segmentPrimitives(
  input: SegmentGeometryInput
): TrendPrimitive[] {
  const { tool, properties, a, b, box } = input;
  const primitives: TrendPrimitive[] = [];
  const line = extendedSegment(
    a,
    b,
    properties.extendLeft,
    properties.extendRight,
    box
  );
  if (line !== null) {
    primitives.push({
      kind: "segment",
      key: "line",
      from: line[0],
      to: line[1],
      stroke: properties.stroke,
      events: true,
    });
  }
  const leftEnd =
    properties.leftEnd === "arrow"
      ? arrowHead("end:left", a, b, properties.stroke)
      : null;
  const rightEnd =
    properties.rightEnd === "arrow"
      ? arrowHead("end:right", b, a, properties.stroke)
      : null;
  [leftEnd, rightEnd].forEach((end) => {
    if (end !== null) {
      primitives.push(end);
    }
  });
  if (tool === "trendAngle") {
    primitives.push(...trendAnglePrimitives(a, b, properties.stroke));
  }
  if (properties.showMiddlePoint) {
    primitives.push({
      kind: "circle",
      key: "middle",
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      radius: MIDDLE_POINT_RADIUS,
      fill: { visible: true, color: properties.stroke.color },
      border: null,
      events: false,
    });
  }
  const caption = lineText("text", properties.text, a, b);
  if (caption !== null) {
    primitives.push(caption);
  }
  primitives.push(
    ...statsBoxPrimitives(
      input.stats,
      a,
      b,
      properties.statsPosition,
      properties.stroke.color,
      box,
      input.measure
    )
  );
  return primitives;
}

// ---------------------------------------------------------------------------------------------
// Lines through one point: horizontal line and ray, vertical line, crossline
// ---------------------------------------------------------------------------------------------

/** Whether the tool draws a horizontal line (and so a price label). */
export function hasHorizontalLine(tool: LevelLineTool): boolean {
  return tool !== "verticalLine";
}

/** Whether the tool draws a vertical line (and so a time label). */
export function hasVerticalLine(tool: LevelLineTool): boolean {
  return tool === "verticalLine" || tool === "crossLine";
}

/**
 * A line tool through `at`: the horizontal line across the pane (the ray from the point to
 * the right edge), the vertical line over the pane's height, both for the crossline; then
 * the text along the horizontal line (the vertical line's text reads upwards).
 */
export function levelLinePrimitives(
  tool: LevelLineTool,
  properties: LevelLineProperties,
  at: Coordinate,
  box: PaneBox
): TrendPrimitive[] {
  const primitives: TrendPrimitive[] = [];
  const horizontal: [Coordinate, Coordinate] = [
    { x: tool === "horizontalRay" ? at.x : 0, y: at.y },
    { x: box.width, y: at.y },
  ];
  const vertical: [Coordinate, Coordinate] = [
    { x: at.x, y: box.height },
    { x: at.x, y: 0 },
  ];
  if (hasHorizontalLine(tool)) {
    primitives.push({
      kind: "segment",
      key: "line:horizontal",
      from: horizontal[0],
      to: horizontal[1],
      stroke: properties.stroke,
      events: true,
    });
  }
  if (hasVerticalLine(tool)) {
    primitives.push({
      kind: "segment",
      key: "line:vertical",
      from: vertical[0],
      to: vertical[1],
      stroke: properties.stroke,
      events: true,
    });
  }
  const [from, to] = hasHorizontalLine(tool) ? horizontal : vertical;
  const caption = lineText("text", properties.text, from, to);
  if (caption !== null) {
    primitives.push(caption);
  }
  return primitives;
}

// ---------------------------------------------------------------------------------------------
// Axis labels
// ---------------------------------------------------------------------------------------------

function axisLabelStyle(): DrawingTextStyle {
  return {
    color: themeColor("background"),
    size: PRICE_LABEL_TEXT_SIZE,
    bold: false,
    italic: false,
  };
}

/**
 * A price label on the price axis at `y`, in the line's colour: from the pane side of the
 * axis (an axis on the left draws from its right edge, as the library's labels).
 */
export function priceAxisLabel(
  key: string,
  y: number,
  text: string,
  color: ChartColor,
  axis: { fromZero: boolean; width: number }
): DrawingPrimitive {
  return {
    kind: "text",
    key,
    at: { x: axis.fromZero ? 0 : axis.width, y },
    text,
    style: axisLabelStyle(),
    align: axis.fromZero ? "left" : "right",
    baseline: "middle",
    background: { visible: true, color },
    border: null,
    padding: PRICE_LABEL_PADDING,
    events: false,
  };
}

/**
 * A time label on the time axis (`axisWidth` wide) for the point at `x`, in the line's colour.
 * It is kept whole inside the axis (`timeAxisLabelPlace`, with the label's text width from
 * `measure` and its padding), as the crosshair's time label. `null` while the point is out
 * of view.
 */
export function timeAxisLabel(
  key: string,
  x: number,
  text: string,
  color: ChartColor,
  axisWidth: number,
  measure: TextMeasure
): DrawingPrimitive | null {
  const style = axisLabelStyle();
  const width =
    PRICE_LABEL_PADDING + measure(text, style) + PRICE_LABEL_PADDING;
  const place = timeAxisLabelPlace(x, width, axisWidth);
  if (place === null) {
    return null;
  }
  return {
    kind: "text",
    key,
    at: { x: place.x, y: 0 },
    text,
    style,
    align: place.align,
    baseline: "top",
    background: { visible: true, color },
    border: null,
    padding: PRICE_LABEL_PADDING,
    events: false,
  };
}

/** The place of a label on the time axis: its anchor x and the label's side of the anchor. */
export type TimeAxisLabelPlace = {
  x: number;
  align: "left" | "center" | "right";
};

/**
 * The place of a time label `width` wide (text and padding) for the point at `x` on a time
 * axis `axisWidth` wide: centred on `x` where it fits, else from the axis' left end or up to
 * its right end, so the whole label shows. klinecharts keeps the crosshair's time label inside
 * the axis the same way (`CrosshairVerticalLabelView`); a label wider than the axis starts at
 * its left end. A point outside the axis (`x` below 0 or past `axisWidth`) is out of view and
 * gets no label (`null`): pinned at an axis end, it would label a time the chart does not show.
 */
export function timeAxisLabelPlace(
  x: number,
  width: number,
  axisWidth: number
): TimeAxisLabelPlace | null {
  if (x < 0 || x > axisWidth) {
    return null;
  }
  if (x - width / 2 < 0) {
    return { x: 0, align: "left" };
  }
  if (x + width / 2 > axisWidth) {
    return { x: axisWidth, align: "right" };
  }
  return { x, align: "center" };
}
