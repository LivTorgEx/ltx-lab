import type { Coordinate } from "klinecharts";

import type { ChartColor } from "../../types/client/color";
import type { DrawingPrimitive } from "../figures";
import type {
  DrawingFill,
  DrawingHorzAlign,
  DrawingLevel,
  DrawingLevelFill,
  DrawingStroke,
  DrawingTextStyle,
  DrawingToggledStroke,
  DrawingVertAlign,
  FibProperties,
  FibTool,
} from "../types";

// ---------------------------------------------------------------------------------------------
// Frame and shared shapes of the level tools (Fibonacci and Gann)
// ---------------------------------------------------------------------------------------------

/**
 * What a level tool's geometry reads of its pane: the points drawn so far (pixels and prices,
 * in click order; fewer than the tool's count while it is drawn), the pane size, the y axis'
 * value-to-pixel conversion (level prices are computed in value space, so log and percent
 * scales place them right) and how prices are written.
 */
export type LevelToolFrame = {
  coordinates: readonly Coordinate[];
  values: readonly number[];
  /** Pane size (px). */
  width: number;
  height: number;
  /** The pixel y of a price on the pane's y axis. */
  valueToY: (value: number) => number;
  /** Whether the pane's price scale is logarithmic. */
  logScale: boolean;
  /** Width of one bar (px), to put time levels on whole bars; `null` when unknown. */
  barSpace: number | null;
  formatPrice: (price: number) => string;
};

/** Space between a level and its label (px, unverified). */
export const LEVEL_LABEL_GAP = 4;

/** Length of one sampled step of a circle, arc or spiral (px). */
const CURVE_STEP = 4;
/** Fewest and most steps of one sampled curve. */
const MIN_CURVE_STEPS = 8;
const MAX_CURVE_STEPS = 720;

/** A visible level with its place in the stored list (its figure keys use the place). */
export type IndexedLevel<Level> = { level: Level; index: number };

/** The shown levels, in their stored order. */
export function visibleLevels<Level extends { visible: boolean }>(
  levels: readonly Level[]
): IndexedLevel<Level>[] {
  return levels.flatMap((level, index) =>
    level.visible ? [{ level, index }] : []
  );
}

/** The stroke of a level line: the level's colour with the tool's level width and style. */
export function levelStroke(
  color: ChartColor,
  stroke: { width: number; style: DrawingStroke["style"] }
): DrawingStroke {
  return { color, width: stroke.width, style: stroke.style };
}

/** The background between two levels: the level's colour at the fill's opacity. */
export function levelFill(
  color: ChartColor,
  fill: DrawingLevelFill
): DrawingFill {
  return {
    visible: true,
    color: { ...color, opacity: color.opacity * fill.opacity },
  };
}

export function labelStyle(color: ChartColor, size: number): DrawingTextStyle {
  return { color, size, bold: false, italic: false };
}

export function segmentPrimitive(
  key: string,
  from: Coordinate,
  to: Coordinate,
  stroke: DrawingStroke
): DrawingPrimitive {
  return { kind: "segment", key, from, to, stroke, events: true };
}

export function polylinePrimitive(
  key: string,
  points: readonly Coordinate[],
  stroke: DrawingStroke
): DrawingPrimitive {
  return { kind: "polyline", key, points, stroke, events: true };
}

/** A filled area that does not catch the pointer. */
export function areaPrimitive(
  key: string,
  points: readonly Coordinate[],
  fill: DrawingFill
): DrawingPrimitive {
  return { kind: "polygon", key, points, fill, border: null, events: false };
}

/** A label that does not catch the pointer. */
export function labelPrimitive(
  key: string,
  at: Coordinate,
  text: string,
  style: DrawingTextStyle,
  align: DrawingHorzAlign,
  baseline: DrawingVertAlign
): DrawingPrimitive {
  return {
    kind: "text",
    key,
    at,
    text,
    style,
    align,
    baseline,
    background: null,
    border: null,
    padding: 0,
    events: false,
  };
}

/** The trend line through `points` when it is shown. */
export function trendPrimitives(
  key: string,
  points: readonly Coordinate[],
  trend: DrawingToggledStroke
): DrawingPrimitive[] {
  if (!trend.visible || points.length < 2) {
    return [];
  }
  const [from, to] = points;
  return points.length === 2 && from !== undefined && to !== undefined
    ? [segmentPrimitive(key, from, to, trend.stroke)]
    : [polylinePrimitive(key, points, trend.stroke)];
}

/** The rectangle between two corners. */
export function boxPoints(from: Coordinate, to: Coordinate): Coordinate[] {
  return [
    { x: from.x, y: from.y },
    { x: to.x, y: from.y },
    { x: to.x, y: to.y },
    { x: from.x, y: to.y },
  ];
}

/**
 * A point on the ray from `from` through `through` beyond every edge of the pane (the canvas
 * clips the rest), so the ray is drawn as a segment; `null` when the points are the same.
 */
export function rayEnd(
  from: Coordinate,
  through: Coordinate,
  frame: Pick<LevelToolFrame, "width" | "height">
): Coordinate | null {
  const dx = through.x - from.x;
  const dy = through.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-9) {
    return null;
  }
  const reach =
    2 * (frame.width + frame.height) +
    Math.hypot(from.x - frame.width / 2, from.y - frame.height / 2);
  return {
    x: from.x + (dx / length) * reach,
    y: from.y + (dy / length) * reach,
  };
}

/**
 * Points of the arc around `center` from `start` to `end` (canvas radians, clockwise from the
 * x axis), a few pixels apart, so the arc is drawn and hit as a line.
 */
export function arcPoints(
  center: Coordinate,
  radius: number,
  start: number,
  end: number
): Coordinate[] {
  const sweep = end - start;
  const steps = Math.min(
    MAX_CURVE_STEPS,
    Math.max(
      MIN_CURVE_STEPS,
      Math.ceil((Math.abs(sweep) * radius) / CURVE_STEP)
    )
  );
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = start + (sweep * step) / steps;
    return {
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    };
  });
}

/**
 * The band between two arcs of one sweep (a ring for whole circles): the outer arc, then the
 * inner one backwards. With the canvas' non-zero rule the inner circle of a ring stays empty.
 */
export function bandPoints(
  outer: readonly Coordinate[],
  inner: readonly Coordinate[]
): Coordinate[] {
  return [...outer, ...[...inner].reverse()];
}

/** Levels in drawing order of their coefficient (fills go between neighbours). */
export function byValue<Item>(
  items: readonly Item[],
  value: (item: Item) => number
): Item[] {
  return [...items].sort((left, right) => value(left) - value(right));
}

/** Consecutive pairs of `items`. */
export function neighbours<Item>(items: readonly Item[]): [Item, Item][] {
  return items.flatMap((item, index) => {
    const next = items[index + 1];
    return next === undefined ? [] : [[item, next]];
  });
}

// ---------------------------------------------------------------------------------------------
// Tool features: which properties each Fibonacci tool uses (geometry and Settings fields)
// ---------------------------------------------------------------------------------------------

/** The properties a Fibonacci tool draws (its Settings dialog shows only these). */
export type FibToolFeatures = {
  tool: FibTool;
  /** The line through the points (the median of the pitchfan). */
  trendLine: boolean;
  levels: boolean;
  /** Background between the levels. */
  fill: boolean;
  reverse: boolean;
  /** Coefficient labels. */
  coeffs: boolean;
  /** Coefficients as percents. */
  percents: boolean;
  /** Price labels. */
  prices: boolean;
  /** Horizontal and vertical label alignment. */
  labelAlign: boolean;
  /** Extend the level lines left and right. */
  extend: boolean;
  /** Levels in log space on a log scale. */
  logScale: boolean;
  grid: boolean;
  fullCircles: boolean;
  counterClockwise: boolean;
};

type Features = Omit<FibToolFeatures, "tool">;

const PRICE_LEVELS: Features = {
  trendLine: true,
  levels: true,
  fill: true,
  reverse: true,
  coeffs: true,
  percents: true,
  prices: true,
  labelAlign: true,
  extend: true,
  logScale: true,
  grid: false,
  fullCircles: false,
  counterClockwise: false,
};

const TIME_LEVELS: Features = {
  ...PRICE_LEVELS,
  reverse: false,
  percents: false,
  prices: false,
  extend: false,
  logScale: false,
};

const CURVES: Features = {
  ...TIME_LEVELS,
  labelAlign: false,
};

/** The features of every Fibonacci tool (unverified: which TradingView options each one has). */
export const FIB_TOOL_FEATURES: {
  readonly [Tool in FibTool]: FibToolFeatures & { tool: Tool };
} = {
  fibRetracement: { tool: "fibRetracement", ...PRICE_LEVELS },
  trendBasedFibExtension: { tool: "trendBasedFibExtension", ...PRICE_LEVELS },
  fibChannel: {
    tool: "fibChannel",
    ...PRICE_LEVELS,
    trendLine: false,
    logScale: false,
  },
  fibTimeZone: { tool: "fibTimeZone", ...TIME_LEVELS },
  fibSpeedResistanceFan: {
    tool: "fibSpeedResistanceFan",
    ...CURVES,
    trendLine: false,
    reverse: true,
    grid: true,
  },
  trendBasedFibTime: { tool: "trendBasedFibTime", ...TIME_LEVELS },
  fibCircles: { tool: "fibCircles", ...CURVES },
  fibSpiral: {
    tool: "fibSpiral",
    ...CURVES,
    levels: false,
    fill: false,
    coeffs: false,
    counterClockwise: true,
  },
  fibSpeedResistanceArcs: {
    tool: "fibSpeedResistanceArcs",
    ...CURVES,
    fullCircles: true,
  },
  fibWedge: { tool: "fibWedge", ...CURVES },
  pitchfan: { tool: "pitchfan", ...CURVES },
};

// ---------------------------------------------------------------------------------------------
// Level prices (value space)
// ---------------------------------------------------------------------------------------------

/** The prices of coefficients 0 and 1 of a price-level tool. */
export type FibAnchors = { zero: number; one: number };

/** A shown level and its price. */
export type FibLevelPrice = IndexedLevel<DrawingLevel> & { price: number };

/**
 * Whether the levels are spaced in log space: the option is on, the pane's scale is log and
 * every price is positive.
 */
export function fibLogSpacing(
  properties: Pick<FibProperties, "fibLevelsBasedOnLogScale">,
  logScale: boolean,
  values: readonly number[]
): boolean {
  return (
    properties.fibLevelsBasedOnLogScale &&
    logScale &&
    values.every((value) => value > 0)
  );
}

/** The price at `coeff` between coefficient 0 and 1 (by ratio in log spacing). */
export function fibLevelPrice(
  anchors: FibAnchors,
  coeff: number,
  log: boolean
): number {
  if (log && anchors.zero > 0 && anchors.one > 0) {
    const zero = Math.log(anchors.zero);
    return Math.exp(zero + (Math.log(anchors.one) - zero) * coeff);
  }
  return anchors.zero + (anchors.one - anchors.zero) * coeff;
}

/** Coefficient 0 at `zero`, 1 at `one`; `reverse` swaps them. */
function anchorsOf(zero: number, one: number, reverse: boolean): FibAnchors {
  return reverse ? { zero: one, one: zero } : { zero, one };
}

/**
 * Fib retracement from `first` to `second`: coefficient 0 at the second point, 1 at the first;
 * `reverse` puts 0 at the first point.
 */
export function retracementAnchors(
  first: number,
  second: number,
  reverse: boolean
): FibAnchors {
  return anchorsOf(second, first, reverse);
}

/**
 * Trend-based fib extension of the move A to B from C: coefficient 0 at C, 1 at C plus the
 * move (C times the move's ratio in log spacing); `reverse` swaps them.
 */
export function extensionAnchors(
  a: number,
  b: number,
  c: number,
  reverse: boolean,
  log: boolean
): FibAnchors {
  const one = log && a > 0 && b > 0 && c > 0 ? (c * b) / a : c + (b - a);
  return anchorsOf(c, one, reverse);
}

/** The shown levels with their prices. */
export function fibLevelPrices(
  anchors: FibAnchors,
  levels: readonly DrawingLevel[],
  log: boolean
): FibLevelPrice[] {
  return visibleLevels(levels).map((entry) => ({
    ...entry,
    price: fibLevelPrice(anchors, entry.level.coeff, log),
  }));
}

/**
 * The x of a time level `coeff` units from `origin`, a unit being `unit` px. With a known bar
 * width the unit is whole bars and the level falls on a bar (TradingView counts bars).
 */
export function timeLevelX(
  origin: number,
  unit: number,
  coeff: number,
  barSpace: number | null
): number {
  if (barSpace === null || barSpace <= 0) {
    return origin + unit * coeff;
  }
  const bars = Math.round(unit / barSpace);
  return origin + Math.round(bars * coeff) * barSpace;
}

// ---------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------

/** A coefficient as written on a label: `0.618`, or `61.8%`. */
export function coefficientText(coeff: number, asPercent: boolean): string {
  return asPercent
    ? `${Number((coeff * 100).toFixed(2))}%`
    : String(Number(coeff.toFixed(4)));
}

/**
 * The label of a level: its coefficient, its price (in parentheses after the coefficient) and
 * its own text, each when shown; "" for none.
 */
export function fibLabelText(
  level: DrawingLevel,
  price: number | null,
  properties: FibProperties,
  features: FibToolFeatures,
  formatPrice: (price: number) => string
): string {
  const coeffs = features.coeffs && properties.showCoeffs;
  const parts: string[] = [];
  if (coeffs) {
    parts.push(
      coefficientText(
        level.coeff,
        features.percents && properties.coeffsAsPercents
      )
    );
  }
  if (features.prices && properties.showPrices && price !== null) {
    const text = formatPrice(price);
    parts.push(coeffs ? `(${text})` : text);
  }
  if (properties.showText && level.text !== null && level.text !== "") {
    parts.push(level.text);
  }
  return parts.join(" ");
}

// ---------------------------------------------------------------------------------------------
// Level lines (retracement, extension, channel)
// ---------------------------------------------------------------------------------------------

/** One level line: its level, ends (left to right) and price (`null`: no price label). */
type LevelLine = IndexedLevel<DrawingLevel> & {
  from: Coordinate;
  to: Coordinate;
  price: number | null;
};

/** The y of the line through `from` and `to` at `x`. */
function lineY(from: Coordinate, to: Coordinate, x: number): number {
  return from.y + ((x - from.x) * (to.y - from.y)) / (to.x - from.x);
}

/** The line extended to the pane's left and right edges, as the options say. */
function extendedLine(
  line: LevelLine,
  properties: FibProperties,
  features: FibToolFeatures,
  width: number
): LevelLine {
  const span = line.to.x - line.from.x;
  // A line without length extends only when it is horizontal (both points at one time).
  if (!features.extend || (span < 1e-9 && line.from.y !== line.to.y)) {
    return line;
  }
  const yAt = (x: number) =>
    span < 1e-9 ? line.from.y : lineY(line.from, line.to, x);
  const left =
    properties.extendLinesLeft && line.from.x > 0
      ? { x: 0, y: yAt(0) }
      : line.from;
  const right =
    properties.extendLines && line.to.x < width
      ? { x: width, y: yAt(width) }
      : line.to;
  return { ...line, from: left, to: right };
}

/**
 * Where a level line's label goes: left of its start, at its middle or right of its end (inside
 * the pane edge when the line is extended there), above, on or below the line.
 */
function lineLabelPlace(
  line: LevelLine,
  properties: FibProperties,
  width: number
): { at: Coordinate; align: DrawingHorzAlign; baseline: DrawingVertAlign } {
  const gap = LEVEL_LABEL_GAP;
  const horizontal = (): { x: number; y: number; align: DrawingHorzAlign } => {
    switch (properties.horzLabelsAlign) {
      case "left":
        return line.from.x <= 0 && line.to.x > gap
          ? { x: gap, y: lineY(line.from, line.to, gap), align: "left" }
          : { x: line.from.x - gap, y: line.from.y, align: "right" };
      case "center": {
        const x = (line.from.x + line.to.x) / 2;
        return { x, y: (line.from.y + line.to.y) / 2, align: "center" };
      }
      case "right":
        return line.to.x >= width && line.from.x < width - gap
          ? {
              x: width - gap,
              y: lineY(line.from, line.to, width - gap),
              align: "right",
            }
          : { x: line.to.x + gap, y: line.to.y, align: "left" };
    }
  };
  const place = horizontal();
  const y = Number.isFinite(place.y) ? place.y : line.from.y;
  switch (properties.vertLabelsAlign) {
    case "top":
      return {
        at: { x: place.x, y: y - gap },
        align: place.align,
        baseline: "bottom",
      };
    case "middle":
      return { at: { x: place.x, y }, align: place.align, baseline: "middle" };
    case "bottom":
      return {
        at: { x: place.x, y: y + gap },
        align: place.align,
        baseline: "top",
      };
  }
}

/** Fills, lines and labels of level lines. */
function levelLinePrimitives(
  lines: readonly LevelLine[],
  properties: FibProperties,
  features: FibToolFeatures,
  frame: LevelToolFrame
): DrawingPrimitive[] {
  const drawn = lines.map((line) =>
    extendedLine(line, properties, features, frame.width)
  );
  const fills =
    features.fill && properties.fill.visible
      ? neighbours(byValue(drawn, ({ level }) => level.coeff)).map(
          ([low, high]) =>
            areaPrimitive(
              `fib:fill:${high.index}`,
              [low.from, low.to, high.to, high.from],
              levelFill(high.level.color, properties.fill)
            )
        )
      : [];
  const strokes = drawn.map(({ level, index, from, to }) =>
    segmentPrimitive(
      `fib:level:${index}`,
      from,
      to,
      levelStroke(level.color, properties.levelsStroke)
    )
  );
  const labels = drawn.map((line) => {
    const { at, align, baseline } = lineLabelPlace(
      line,
      properties,
      frame.width
    );
    return labelPrimitive(
      `fib:label:${line.index}`,
      at,
      fibLabelText(
        line.level,
        line.price,
        properties,
        features,
        frame.formatPrice
      ),
      labelStyle(line.level.color, properties.labelFontSize),
      align,
      baseline
    );
  });
  return [...fills, ...strokes, ...labels];
}

/** Horizontal level lines at the anchors' prices from `left` to `right`. */
function horizontalLevelLines(
  anchors: FibAnchors,
  log: boolean,
  left: number,
  right: number,
  properties: FibProperties,
  frame: LevelToolFrame
): LevelLine[] {
  return fibLevelPrices(anchors, properties.levels, log).map((entry) => {
    const y = frame.valueToY(entry.price);
    return { ...entry, from: { x: left, y }, to: { x: right, y } };
  });
}

function retracement(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  const [first, second] = frame.values;
  if (
    a === undefined ||
    b === undefined ||
    first === undefined ||
    second === undefined
  ) {
    return [];
  }
  const log = fibLogSpacing(properties, frame.logScale, [first, second]);
  const lines = horizontalLevelLines(
    retracementAnchors(first, second, properties.reverse),
    log,
    Math.min(a.x, b.x),
    Math.max(a.x, b.x),
    properties,
    frame
  );
  return [
    ...levelLinePrimitives(lines, properties, features, frame),
    ...trendPrimitives("fib:trend", [a, b], properties.trendLine),
  ];
}

/** The A-B line of a three-point tool whose third point is not placed yet. */
function firstLeg(
  frame: LevelToolFrame,
  properties: FibProperties
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  return a === undefined || b === undefined
    ? []
    : [segmentPrimitive("fib:trend", a, b, properties.trendLine.stroke)];
}

function extension(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b, c] = frame.coordinates;
  const [va, vb, vc] = frame.values;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    va === undefined ||
    vb === undefined ||
    vc === undefined
  ) {
    return firstLeg(frame, properties);
  }
  const log = fibLogSpacing(properties, frame.logScale, [va, vb, vc]);
  // The lines start at C and are as long as the move A to B (unverified).
  const lines = horizontalLevelLines(
    extensionAnchors(va, vb, vc, properties.reverse, log),
    log,
    c.x,
    c.x + Math.abs(b.x - a.x),
    properties,
    frame
  );
  return [
    ...levelLinePrimitives(lines, properties, features, frame),
    ...trendPrimitives("fib:trend", [a, b, c], properties.trendLine),
  ];
}

/** A point of a Fib channel: its x on the pane (px) and its value (value space). */
export type FibChannelPoint = { x: number; value: number };

/** Whether a Fib channel's base line A-B is vertical (A and B at one x). */
function verticalBase(a: { x: number }, b: { x: number }): boolean {
  return Math.abs(b.x - a.x) < 1e-9;
}

/**
 * A Fib channel's width (value space): C's distance from the base line A-B at C's x. Level
 * `coeff` runs `coeff` widths from the base line.
 */
function fibChannelWidth(
  a: FibChannelPoint,
  b: FibChannelPoint,
  c: FibChannelPoint
): number {
  const t = (c.x - a.x) / (b.x - a.x);
  return c.value - (a.value + t * (b.value - a.value));
}

/**
 * Where a Fib channel keeps its third point: one width from the base line at A's x, the start
 * of the width line (level 1, level 0 when reversed). The width is the same at every x, so the
 * levels stay where `c` put them, and the point's handle and axis labels sit on the channel,
 * which spans A's to B's time, wherever the pointer was. For a vertical base the levels are
 * vertical lines at `c`'s spacing: the point keeps its x and goes to A's value, an end of the
 * width line.
 */
export function fibChannelStart(
  a: FibChannelPoint,
  b: FibChannelPoint,
  c: FibChannelPoint
): FibChannelPoint {
  return verticalBase(a, b)
    ? { x: c.x, value: a.value }
    : { x: a.x, value: a.value + fibChannelWidth(a, b, c) };
}

function channel(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b, c] = frame.coordinates;
  const [va, vb, vc] = frame.values;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    va === undefined ||
    vb === undefined ||
    vc === undefined
  ) {
    return firstLeg(frame, properties);
  }
  const coeffOf = (coeff: number) => (properties.reverse ? 1 - coeff : coeff);
  const levels = visibleLevels(properties.levels);

  if (verticalBase(a, b)) {
    // A vertical base: the parallels are vertical, C sets their spacing.
    const lines = levels.map((entry): LevelLine => {
      const x = a.x + coeffOf(entry.level.coeff) * (c.x - a.x);
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      return {
        ...entry,
        from: { x, y: top },
        to: { x, y: bottom },
        price: null,
      };
    });
    return levelLinePrimitives(lines, properties, features, frame);
  }

  const left = a.x <= b.x ? { point: a, value: va } : { point: b, value: vb };
  const right = a.x <= b.x ? { point: b, value: vb } : { point: a, value: va };
  // The width is C's distance (in value space) from the base line at C's time.
  const width = fibChannelWidth(
    { x: a.x, value: va },
    { x: b.x, value: vb },
    { x: c.x, value: vc }
  );
  const lines = levels.map((entry): LevelLine => {
    const offset = coeffOf(entry.level.coeff) * width;
    const start = left.value + offset;
    const end = right.value + offset;
    return {
      ...entry,
      from: { x: left.point.x, y: frame.valueToY(start) },
      to: { x: right.point.x, y: frame.valueToY(end) },
      price: start,
    };
  });
  return levelLinePrimitives(lines, properties, features, frame);
}

// ---------------------------------------------------------------------------------------------
// Time levels (time zone, trend-based time)
// ---------------------------------------------------------------------------------------------

function timeLabelPlace(
  x: number,
  properties: FibProperties,
  height: number
): { at: Coordinate; align: DrawingHorzAlign; baseline: DrawingVertAlign } {
  const gap = LEVEL_LABEL_GAP;
  const horizontal = (): { x: number; align: DrawingHorzAlign } => {
    switch (properties.horzLabelsAlign) {
      case "left":
        return { x: x - gap, align: "right" };
      case "center":
        return { x, align: "center" };
      case "right":
        return { x: x + gap, align: "left" };
    }
  };
  const place = horizontal();
  switch (properties.vertLabelsAlign) {
    case "top":
      return {
        at: { x: place.x, y: gap },
        align: place.align,
        baseline: "top",
      };
    case "middle":
      return {
        at: { x: place.x, y: height / 2 },
        align: place.align,
        baseline: "middle",
      };
    case "bottom":
      return {
        at: { x: place.x, y: height - gap },
        align: place.align,
        baseline: "bottom",
      };
  }
}

/** The x of every shown time level, `unit` px per coefficient from `origin`. */
export function timeLevelXs(
  origin: number,
  unit: number,
  properties: Pick<FibProperties, "levels">,
  barSpace: number | null
): (IndexedLevel<DrawingLevel> & { x: number })[] {
  return visibleLevels(properties.levels).map((entry) => ({
    ...entry,
    x: timeLevelX(origin, unit, entry.level.coeff, barSpace),
  }));
}

function timeLevelPrimitives(
  origin: number,
  unit: number,
  trend: readonly Coordinate[],
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const levels = timeLevelXs(origin, unit, properties, frame.barSpace);
  const fills =
    features.fill && properties.fill.visible
      ? neighbours(byValue(levels, ({ x }) => x)).map(([left, right]) => {
          const later =
            Math.abs(right.level.coeff) >= Math.abs(left.level.coeff)
              ? right
              : left;
          return areaPrimitive(
            `fib:fill:${later.index}`,
            boxPoints({ x: left.x, y: 0 }, { x: right.x, y: frame.height }),
            levelFill(later.level.color, properties.fill)
          );
        })
      : [];
  const strokes = levels.map(({ level, index, x }) =>
    segmentPrimitive(
      `fib:level:${index}`,
      { x, y: 0 },
      { x, y: frame.height },
      levelStroke(level.color, properties.levelsStroke)
    )
  );
  const labels = levels.map(({ level, index, x }) => {
    const { at, align, baseline } = timeLabelPlace(x, properties, frame.height);
    return labelPrimitive(
      `fib:label:${index}`,
      at,
      fibLabelText(level, null, properties, features, frame.formatPrice),
      labelStyle(level.color, properties.labelFontSize),
      align,
      baseline
    );
  });
  return [
    ...fills,
    ...strokes,
    ...trendPrimitives("fib:trend", trend, properties.trendLine),
    ...labels,
  ];
}

function timeZone(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  return a === undefined || b === undefined
    ? []
    : timeLevelPrimitives(a.x, b.x - a.x, [a, b], properties, frame, features);
}

function trendBasedTime(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b, c] = frame.coordinates;
  if (a === undefined || b === undefined || c === undefined) {
    return firstLeg(frame, properties);
  }
  return timeLevelPrimitives(
    c.x,
    b.x - a.x,
    [a, b, c],
    properties,
    frame,
    features
  );
}

// ---------------------------------------------------------------------------------------------
// Fan, circles, spiral, arcs, wedge, pitchfan
// ---------------------------------------------------------------------------------------------

/** A shown level and where on the box edge its fan ray passes. */
type FanTarget = IndexedLevel<DrawingLevel> & { at: Coordinate };

function speedResistanceFan(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  const [va, vb] = frame.values;
  if (
    a === undefined ||
    b === undefined ||
    va === undefined ||
    vb === undefined
  ) {
    return [];
  }
  const levels = visibleLevels(properties.levels);
  const coeffOf = (coeff: number) => (properties.reverse ? 1 - coeff : coeff);
  // Price levels on B's time edge (0 at B, 1 at A's price), time levels on B's price edge.
  const priceTargets = levels.map((entry): FanTarget => {
    const price = vb + (va - vb) * coeffOf(entry.level.coeff);
    return { ...entry, at: { x: b.x, y: frame.valueToY(price) } };
  });
  const timeTargets = levels.map(
    (entry): FanTarget => ({
      ...entry,
      at: { x: b.x + (a.x - b.x) * coeffOf(entry.level.coeff), y: b.y },
    })
  );
  const stroke = (level: DrawingLevel) =>
    levelStroke(level.color, properties.levelsStroke);

  const fills = (targets: readonly FanTarget[], side: string) =>
    neighbours(byValue(targets, ({ level }) => level.coeff)).map(
      ([low, high]) =>
        areaPrimitive(
          `fib:fill:${side}:${high.index}`,
          [a, low.at, high.at],
          levelFill(high.level.color, properties.fill)
        )
    );
  const rays = (targets: readonly FanTarget[], side: string) =>
    targets.flatMap(({ level, index, at }) => {
      const end = rayEnd(a, at, frame);
      return end === null
        ? []
        : [segmentPrimitive(`fib:${side}:${index}`, a, end, stroke(level))];
    });
  // The grid: each level across the box in its colour, one pixel wide (unverified).
  const gridStroke = (level: DrawingLevel) =>
    levelStroke(level.color, { width: 1, style: "solid" });
  const grid =
    features.grid && properties.showGrid
      ? [
          ...priceTargets.map(({ level, index, at }) =>
            segmentPrimitive(
              `fib:grid:price:${index}`,
              { x: a.x, y: at.y },
              at,
              gridStroke(level)
            )
          ),
          ...timeTargets.map(({ level, index, at }) =>
            segmentPrimitive(
              `fib:grid:time:${index}`,
              { x: at.x, y: a.y },
              at,
              gridStroke(level)
            )
          ),
        ]
      : [];
  const outward = (from: number, to: number) => (to >= from ? 1 : -1);
  const priceLabels = priceTargets.map(({ level, index, at }) =>
    labelPrimitive(
      `fib:label:price:${index}`,
      { x: at.x + outward(a.x, b.x) * LEVEL_LABEL_GAP, y: at.y },
      fibLabelText(level, null, properties, features, frame.formatPrice),
      labelStyle(level.color, properties.labelFontSize),
      outward(a.x, b.x) > 0 ? "left" : "right",
      "middle"
    )
  );
  const timeLabels = timeTargets.map(({ level, index, at }) =>
    labelPrimitive(
      `fib:label:time:${index}`,
      { x: at.x, y: at.y + outward(a.y, b.y) * LEVEL_LABEL_GAP },
      fibLabelText(level, null, properties, features, frame.formatPrice),
      labelStyle(level.color, properties.labelFontSize),
      "center",
      outward(a.y, b.y) > 0 ? "top" : "bottom"
    )
  );
  return [
    ...(features.fill && properties.fill.visible
      ? [...fills(priceTargets, "price"), ...fills(timeTargets, "time")]
      : []),
    ...grid,
    ...rays(priceTargets, "price"),
    ...rays(timeTargets, "time"),
    ...priceLabels,
    ...timeLabels,
  ];
}

/**
 * Concentric curves around `center` at `radius` x coefficient, all over one sweep: the bands
 * between neighbours, the curves and a label at each curve's `labelAngle` point.
 */
function concentricPrimitives(
  center: Coordinate,
  radius: number,
  start: number,
  end: number,
  labelAngle: number,
  properties: FibProperties,
  features: FibToolFeatures,
  frame: LevelToolFrame
): DrawingPrimitive[] {
  const curves = byValue(
    visibleLevels(properties.levels).filter(({ level }) => level.coeff > 0),
    ({ level }) => level.coeff
  ).map((entry) => ({
    ...entry,
    points: arcPoints(center, radius * entry.level.coeff, start, end),
  }));
  const fills =
    features.fill && properties.fill.visible
      ? neighbours(curves).map(([inner, outer]) =>
          areaPrimitive(
            `fib:fill:${outer.index}`,
            bandPoints(outer.points, inner.points),
            levelFill(outer.level.color, properties.fill)
          )
        )
      : [];
  const strokes = curves.map(({ level, index, points }) =>
    polylinePrimitive(
      `fib:level:${index}`,
      points,
      levelStroke(level.color, properties.levelsStroke)
    )
  );
  const labels = curves.map(({ level, index }) => {
    const distance = radius * level.coeff + LEVEL_LABEL_GAP;
    const at = {
      x: center.x + distance * Math.cos(labelAngle),
      y: center.y + distance * Math.sin(labelAngle),
    };
    return labelPrimitive(
      `fib:label:${index}`,
      at,
      fibLabelText(level, null, properties, features, frame.formatPrice),
      labelStyle(level.color, properties.labelFontSize),
      "center",
      Math.sin(labelAngle) < 0 ? "bottom" : "top"
    );
  });
  return [...fills, ...strokes, ...labels];
}

function circles(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  return [
    ...concentricPrimitives(
      a,
      Math.hypot(b.x - a.x, b.y - a.y),
      0,
      2 * Math.PI,
      -Math.PI / 2,
      properties,
      features,
      frame
    ),
    ...trendPrimitives("fib:trend", [a, b], properties.trendLine),
  ];
}

function speedResistanceArcs(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  // Half circles on B's side of A (canvas angles: π to 2π is the upper half).
  const above = b.y <= a.y;
  const full = features.fullCircles && properties.fullCircles;
  const start = full ? 0 : above ? Math.PI : 0;
  const end = full ? 2 * Math.PI : above ? 2 * Math.PI : Math.PI;
  return [
    ...concentricPrimitives(
      a,
      Math.hypot(b.x - a.x, b.y - a.y),
      start,
      end,
      above ? -Math.PI / 2 : Math.PI / 2,
      properties,
      features,
      frame
    ),
    ...trendPrimitives("fib:trend", [a, b], properties.trendLine),
  ];
}

/** `angle` minus `base`, in (−π, π]: the shorter turn from one to the other. */
function turnAngle(base: number, angle: number): number {
  let turn = angle - base;
  while (turn > Math.PI) {
    turn -= 2 * Math.PI;
  }
  while (turn <= -Math.PI) {
    turn += 2 * Math.PI;
  }
  return turn;
}

function wedge(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b, c] = frame.coordinates;
  if (a === undefined || b === undefined || c === undefined) {
    return firstLeg(frame, properties);
  }
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  const start = Math.atan2(b.y - a.y, b.x - a.x);
  const end = start + turnAngle(start, Math.atan2(c.y - a.y, c.x - a.x));
  const reach =
    radius *
    Math.max(
      1,
      ...visibleLevels(properties.levels).map(({ level }) => level.coeff)
    );
  const edge = (angle: number) => ({
    x: a.x + reach * Math.cos(angle),
    y: a.y + reach * Math.sin(angle),
  });
  const edges: DrawingPrimitive[] = properties.trendLine.visible
    ? [
        segmentPrimitive(
          "fib:edge:b",
          a,
          edge(start),
          properties.trendLine.stroke
        ),
        segmentPrimitive(
          "fib:edge:c",
          a,
          edge(end),
          properties.trendLine.stroke
        ),
      ]
    : [];
  return [
    ...concentricPrimitives(
      a,
      radius,
      start,
      end,
      start,
      properties,
      features,
      frame
    ),
    ...edges,
  ];
}

/** The golden ratio: the spiral grows by it every quarter turn. */
const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;
/** The spiral starts this close to its centre (px). */
const SPIRAL_START_RADIUS = 0.5;
/** Most points of the sampled spiral. */
const MAX_SPIRAL_POINTS = 4000;

/**
 * Points of the golden spiral around `center` through `through`, sampled a few pixels apart
 * from next to the centre to beyond the pane's farthest corner. It turns clockwise on the
 * screen as it grows, or counter-clockwise.
 */
export function goldenSpiralPoints(
  center: Coordinate,
  through: Coordinate,
  counterClockwise: boolean,
  frame: Pick<LevelToolFrame, "width" | "height">
): Coordinate[] {
  const radius = Math.hypot(through.x - center.x, through.y - center.y);
  if (radius < 1e-9) {
    return [];
  }
  const corners = [
    { x: 0, y: 0 },
    { x: frame.width, y: 0 },
    { x: 0, y: frame.height },
    { x: frame.width, y: frame.height },
  ];
  const farthest = Math.max(
    radius,
    ...corners.map(({ x, y }) => Math.hypot(x - center.x, y - center.y))
  );
  const growth = Math.log(GOLDEN_RATIO) / (Math.PI / 2);
  const turnAt = (r: number) => Math.log(r / radius) / growth;
  const first = turnAt(SPIRAL_START_RADIUS);
  const last = turnAt(farthest * GOLDEN_RATIO);
  const base = Math.atan2(through.y - center.y, through.x - center.x);
  const direction = counterClockwise ? -1 : 1;

  const points: Coordinate[] = [];
  let turn = first;
  while (turn <= last && points.length < MAX_SPIRAL_POINTS) {
    const r = radius * Math.exp(growth * turn);
    const angle = base + direction * turn;
    points.push({
      x: center.x + r * Math.cos(angle),
      y: center.y + r * Math.sin(angle),
    });
    turn += Math.min(Math.PI / 36, CURVE_STEP / r);
  }
  return points;
}

function spiral(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [a, b] = frame.coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  // The spiral in the trend line's colour with the level width and style (unverified).
  const points = goldenSpiralPoints(
    a,
    b,
    features.counterClockwise && properties.counterClockwise,
    frame
  );
  return [
    polylinePrimitive(
      "fib:spiral",
      points,
      levelStroke(properties.trendLine.stroke.color, properties.levelsStroke)
    ),
    ...trendPrimitives("fib:trend", [a, b], properties.trendLine),
  ];
}

function pitchfan(
  properties: FibProperties,
  frame: LevelToolFrame,
  features: FibToolFeatures
): DrawingPrimitive[] {
  const [p1, p2, p3] = frame.coordinates;
  if (p1 === undefined || p2 === undefined || p3 === undefined) {
    return firstLeg(frame, properties);
  }
  const middle = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
  const half = { x: p2.x - middle.x, y: p2.y - middle.y };
  const sides = [
    { name: "up", sign: 1 },
    { name: "down", sign: -1 },
  ];
  const levels = byValue(
    visibleLevels(properties.levels),
    ({ level }) => level.coeff
  );
  const targetOf = (coeff: number, sign: number) => ({
    x: middle.x + sign * coeff * half.x,
    y: middle.y + sign * coeff * half.y,
  });
  const medianEnd = rayEnd(p1, middle, frame);

  const fills =
    features.fill && properties.fill.visible
      ? sides.flatMap(({ name, sign }) => {
          // From the median out: each band takes the colour of its outer level (unverified).
          const ends = levels.map((entry) =>
            rayEnd(p1, targetOf(entry.level.coeff, sign), frame)
          );
          return levels.flatMap(({ level, index }, at) => {
            const inner = at === 0 ? medianEnd : ends[at - 1];
            const outer = ends[at];
            return inner === undefined ||
              inner === null ||
              outer === undefined ||
              outer === null
              ? []
              : [
                  areaPrimitive(
                    `fib:fill:${name}:${index}`,
                    [p1, inner, outer],
                    levelFill(level.color, properties.fill)
                  ),
                ];
          });
        })
      : [];
  const rays = sides.flatMap(({ name, sign }) =>
    levels.flatMap(({ level, index }) => {
      const end = rayEnd(p1, targetOf(level.coeff, sign), frame);
      return end === null
        ? []
        : [
            segmentPrimitive(
              `fib:level:${name}:${index}`,
              p1,
              end,
              levelStroke(level.color, properties.levelsStroke)
            ),
          ];
    })
  );
  const labels = sides.flatMap(({ name, sign }) =>
    levels.map(({ level, index }) =>
      labelPrimitive(
        `fib:label:${name}:${index}`,
        targetOf(level.coeff, sign),
        fibLabelText(level, null, properties, features, frame.formatPrice),
        labelStyle(level.color, properties.labelFontSize),
        "left",
        "bottom"
      )
    )
  );
  const median: DrawingPrimitive[] =
    properties.trendLine.visible && medianEnd !== null
      ? [
          segmentPrimitive(
            "fib:median",
            p1,
            medianEnd,
            properties.trendLine.stroke
          ),
          segmentPrimitive("fib:base", p2, p3, properties.trendLine.stroke),
        ]
      : [];
  return [...fills, ...rays, ...median, ...labels];
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/**
 * What a Fibonacci tool draws from its points and properties, in drawing order (fills under
 * lines, labels on top). Lines catch the pointer; fills and labels do not. While the tool is
 * drawn it shows what its points so far allow (the first leg of a three-point tool).
 */
export function fibonacciPrimitives(
  tool: FibTool,
  properties: FibProperties,
  frame: LevelToolFrame
): DrawingPrimitive[] {
  const features = FIB_TOOL_FEATURES[tool];
  switch (tool) {
    case "fibRetracement":
      return retracement(properties, frame, features);
    case "trendBasedFibExtension":
      return extension(properties, frame, features);
    case "fibChannel":
      return channel(properties, frame, features);
    case "fibTimeZone":
      return timeZone(properties, frame, features);
    case "trendBasedFibTime":
      return trendBasedTime(properties, frame, features);
    case "fibSpeedResistanceFan":
      return speedResistanceFan(properties, frame, features);
    case "fibCircles":
      return circles(properties, frame, features);
    case "fibSpiral":
      return spiral(properties, frame, features);
    case "fibSpeedResistanceArcs":
      return speedResistanceArcs(properties, frame, features);
    case "fibWedge":
      return wedge(properties, frame, features);
    case "pitchfan":
      return pitchfan(properties, frame, features);
  }
}
