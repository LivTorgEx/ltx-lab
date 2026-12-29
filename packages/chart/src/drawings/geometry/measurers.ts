import type { Coordinate } from "klinecharts";

import { formatProfileVolume } from "../../chartTypes/lowerTimeframes";
import { themeColor } from "../../display/chartColor";
import type { ChartColor } from "../../types/client/color";
import type { DrawingPrimitive } from "../figures";
import type {
  ChartDrawingPoint,
  DrawingFill,
  DrawingStroke,
  DrawingTextStyle,
  RangeProperties,
  RangeStats,
  RangeTool,
} from "../types";
import {
  arrowHead,
  formatDuration,
  type PaneBox,
  type TextMeasure,
} from "./lines";

// ---------------------------------------------------------------------------------------------
// Text boxes (the labels of the measurers, the position tools and the position forecast)
// ---------------------------------------------------------------------------------------------

/** Where a text box sits against its anchor: above it, below it or centred on it. */
export type TextBoxPlacement = "above" | "below" | "middle";

/** Space inside a text box (px, unverified). */
const TEXT_BOX_PADDING = 6;
/** Space between two rows (px, unverified). */
const TEXT_BOX_ROW_GAP = 4;
/** Distance of a box from its anchor (px, unverified). */
const TEXT_BOX_OFFSET = 6;

export type TextBoxInput = {
  key: string;
  rows: readonly string[];
  /** The box is centred on `at.x`; `at.y` is the edge it sits against (or its middle). */
  at: Coordinate;
  placement: TextBoxPlacement;
  style: DrawingTextStyle;
  background: DrawingFill | null;
  border: DrawingStroke | null;
  box: PaneBox;
  measure: TextMeasure;
};

/**
 * A box of text rows centred on `at.x`, above, below or on `at.y`, kept inside the pane: a
 * background polygon and one text per row. It takes no pointer events.
 */
export function textBoxPrimitives(input: TextBoxInput): DrawingPrimitive[] {
  const rows = input.rows.filter((row) => row !== "");
  if (rows.length === 0) {
    return [];
  }
  const rowHeight = input.style.size + TEXT_BOX_ROW_GAP;
  const width =
    Math.max(...rows.map((row) => input.measure(row, input.style))) +
    2 * TEXT_BOX_PADDING;
  const height =
    rows.length * rowHeight - TEXT_BOX_ROW_GAP + 2 * TEXT_BOX_PADDING;
  const top =
    input.placement === "above"
      ? input.at.y - TEXT_BOX_OFFSET - height
      : input.placement === "below"
        ? input.at.y + TEXT_BOX_OFFSET
        : input.at.y - height / 2;
  const x = Math.max(
    0,
    Math.min(input.box.width - width, input.at.x - width / 2)
  );
  const y = Math.max(0, Math.min(input.box.height - height, top));
  const background: DrawingPrimitive[] =
    input.background === null && input.border === null
      ? []
      : [
          {
            kind: "polygon",
            key: `${input.key}:box`,
            points: [
              { x, y },
              { x: x + width, y },
              { x: x + width, y: y + height },
              { x, y: y + height },
            ],
            fill: input.background,
            border: input.border,
            events: false,
          },
        ];
  const texts = rows.map(
    (row, index): DrawingPrimitive => ({
      kind: "text",
      key: `${input.key}:${index}`,
      at: { x: x + width / 2, y: y + TEXT_BOX_PADDING + index * rowHeight },
      text: row,
      style: input.style,
      align: "center",
      baseline: "top",
      background: null,
      border: null,
      padding: 0,
      events: false,
    })
  );
  return [...background, ...texts];
}

// ---------------------------------------------------------------------------------------------
// Range stats
// ---------------------------------------------------------------------------------------------

/** What the stats of a range are computed from. */
export type RangeMeasureInput = {
  from: ChartDrawingPoint;
  to: ChartDrawingPoint;
  /** Bars from the first point to the second (negative when it is earlier). */
  bars: number;
  /** Volume of the bars between the two times; `null` without bars there. */
  volume: number | null;
  /** The symbol's price tick; `null` when the symbol has none (no tick stat). */
  tickSize: number | null;
};

/** The values a range's label shows, from its first point to its second. */
export type RangeMeasures = {
  priceChange: number;
  /** `null` when the first price is 0. */
  percentChange: number | null;
  /** Whole ticks; `null` without a tick size. */
  ticks: number | null;
  bars: number;
  /** Milliseconds. */
  duration: number;
  volume: number | null;
};

export function rangeMeasures(input: RangeMeasureInput): RangeMeasures {
  const priceChange = input.to.value - input.from.value;
  const tick = input.tickSize;
  return {
    priceChange,
    percentChange:
      input.from.value === 0
        ? null
        : (priceChange / Math.abs(input.from.value)) * 100,
    ticks: tick === null || tick <= 0 ? null : Math.round(priceChange / tick),
    bars: Math.round(input.bars),
    duration: input.to.timestamp - input.from.timestamp,
    volume: input.volume,
  };
}

/** A bar's time and volume (a klinecharts `KLineData` fits it). */
export type VolumeBar = { timestamp: number; volume?: number };

/**
 * The volume of the bars opening from the earlier to the later of the two times (both
 * included; unverified); `null` when no bar opens between them. `bars` are oldest first.
 */
export function rangeVolume(
  bars: readonly VolumeBar[],
  from: number,
  to: number
): number | null {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  let count = 0;
  let volume = 0;
  for (
    let index = firstBarAtOrAfter(bars, low);
    index < bars.length;
    index += 1
  ) {
    const bar = bars[index];
    if (bar === undefined || bar.timestamp > high) {
      break;
    }
    count += 1;
    volume += bar.volume ?? 0;
  }
  return count === 0 ? null : volume;
}

/** Index of the first bar opening at or after `time` (bars oldest first). */
export function firstBarAtOrAfter(
  bars: readonly { timestamp: number }[],
  time: number
): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bar = bars[middle];
    if (bar !== undefined && bar.timestamp < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * The rows of a range's label (formats unverified): the price row ("12.50 (2.04%) 1250":
 * price range, percent change, ticks), the time row ("24 bars, 1d 2h") and the volume row
 * ("Vol 1.25 K"). Only the stats that are on (a tick count with a tick size, a volume with
 * bars) show; empty rows are left out.
 */
export function rangeLabelRows(
  stats: RangeStats,
  measures: RangeMeasures,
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
  const volume =
    stats.volume && measures.volume !== null
      ? `Vol ${formatProfileVolume(measures.volume)}`
      : "";
  return [price.join(" "), time.join(", "), volume].filter((row) => row !== "");
}

// ---------------------------------------------------------------------------------------------
// Price range, date range, date and price range, measure
// ---------------------------------------------------------------------------------------------

/** The colours a range is drawn in: its own (saved tools) or the measure's direction. */
export type RangeColors = {
  fill: DrawingFill;
  stroke: DrawingStroke;
  labelBackground: DrawingFill;
  labelText: ChartColor;
};

/** The colours of a saved range: its fill, arrow line and label background. */
export function rangeColors(properties: RangeProperties): RangeColors {
  return {
    fill: properties.fill,
    stroke: properties.stroke,
    labelBackground: properties.label.background,
    labelText: themeColor("foreground"),
  };
}

export type RangeGeometryInput = {
  tool: RangeTool;
  properties: RangeProperties;
  colors: RangeColors;
  a: Coordinate;
  b: Coordinate;
  box: PaneBox;
  /** The label rows (`rangeLabelRows`). */
  rows: readonly string[];
  measure: TextMeasure;
};

/** A fill that is on, else none. */
function shownFill(fill: DrawingFill): DrawingFill | null {
  return fill.visible ? fill : null;
}

/**
 * A range tool (TradingView docs): the shaded area between its two points (a price range
 * between the prices, full width with Extend; a date range between the times, full height with
 * Extend; a date and price range the rectangle), the arrow from the first point to the second
 * (vertical, horizontal or both), the label on the side the second point is on, and the
 * custom text when it is on.
 */
export function rangePrimitives(input: RangeGeometryInput): DrawingPrimitive[] {
  const { tool, properties, colors, a, b, box } = input;
  const horizontalFull = tool === "priceRange" && properties.extend;
  const verticalFull = tool === "dateRange" && properties.extend;
  const left = horizontalFull ? 0 : Math.min(a.x, b.x);
  const right = horizontalFull ? box.width : Math.max(a.x, b.x);
  const top = verticalFull ? 0 : Math.min(a.y, b.y);
  const bottom = verticalFull ? box.height : Math.max(a.y, b.y);
  const middleX = (a.x + b.x) / 2;
  const middleY = (a.y + b.y) / 2;
  const border: DrawingStroke | null = properties.border.visible
    ? { ...colors.stroke, width: properties.border.width, style: "solid" }
    : null;
  const area: DrawingPrimitive = {
    kind: "polygon",
    key: "area",
    points: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
    fill: shownFill(colors.fill),
    border,
    events: true,
  };
  const arrows: DrawingPrimitive[] = [];
  const arrow = (key: string, from: Coordinate, to: Coordinate) => {
    arrows.push({
      kind: "segment",
      key,
      from,
      to,
      stroke: colors.stroke,
      events: true,
    });
    const head = arrowHead(`${key}:head`, to, from, colors.stroke);
    if (head !== null) {
      arrows.push(head);
    }
  };
  if (tool !== "dateRange") {
    arrow("arrow:price", { x: middleX, y: a.y }, { x: middleX, y: b.y });
  }
  if (tool !== "priceRange") {
    arrow("arrow:time", { x: a.x, y: middleY }, { x: b.x, y: middleY });
  }
  // The label follows the second point: above the area when it is higher (a date range
  // has no price direction and puts it below).
  const above = tool !== "dateRange" && b.y < a.y;
  const label = textBoxPrimitives({
    key: "label",
    rows: input.rows,
    at: { x: middleX, y: above ? top : bottom },
    placement: above ? "above" : "below",
    style: {
      color: colors.labelText,
      size: properties.label.fontSize,
      bold: false,
      italic: false,
    },
    background: shownFill(colors.labelBackground),
    border: null,
    box,
    measure: input.measure,
  });
  return [
    area,
    ...arrows,
    ...label,
    ...customTextPrimitives(properties, { left, right, top, bottom }),
  ];
}

/** The custom text of a range at its alignment inside the area, when it is on. */
function customTextPrimitives(
  properties: RangeProperties,
  area: { left: number; right: number; top: number; bottom: number }
): DrawingPrimitive[] {
  const text = properties.customText;
  if (!text.visible || text.content === "") {
    return [];
  }
  const x =
    text.horzAlign === "left"
      ? area.left
      : text.horzAlign === "right"
        ? area.right
        : (area.left + area.right) / 2;
  const y =
    text.vertAlign === "top"
      ? area.top
      : text.vertAlign === "bottom"
        ? area.bottom
        : (area.top + area.bottom) / 2;
  return [
    {
      kind: "text",
      key: "custom_text",
      at: { x, y },
      text: text.content,
      style: text.style,
      align: text.horzAlign,
      // Inside the area: a top text hangs from the top edge, a bottom one stands on the bottom.
      baseline: text.vertAlign,
      background: null,
      border: null,
      padding: 2,
      events: false,
    },
  ];
}

/** Opacity of the measure's area (unverified). */
const MEASURE_AREA_OPACITY = 0.2;
/** Opacity of the measure's label background (unverified). */
const MEASURE_LABEL_OPACITY = 0.9;

/**
 * The colours of the Measure tool: the long token while the second point is at or above the
 * first, else the short token.
 */
export function measureColors(rising: boolean): RangeColors {
  const token = rising ? "long" : "short";
  return {
    fill: { visible: true, color: themeColor(token, MEASURE_AREA_OPACITY) },
    stroke: { color: themeColor(token), width: 1, style: "solid" },
    labelBackground: {
      visible: true,
      color: themeColor(token, MEASURE_LABEL_OPACITY),
    },
    labelText: themeColor("foreground"),
  };
}

/** The stats the Measure tool's label shows: price change, %, ticks, bars, time, volume. */
export const MEASURE_STATS: RangeStats = {
  priceRange: true,
  percentChange: true,
  ticksChange: true,
  barsRange: true,
  dateTimeRange: true,
  volume: true,
};
