import type { Coordinate, Period } from "klinecharts";
import { irwinHallNormal, mulberry32 } from "@ltx-lab/ta";

import { themeColor } from "../../display/chartColor";
import type { ChartColor } from "../../types/client/color";
import type { DrawingPrimitive } from "../figures";
import { drawingAtPoints, drawingWithProperties } from "../serialize";
import type {
  BarsPatternBar,
  BarsPatternMode,
  BarsPatternProperties,
  ChartDrawingPoint,
  Drawing,
  DrawingFill,
  DrawingStroke,
  GhostFeedProperties,
  PositionForecastProperties,
  SectorProperties,
} from "../types";
import {
  arrowHead,
  formatDuration,
  type PaneBox,
  type TextMeasure,
} from "./lines";
import { textBoxPrimitives } from "./measurers";

// ---------------------------------------------------------------------------------------------
// Bars
// ---------------------------------------------------------------------------------------------

/** A chart bar's time and prices (a klinecharts `KLineData` fits it). */
export type ForecastBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const SECOND_MS = 1_000;

/** Milliseconds of one unit of each fixed-length period type. */
const PERIOD_UNIT_MS: Partial<Record<Period["type"], number>> = {
  second: SECOND_MS,
  minute: 60 * SECOND_MS,
  hour: 3_600 * SECOND_MS,
  day: 86_400 * SECOND_MS,
  week: 604_800 * SECOND_MS,
};

/**
 * One chart bar (ms): the period's length for the fixed-length periods, else the spacing of
 * the last two bars; `null` when neither is known.
 */
export function barDurationMs(
  period: Period | null,
  bars: readonly { timestamp: number }[]
): number | null {
  const unit = period === null ? undefined : PERIOD_UNIT_MS[period.type];
  if (period !== null && unit !== undefined && period.span > 0) {
    return unit * period.span;
  }
  const last = bars[bars.length - 1];
  const previous = bars[bars.length - 2];
  return last === undefined || previous === undefined
    ? null
    : last.timestamp - previous.timestamp;
}

/** The bars opening from `from` to `to` (both included), oldest first. */
export function barsBetween<Bar extends { timestamp: number }>(
  bars: readonly Bar[],
  from: number,
  to: number
): Bar[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  return bars.filter(({ timestamp }) => timestamp >= low && timestamp <= high);
}

// ---------------------------------------------------------------------------------------------
// Position forecast
// ---------------------------------------------------------------------------------------------

/** Where a position forecast stands on the chart's bars. */
export type ForecastStatus = "success" | "failure" | "intermediate";

/**
 * The forecast from the source S to the target T (TradingView docs): after S, the target price is
 * reached before T's time → success; T's time passed without it → failure; otherwise it is
 * still open (intermediate). A bar reaches the target with its high (a target above S) or its
 * low (a target below). The source bar itself is not counted (unverified); the time has passed
 * once a bar opens at or after T's time (unverified).
 */
export function forecastStatus(
  source: ChartDrawingPoint,
  target: ChartDrawingPoint,
  bars: readonly ForecastBar[]
): ForecastStatus {
  const rising = target.value >= source.value;
  let passed = false;
  for (const bar of bars) {
    if (bar.timestamp <= source.timestamp) {
      continue;
    }
    if (bar.timestamp >= target.timestamp) {
      passed = true;
    }
    if (bar.timestamp > target.timestamp) {
      break;
    }
    const reached = rising ? bar.high >= target.value : bar.low <= target.value;
    if (reached) {
      return "success";
    }
  }
  return passed ? "failure" : "intermediate";
}

/** The colour of a forecast's status. */
export function forecastStatusColor(
  properties: PositionForecastProperties,
  status: ForecastStatus
): ChartColor {
  switch (status) {
    case "success":
      return properties.successColor;
    case "failure":
      return properties.failureColor;
    case "intermediate":
      return properties.intermediateColor;
  }
}

/** The rows of the target label (format unverified): price, change and percent, time span. */
export function forecastTargetRows(
  source: ChartDrawingPoint,
  target: ChartDrawingPoint,
  formatPrice: (price: number) => string
): string[] {
  const change = target.value - source.value;
  const percent =
    source.value === 0
      ? ""
      : ` (${((change / Math.abs(source.value)) * 100).toFixed(2)}%)`;
  return [
    formatPrice(target.value),
    `${formatPrice(change)}${percent}`,
    formatDuration(target.timestamp - source.timestamp),
  ];
}

/** Radius of the source and target marks (px, unverified). */
const FORECAST_MARK_RADIUS = 4;

export type PositionForecastGeometryInput = {
  properties: PositionForecastProperties;
  status: ForecastStatus;
  a: Coordinate;
  b: Coordinate;
  sourceRows: readonly string[];
  targetRows: readonly string[];
  box: PaneBox;
  measure: TextMeasure;
};

/**
 * A position forecast: the arrow from S to T, the marks of both points, the source label
 * (its price) in the source colour and the target label in the status colour.
 */
export function positionForecastPrimitives(
  input: PositionForecastGeometryInput
): DrawingPrimitive[] {
  const { properties, a, b } = input;
  const statusColor = forecastStatusColor(properties, input.status);
  const arrow: DrawingPrimitive[] = [
    {
      kind: "segment",
      key: "line",
      from: a,
      to: b,
      stroke: properties.stroke,
      events: true,
    },
  ];
  const head = arrowHead("line:head", b, a, properties.stroke);
  if (head !== null) {
    arrow.push(head);
  }
  const mark = (
    key: string,
    at: Coordinate,
    color: ChartColor
  ): DrawingPrimitive => ({
    kind: "circle",
    key,
    center: at,
    radius: FORECAST_MARK_RADIUS,
    fill: { visible: true, color },
    border: null,
    events: false,
  });
  const rising = b.y <= a.y;
  const style = {
    color: themeColor("foreground"),
    size: 12,
    bold: false,
    italic: false,
  };
  const label = (
    key: string,
    rows: readonly string[],
    at: Coordinate,
    above: boolean,
    color: ChartColor
  ) =>
    textBoxPrimitives({
      key,
      rows,
      at,
      placement: above ? "above" : "below",
      style,
      background: { visible: true, color },
      border: null,
      box: input.box,
      measure: input.measure,
    });
  return [
    ...arrow,
    mark("source", a, properties.sourceColor),
    mark("target", b, statusColor),
    ...label(
      "label:source",
      input.sourceRows,
      a,
      !rising,
      properties.sourceColor
    ),
    ...label("label:target", input.targetRows, b, rising, statusColor),
  ];
}

// ---------------------------------------------------------------------------------------------
// Bars pattern
// ---------------------------------------------------------------------------------------------

/**
 * A copy of the source bars relative to the first copied open (each price divided by it), as
 * the pattern stores it; `null` without bars or with a first open of 0.
 */
export function barsPatternSnapshot(
  bars: readonly ForecastBar[],
  timeframe: number
): BarsPatternProperties["snapshot"] {
  const first = bars[0];
  if (first === undefined || first.open === 0) {
    return null;
  }
  const base = first.open;
  return {
    timeframe,
    bars: bars.map((bar) => ({
      open: bar.open / base,
      high: bar.high / base,
      low: bar.low / base,
      close: bar.close / base,
    })),
  };
}

/**
 * The copied bars as drawn (TradingView docs): mirrored = reversed in time (each bar's open
 * and close swap), flipped = inverted in price around the first open (each relative price p
 * becomes 2 − p, so high and low swap).
 */
export function barsPatternBars(
  bars: readonly BarsPatternBar[],
  mirrored: boolean,
  flipped: boolean
): BarsPatternBar[] {
  const ordered = mirrored
    ? [...bars]
        .reverse()
        .map((bar) => ({ ...bar, open: bar.close, close: bar.open }))
    : bars.map((bar) => ({ ...bar }));
  return flipped
    ? ordered.map((bar) => ({
        open: 2 - bar.open,
        high: 2 - bar.low,
        low: 2 - bar.high,
        close: 2 - bar.close,
      }))
    : ordered;
}

/** Bar width as a share of the space per bar (unverified). */
const PATTERN_BAR_SHARE = 0.6;

export type BarsPatternGeometryInput = {
  mode: BarsPatternMode;
  color: ChartColor;
  /** Relative bars in drawing order (`barsPatternBars`). */
  bars: readonly BarsPatternBar[];
  /** Pixels of the copy's first and last bar. */
  a: Coordinate;
  b: Coordinate;
  /** The price the relative 1 is drawn at (the copy's first open). */
  anchor: number;
  toY: (price: number) => number;
};

/**
 * The copied bars from `a` to `b`, evenly spaced: HL bars (high to low), OC bars (open to
 * close), or a line through the opens, highs, lows or closes.
 */
export function barsPatternPrimitives(
  input: BarsPatternGeometryInput
): DrawingPrimitive[] {
  const { bars, a, b, anchor, toY } = input;
  const count = bars.length;
  if (count === 0) {
    return [];
  }
  const step = count > 1 ? (b.x - a.x) / (count - 1) : 0;
  const xAt = (index: number) => a.x + index * step;
  const y = (relative: number) => toY(anchor * relative);
  const lineValue = (bar: BarsPatternBar): number => {
    switch (input.mode) {
      case "lineOpen":
        return bar.open;
      case "lineHigh":
        return bar.high;
      case "lineLow":
        return bar.low;
      case "hlBars":
      case "ocBars":
      case "lineClose":
        return bar.close;
    }
  };
  switch (input.mode) {
    case "hlBars":
    case "ocBars": {
      const width = Math.max(
        1,
        Math.min(12, Math.round(Math.abs(step) * PATTERN_BAR_SHARE))
      );
      const stroke: DrawingStroke = {
        color: input.color,
        width,
        style: "solid",
      };
      return bars.map((bar, index): DrawingPrimitive => {
        const x = xAt(index);
        const [top, bottom] =
          input.mode === "hlBars" ? [bar.high, bar.low] : [bar.open, bar.close];
        return {
          kind: "segment",
          key: `bar:${index}`,
          from: { x, y: y(top) },
          to: { x, y: y(bottom) },
          stroke,
          events: true,
        };
      });
    }
    case "lineOpen":
    case "lineHigh":
    case "lineLow":
    case "lineClose":
      return [
        {
          kind: "polyline",
          key: "line",
          points: bars.map((bar, index) => ({
            x: xAt(index),
            y: y(lineValue(bar)),
          })),
          stroke: { color: input.color, width: 2, style: "solid" },
          events: true,
        },
      ];
  }
}

/**
 * A new bars pattern with its snapshot (TradingView docs): the chart's bars between its two points,
 * relative to the first open, in the chart's timeframe; the copy starts on the source (its
 * first point at the first open, its second at the last close). `null` without bars.
 */
export function barsPatternWithSnapshot(
  drawing: Drawing,
  bars: readonly ForecastBar[],
  timeframe: number
): Drawing | null {
  if (drawing.tool !== "barsPattern" || drawing.properties.snapshot !== null) {
    return null;
  }
  const [first, second] = drawing.points;
  const source = barsBetween(bars, first.timestamp, second.timestamp);
  const snapshot = barsPatternSnapshot(source, timeframe);
  const open = source[0]?.open;
  const close = source[source.length - 1]?.close;
  if (snapshot === null || open === undefined || close === undefined) {
    return null;
  }
  const withSnapshot = drawingWithProperties(drawing, {
    ...drawing.properties,
    snapshot,
  });
  return withSnapshot === null
    ? null
    : drawingAtPoints(withSnapshot, [
        { timestamp: first.timestamp, value: open },
        { timestamp: second.timestamp, value: close },
      ]);
}

// ---------------------------------------------------------------------------------------------
// Ghost feed
// ---------------------------------------------------------------------------------------------

/** A synthetic bar of a ghost feed. */
export type GhostBar = ForecastBar;

export type GhostFeedInput = {
  /** The anchors in click order. */
  anchors: readonly ChartDrawingPoint[];
  /** One chart bar (ms). */
  barMs: number;
  averageHL: number;
  /** Percent. */
  variance: number;
  seed: number;
  /**
   * The price unit of `averageHL` (unverified): the symbol's tick, else the smallest price
   * step of its precision.
   */
  priceUnit: number;
};

/**
 * The synthetic bars of a ghost feed (TradingView docs; the synthesis is unverified): per
 * segment between two anchors one bar per chart bar, its close on the segment, its open the
 * previous close (the first open is the first anchor's price). Its high-low range is
 * `averageHL` price units scaled by 1 + variance % × a standard normal number (never below 0);
 * what the range leaves beyond the body is split between the wicks by a uniform number. Every
 * number comes from one mulberry32 stream of the seed, so the same drawing gives the same bars.
 */
export function ghostFeedBars(input: GhostFeedInput): GhostBar[] {
  const next = mulberry32(input.seed);
  const bars: GhostBar[] = [];
  const first = input.anchors[0];
  if (first === undefined || !(input.barMs > 0)) {
    return bars;
  }
  let previousClose = first.value;
  for (let index = 1; index < input.anchors.length; index += 1) {
    const from = input.anchors[index - 1];
    const to = input.anchors[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    const count = Math.round((to.timestamp - from.timestamp) / input.barMs);
    for (let step = 1; step <= count; step += 1) {
      const close = from.value + ((to.value - from.value) * step) / count;
      const open = previousClose;
      const scale = Math.max(
        0,
        1 + (input.variance / 100) * irwinHallNormal(next)
      );
      const range = input.averageHL * input.priceUnit * scale;
      const wicks = Math.max(0, range - Math.abs(close - open));
      const upper = wicks * next();
      bars.push({
        timestamp: from.timestamp + step * input.barMs,
        open,
        high: Math.max(open, close) + upper,
        low: Math.min(open, close) - (wicks - upper),
        close,
      });
      previousClose = close;
    }
  }
  return bars;
}

/** Body width as a share of the space per bar (unverified). */
const GHOST_BODY_SHARE = 0.7;

export type GhostFeedGeometryInput = {
  properties: GhostFeedProperties;
  bars: readonly GhostBar[];
  /** Pixel x of a time and pixel y of a price. */
  toX: (timestamp: number) => number;
  toY: (price: number) => number;
  /** Space per bar (px). */
  barSpace: number;
  /** The anchors (pixels), drawn as a path while the feed is drawn or selected. */
  path: readonly Coordinate[] | null;
};

function withOpacity(color: ChartColor, opacity: number): ChartColor {
  return { ...color, opacity: color.opacity * opacity };
}

/** The ghost feed's candles (body, border, wick per the candle settings) and its path. */
export function ghostFeedPrimitives(
  input: GhostFeedGeometryInput
): DrawingPrimitive[] {
  const { properties, toX, toY } = input;
  const { candle, opacity } = properties;
  const half = Math.max(0.5, (input.barSpace * GHOST_BODY_SHARE) / 2);
  const primitives: DrawingPrimitive[] = [];
  input.bars.forEach((bar, index) => {
    const x = toX(bar.timestamp);
    const up = bar.close >= bar.open;
    if (candle.drawWick) {
      primitives.push({
        kind: "segment",
        key: `wick:${index}`,
        from: { x, y: toY(bar.high) },
        to: { x, y: toY(bar.low) },
        stroke: {
          color: withOpacity(candle.wickColor, opacity),
          width: 1,
          style: "solid",
        },
        events: false,
      });
    }
    const top = toY(Math.max(bar.open, bar.close));
    const bottom = Math.max(top + 1, toY(Math.min(bar.open, bar.close)));
    const body: DrawingFill = {
      visible: true,
      color: withOpacity(up ? candle.upColor : candle.downColor, opacity),
    };
    primitives.push({
      kind: "polygon",
      key: `body:${index}`,
      points: [
        { x: x - half, y: top },
        { x: x + half, y: top },
        { x: x + half, y: bottom },
        { x: x - half, y: bottom },
      ],
      fill: body,
      border: candle.drawBorder
        ? {
            color: withOpacity(
              up ? candle.borderUpColor : candle.borderDownColor,
              opacity
            ),
            width: 1,
            style: "solid",
          }
        : null,
      events: true,
    });
  });
  if (input.path !== null && input.path.length >= 2) {
    primitives.push({
      kind: "polyline",
      key: "path",
      points: [...input.path],
      stroke: { color: candle.wickColor, width: 1, style: "dashed" },
      events: true,
    });
  }
  return primitives;
}

// ---------------------------------------------------------------------------------------------
// Sector
// ---------------------------------------------------------------------------------------------

/** Arc samples per radian of a sector's edge. */
const SECTOR_SAMPLES_PER_RADIAN = 24;

/**
 * The sector's edge: the arc around `center` of the radius to `start`, from the angle of
 * `start` to the angle of `end`, the shorter way round (unverified); `null` without a radius.
 */
export function sectorArc(
  center: Coordinate,
  start: Coordinate,
  end: Coordinate
): Coordinate[] | null {
  const radius = Math.hypot(start.x - center.x, start.y - center.y);
  if (radius === 0) {
    return null;
  }
  const from = Math.atan2(start.y - center.y, start.x - center.x);
  const to = Math.atan2(end.y - center.y, end.x - center.x);
  let sweep = to - from;
  while (sweep > Math.PI) {
    sweep -= 2 * Math.PI;
  }
  while (sweep < -Math.PI) {
    sweep += 2 * Math.PI;
  }
  const samples = Math.max(
    2,
    Math.ceil(Math.abs(sweep) * SECTOR_SAMPLES_PER_RADIAN)
  );
  return Array.from({ length: samples + 1 }, (_, index) => {
    const angle = from + (sweep * index) / samples;
    return {
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    };
  });
}

/**
 * A sector (unverified): the filled slice from the centre to its arc (centre, start radius,
 * end angle), its outline in the line, and the text at the middle of the slice.
 */
export function sectorPrimitives(
  properties: SectorProperties,
  center: Coordinate,
  start: Coordinate,
  end: Coordinate | null
): DrawingPrimitive[] {
  if (end === null) {
    return [
      {
        kind: "segment",
        key: "radius",
        from: center,
        to: start,
        stroke: properties.stroke,
        events: true,
      },
    ];
  }
  const arc = sectorArc(center, start, end);
  if (arc === null) {
    return [];
  }
  const slice: DrawingPrimitive = {
    kind: "polygon",
    key: "sector",
    points: [center, ...arc],
    fill: properties.fill.visible ? properties.fill : null,
    border: properties.stroke,
    events: true,
  };
  const middle = arc[Math.floor(arc.length / 2)] ?? start;
  const text = properties.text;
  if (text.content === "") {
    return [slice];
  }
  return [
    slice,
    {
      kind: "text",
      key: "text",
      at: {
        x: (center.x + middle.x) / 2,
        y: (center.y + middle.y) / 2,
      },
      text: text.content,
      style: text.style,
      align: text.horzAlign,
      baseline: text.vertAlign,
      background: null,
      border: null,
      padding: 2,
      events: false,
    },
  ];
}
