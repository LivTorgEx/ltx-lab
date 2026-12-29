import { linearRegressionChannel } from "@ltx-lab/ta";
import type { Coordinate } from "klinecharts";

import {
  priceSourceValue,
  type PriceSourceBar,
} from "../../chartTypes/priceSource";
import type { DrawingPrimitive } from "../figures";
import { handlePosition, type PlacedHandle } from "../handles";
import type {
  ChannelProperties,
  ChannelTool,
  DrawingFill,
  DrawingLabel,
  DrawingStroke,
  ParallelChannelProperties,
  RegressionTrendProperties,
} from "../types";
import {
  bandPolygon,
  extendedSegment,
  lineText,
  STATS_TEXT_STYLE,
  type PaneBox,
  type TrendPrimitive,
} from "./lines";

/** The trend tools of the CHANNELS section. */
export type ChannelSectionTool =
  | "parallelChannel"
  | "regressionTrend"
  | ChannelTool;

type Line = [Coordinate, Coordinate];

function lineFigure(
  key: string,
  line: readonly [Coordinate, Coordinate],
  stroke: DrawingStroke,
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): DrawingPrimitive | null {
  const drawn = extendedSegment(line[0], line[1], extendLeft, extendRight, box);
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

function bandFigure(
  key: string,
  first: Line,
  second: Line,
  fill: DrawingFill,
  extendLeft: boolean,
  extendRight: boolean,
  box: PaneBox
): DrawingPrimitive | null {
  if (!fill.visible) {
    return null;
  }
  const points = bandPolygon(first, second, extendLeft, extendRight, box);
  return points.length < 3
    ? null
    : { kind: "polygon", key, points, fill, border: null, events: false };
}

function labelFigure(label: DrawingLabel, line: Line): TrendPrimitive | null {
  return label.visible ? lineText("label", label, line[0], line[1]) : null;
}

function present<T>(items: readonly (T | null)[]): T[] {
  return items.flatMap((item) => (item === null ? [] : [item]));
}

function shifted(line: Line, dx: number, dy: number): Line {
  return [
    { x: line[0].x + dx, y: line[0].y + dy },
    { x: line[1].x + dx, y: line[1].y + dy },
  ];
}

// ---------------------------------------------------------------------------------------------
// Parallel channel
// ---------------------------------------------------------------------------------------------

/**
 * How far the parallel line through `c` lies from the base line `a`–`b` (px): vertically,
 * or horizontally for a vertical base line.
 */
export function parallelOffset(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): { dx: number; dy: number } {
  if (a.x === b.x) {
    return { dx: c.x - a.x, dy: 0 };
  }
  const baseY = a.y + ((b.y - a.y) * (c.x - a.x)) / (b.x - a.x);
  return { dx: 0, dy: c.y - baseY };
}

/** The base line, the parallel line through the third point and the middle line between. */
export function parallelChannelLines(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): { base: Line; parallel: Line; middle: Line } {
  const base: Line = [{ ...a }, { ...b }];
  const { dx, dy } = parallelOffset(a, b, c);
  return {
    base,
    parallel: shifted(base, dx, dy),
    middle: shifted(base, dx / 2, dy / 2),
  };
}

/**
 * Where a parallel channel keeps its third point (px): the start of the parallel line through
 * `through`, at the first point's x (for a vertical base line, at its y). The channel spans the
 * base line's times, so the third point's handle and its axis labels stay on the drawing
 * wherever the pointer placed the parallel line.
 */
export function parallelChannelStart(
  a: Coordinate,
  b: Coordinate,
  through: Coordinate
): Coordinate {
  return parallelChannelLines(a, b, through).parallel[0];
}

/**
 * The parallel channel at its points (px): the fill between the lines, the base line, the
 * parallel line through the third point and the middle line, extended alike, then the label
 * along the base line. While the third point is not placed, the base line alone.
 */
export function parallelChannelPrimitives(
  properties: ParallelChannelProperties,
  points: readonly Coordinate[],
  box: PaneBox
): TrendPrimitive[] {
  const [a, b, c] = points;
  if (a === undefined || b === undefined) {
    return [];
  }
  const { extendLeft, extendRight, stroke } = properties;
  if (c === undefined) {
    return present([
      lineFigure("line:base", [a, b], stroke, extendLeft, extendRight, box),
    ]);
  }
  const { base, parallel, middle } = parallelChannelLines(a, b, c);
  return present<TrendPrimitive>([
    bandFigure(
      "fill",
      base,
      parallel,
      properties.fill,
      extendLeft,
      extendRight,
      box
    ),
    lineFigure("line:base", base, stroke, extendLeft, extendRight, box),
    lineFigure("line:parallel", parallel, stroke, extendLeft, extendRight, box),
    properties.midline.visible
      ? lineFigure(
          "line:middle",
          middle,
          properties.midline.stroke,
          extendLeft,
          extendRight,
          box
        )
      : null,
    labelFigure(properties.label, base),
  ]);
}

/** The parallel channel's derived handle: the middle of the parallel line (moves the offset). */
export function parallelChannelHandles(
  points: readonly Coordinate[]
): PlacedHandle[] {
  const at = handlePosition("parallelChannel", "width", points);
  return at === null ? [] : [{ name: "width", at }];
}

// ---------------------------------------------------------------------------------------------
// Flat top/bottom and disjoint channel
// ---------------------------------------------------------------------------------------------

/** The trend line `a`–`b` and the flat line at the third point's price over the same span. */
export function flatTopBottomLines(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): { trend: Line; flat: Line } {
  return {
    trend: [{ ...a }, { ...b }],
    flat: [
      { x: a.x, y: c.y },
      { x: b.x, y: c.y },
    ],
  };
}

/**
 * The line `a`–`b` and the second line from `c` with the mirrored slope over the same time
 * span: it rises as much as the first one falls (geometry unverified).
 */
export function disjointChannelLines(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): { first: Line; second: Line } {
  return {
    first: [{ ...a }, { ...b }],
    second: [{ ...c }, { x: c.x + (b.x - a.x), y: c.y - (b.y - a.y) }],
  };
}

/** The two lines of a flat top/bottom or a disjoint channel. */
export function channelLines(
  tool: ChannelTool,
  a: Coordinate,
  b: Coordinate,
  c: Coordinate
): { first: Line; second: Line } {
  if (tool === "disjointChannel") {
    return disjointChannelLines(a, b, c);
  }
  const { trend, flat } = flatTopBottomLines(a, b, c);
  return { first: trend, second: flat };
}

/**
 * Flat top/bottom or disjoint channel at its points (px): the fill between the two lines,
 * the lines (extended alike) and the label along the first line. While the third point is
 * not placed, the first line alone.
 */
export function channelPrimitives(
  tool: ChannelTool,
  properties: ChannelProperties,
  points: readonly Coordinate[],
  box: PaneBox
): TrendPrimitive[] {
  const [a, b, c] = points;
  if (a === undefined || b === undefined) {
    return [];
  }
  const { extendLeft, extendRight, stroke } = properties;
  if (c === undefined) {
    return present([
      lineFigure("line:first", [a, b], stroke, extendLeft, extendRight, box),
    ]);
  }
  const lines = channelLines(tool, a, b, c);
  return present<TrendPrimitive>([
    bandFigure(
      "fill",
      lines.first,
      lines.second,
      properties.fill,
      extendLeft,
      extendRight,
      box
    ),
    lineFigure("line:first", lines.first, stroke, extendLeft, extendRight, box),
    lineFigure(
      "line:second",
      lines.second,
      stroke,
      extendLeft,
      extendRight,
      box
    ),
    labelFigure(properties.label, lines.first),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Regression trend
// ---------------------------------------------------------------------------------------------

/** A bar the regression reads: its open time and prices. */
export type RegressionBar = PriceSourceBar & { timestamp: number };

/** A line of the regression channel: its price at the first and at the last bar. */
export type RegressionLine = { start: number; end: number };

/** The regression channel over the bars between the two points, in value space. */
export type RegressionChannel = {
  /** Open times of the first and of the last bar used. */
  from: number;
  to: number;
  base: RegressionLine;
  /** `null` when the upper (lower) deviation is not used. */
  upper: RegressionLine | null;
  lower: RegressionLine | null;
  pearsonR: number;
};

/**
 * The number of leading bars (`bars` ascending) that `before` holds for: the index of the
 * first bar it does not hold for.
 */
function leadingBars(
  bars: readonly RegressionBar[],
  before: (timestamp: number) => boolean
): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bar = bars[middle];
    if (bar !== undefined && before(bar.timestamp)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * The least-squares line of the source over the bars opening between the two times (either
 * order; `bars` ascending), with the upper and lower lines at the deviation multiples of the
 * residuals' standard deviation (n − 1, TradingView's `calcDev`, unverified; the lower deviation
 * is negative by default) and Pearson's R (`@ltx-lab/ta`). `null` under two bars.
 */
export function regressionChannel(
  bars: readonly RegressionBar[],
  first: number,
  second: number,
  inputs: RegressionTrendProperties["inputs"]
): RegressionChannel | null {
  const from = Math.min(first, second);
  const to = Math.max(first, second);
  const span = bars.slice(
    leadingBars(bars, (timestamp) => timestamp < from),
    leadingBars(bars, (timestamp) => timestamp <= to)
  );
  const oldest = span[0];
  const newest = span[span.length - 1];
  if (oldest === undefined || newest === undefined || span.length < 2) {
    return null;
  }
  const newestFirst = [...span].reverse();
  const channel = linearRegressionChannel({
    source: newestFirst.map((bar) => priceSourceValue(bar, inputs.source)),
    high: newestFirst.map((bar) => bar.high),
    low: newestFirst.map((bar) => bar.low),
    length: span.length,
    upper: { useDeviation: true, multiplier: inputs.upperDeviation },
    lower: { useDeviation: true, multiplier: -inputs.lowerDeviation },
  });
  if (channel === undefined) {
    return null;
  }
  return {
    from: oldest.timestamp,
    to: newest.timestamp,
    base: { start: channel.startPrice, end: channel.endPrice },
    upper: inputs.useUpper
      ? { start: channel.upperStartPrice, end: channel.upperEndPrice }
      : null,
    lower: inputs.useLower
      ? { start: channel.lowerStartPrice, end: channel.lowerEndPrice }
      : null,
    pearsonR: channel.pearsonR,
  };
}

/** Pearson's R as the regression trend writes it (unverified: four decimals). */
export function formatPearsonsR(value: number): string {
  return value.toFixed(4);
}

/**
 * The regression trend's handles: the ends of its base line, at the first and the last bar.
 * The prices of its points are not used, so its handles sit on the drawing, not at
 * the clicked prices; dragging one moves that end along the bars (`drawings/handles.ts`).
 */
export function regressionTrendHandles(
  channel: RegressionChannel,
  xOf: (timestamp: number) => number,
  yOf: (value: number) => number
): PlacedHandle[] {
  return [
    { name: "left", at: { x: xOf(channel.from), y: yOf(channel.base.start) } },
    { name: "right", at: { x: xOf(channel.to), y: yOf(channel.base.end) } },
  ];
}

/**
 * The regression trend's shapes: the fill between its outer lines, the base, upper and lower
 * lines from the first to the last bar ("Extend lines" extends them to the right, unverified), and
 * Pearson's R below the start of the lowest line.
 */
export function regressionTrendPrimitives(
  channel: RegressionChannel,
  properties: RegressionTrendProperties,
  xOf: (timestamp: number) => number,
  yOf: (value: number) => number,
  box: PaneBox
): TrendPrimitive[] {
  const x1 = xOf(channel.from);
  const x2 = xOf(channel.to);
  const pixels = (line: RegressionLine): Line => [
    { x: x1, y: yOf(line.start) },
    { x: x2, y: yOf(line.end) },
  ];
  const base = pixels(channel.base);
  const upper = channel.upper === null ? null : pixels(channel.upper);
  const lower = channel.lower === null ? null : pixels(channel.lower);
  const extend = properties.extendLines;
  const outer = upper ?? base;
  const inner = lower ?? base;
  const below = lower ?? base;
  return present<TrendPrimitive>([
    upper === null && lower === null
      ? null
      : bandFigure("fill", outer, inner, properties.fill, false, extend, box),
    properties.baseLine.visible
      ? lineFigure(
          "line:base",
          base,
          properties.baseLine.stroke,
          false,
          extend,
          box
        )
      : null,
    upper !== null && properties.upLine.visible
      ? lineFigure(
          "line:upper",
          upper,
          properties.upLine.stroke,
          false,
          extend,
          box
        )
      : null,
    lower !== null && properties.downLine.visible
      ? lineFigure(
          "line:lower",
          lower,
          properties.downLine.stroke,
          false,
          extend,
          box
        )
      : null,
    properties.showPearsonsR
      ? {
          kind: "text",
          key: "pearsons_r",
          at: { x: below[0].x, y: below[0].y + 4 },
          text: formatPearsonsR(channel.pearsonR),
          style: {
            ...STATS_TEXT_STYLE,
            color: properties.baseLine.stroke.color,
          },
          align: "center",
          baseline: "top",
          background: null,
          border: null,
          padding: 0,
          events: false,
        }
      : null,
  ]);
}
