import {
  registerFigure,
  registerOverlay,
  utils,
  type Chart,
  type Coordinate,
  type Overlay,
  type OverlayCreateFiguresCallbackParams,
  type OverlayFigure,
  type OverlayTemplate,
  type PeriodType,
  type Point,
  type RectAttrs,
  type TextAttrs,
  type TextStyle,
  type XAxis,
  type YAxis,
} from "klinecharts";

import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import {
  formatAxisPrice,
  overlayAxisFixedLabels,
  paneAxisLabels,
  paneAxisLabelY,
  registerPaneAxisLabel,
  type FixedLabel,
  type PaneAxisLabels,
} from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { drawingTextStyle } from "../drawings/drawingStyles";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  drawingFigure,
  selectionPointFigures,
  type SavedDrawingOverlayData,
} from "../drawings/figures";
import {
  hasHorizontalLine,
  hasVerticalLine,
  levelLinePrimitives,
  priceAxisLabel,
  segmentMeasures,
  segmentPrimitives,
  segmentStatsRows,
  segmentStatsShown,
  timeAxisLabel,
  timeAxisLabelPlace,
  type LineTool,
  type PaneBox,
  type RotatedTextPrimitive,
  type TextMeasure,
  type TrendPrimitive,
} from "../drawings/geometry/lines";
import { isOverlayInProgress } from "../drawings/inProgressOverlay";
import { decodeDrawingShape } from "../drawings/serialize";
import type {
  ChartDrawingPoint,
  DrawingProperties,
  DrawingShape,
  DrawingTool,
  LevelLineProperties,
  LevelLineTool,
  SegmentProperties,
  SegmentTool,
} from "../drawings/types";

// ---------------------------------------------------------------------------------------------
// What the trend templates share (channels and pitchforks too)
// ---------------------------------------------------------------------------------------------

/**
 * `extendData` of a trend tool's overlay: a saved drawing's text, properties and selection;
 * none while a new drawing is drawn (the template then draws the tool's defaults).
 */
export type DrawingOverlayExtend = SavedDrawingOverlayData | undefined;

/** What the trend templates read from the chart; a klinecharts `Chart` fits it. */
export type DrawingFigureChart = Pick<
  Chart,
  | "getDom"
  | "getSymbol"
  | "getThousandsSeparator"
  | "getDecimalFold"
  | "getFormatter"
  | "getTimezone"
  | "getPeriod"
  | "getDataList"
>;

/** What the trend templates read from the overlay. */
export type DrawingFigureOverlay = {
  points: ReadonlyArray<Partial<Point>>;
  currentStep: number;
  extendData: DrawingOverlayExtend;
};

/** The figure callbacks' input: the klinecharts parameters with the theme and a text measure. */
export type DrawingFigureParams = {
  chart: DrawingFigureChart;
  overlay: DrawingFigureOverlay;
  coordinates: readonly Coordinate[];
  bounding: PaneBox;
  xAxis: Pick<XAxis, "convertFromPixel" | "convertTimestampToPixel"> | null;
  yAxis: Pick<YAxis, "isFromZero" | "convertToPixel"> | null;
  theme: ChartTheme;
  measure: TextMeasure;
};

/** The widths of texts in the chart's font, measured on a canvas. */
export function canvasTextMeasure(theme: ChartTheme): TextMeasure {
  return (text, style) =>
    utils.calcTextWidth(
      text,
      style.size,
      drawingTextStyle(style, theme).weight,
      theme.fontFamily
    );
}

/** The figure callbacks' input from the klinecharts parameters, in the chart's theme. */
export function drawingFigureParams(
  params: OverlayCreateFiguresCallbackParams<DrawingOverlayExtend>
): DrawingFigureParams {
  const theme = readChartTheme(params.chart.getDom());
  return { ...params, theme, measure: canvasTextMeasure(theme) };
}

type DecodedShape = { tool: DrawingTool; shape: DrawingShape | null };

/** Decoded properties, per properties object (a drawing keeps its object until it changes). */
const DECODED = new WeakMap<DrawingProperties, DecodedShape>();

function placeholderPoints(tool: DrawingTool): ChartDrawingPoint[] {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  return Array.from({ length: count }, (_, index) => ({
    timestamp: index,
    value: index,
  }));
}

/**
 * The shape of a `tool` drawing with the overlay's properties, `null` while the drawing is
 * drawn (no data) or when they do not decode. The template narrows it by `tool`.
 */
export function overlayDrawingShape(
  tool: DrawingTool,
  data: DrawingOverlayExtend
): DrawingShape | null {
  if (data === undefined) {
    return null;
  }
  const cached = DECODED.get(data.properties);
  if (cached !== undefined && cached.tool === tool) {
    return cached.shape;
  }
  const shape = decodeDrawingShape(
    tool,
    placeholderPoints(tool),
    data.properties
  );
  DECODED.set(data.properties, { tool, shape });
  return shape;
}

/** The point marks of a drawing in the selection (`selectionPointFigures`), else none. */
export function selectionFigures(params: DrawingFigureParams): OverlayFigure[] {
  return params.overlay.extendData?.selected === true
    ? selectionPointFigures(params.coordinates, params.theme)
    : [];
}

/** Figure type of text along a line (`RotatedTextPrimitive`). */
export const ROTATED_TEXT_FIGURE = "ltxRotatedText";

/** Attributes of an `ltxRotatedText` figure. */
export type RotatedTextAttrs = {
  x: number;
  y: number;
  /** Radians, clockwise. */
  angle: number;
  text: string;
  align: "left" | "center" | "right";
  baseline: "top" | "middle" | "bottom";
};

/** Styles of an `ltxRotatedText` figure. */
export type RotatedTextStyles = {
  color: string;
  size: number;
  family: string;
  weight: string | number;
};

/** Line height of a multiline text, in font sizes (unverified). */
const TEXT_LINE_HEIGHT = 1.2;

/** The figure of a text along a line; `null` for an empty text. */
export function rotatedTextFigure(
  primitive: RotatedTextPrimitive,
  theme: ChartTheme
): OverlayFigure | null {
  if (primitive.text === "") {
    return null;
  }
  const style = drawingTextStyle(primitive.style, theme);
  const attrs: RotatedTextAttrs = {
    x: primitive.at.x,
    y: primitive.at.y,
    angle: primitive.angle,
    text: primitive.text,
    align: primitive.align,
    baseline: primitive.baseline,
  };
  const styles: RotatedTextStyles = {
    color: style.color,
    size: style.size,
    family: style.family,
    weight: style.weight,
  };
  return {
    key: primitive.key,
    type: ROTATED_TEXT_FIGURE,
    attrs,
    styles,
    ignoreEvent: true,
  };
}

/** The figures of trend primitives, in drawing order; undrawable ones are left out. */
export function trendFigures(
  primitives: readonly TrendPrimitive[],
  theme: ChartTheme
): OverlayFigure[] {
  return primitives.flatMap((primitive) => {
    const figure =
      primitive.kind === "rotated_text"
        ? rotatedTextFigure(primitive, theme)
        : drawingFigure(primitive, theme);
    return figure === null ? [] : [figure];
  });
}

/**
 * Text turned around its anchor; the lines of a multiline text stack away from the anchor
 * as the baseline says. It takes no pointer events.
 */
registerFigure<RotatedTextAttrs, RotatedTextStyles>({
  name: ROTATED_TEXT_FIGURE,
  draw: (ctx, attrs, styles) => {
    const lines = attrs.text.split("\n");
    const height = styles.size * TEXT_LINE_HEIGHT;
    const span = (lines.length - 1) * height;
    const first =
      attrs.baseline === "bottom"
        ? -span
        : attrs.baseline === "middle"
          ? -span / 2
          : 0;
    ctx.save();
    ctx.translate(attrs.x, attrs.y);
    ctx.rotate(attrs.angle);
    ctx.font = `${styles.weight} ${styles.size}px ${styles.family}`;
    ctx.fillStyle = styles.color;
    ctx.textAlign = attrs.align;
    ctx.textBaseline = attrs.baseline;
    lines.forEach((line, index) => {
      ctx.fillText(line, 0, first + index * height);
    });
    ctx.restore();
  },
  checkEventOn: () => false,
});

// ---------------------------------------------------------------------------------------------
// Symbol tick and time labels
// ---------------------------------------------------------------------------------------------

const TICK_SIZES = new WeakMap<object, number>();

/**
 * Sets the symbol's price tick of `chart` (the symbol's `price_tick_size`), which the
 * "Change in ticks" stat counts with; `null` (or not positive) hides that stat.
 */
export function setDrawingTickSize(
  chart: object,
  tickSize: number | null
): void {
  if (tickSize === null || !(tickSize > 0)) {
    TICK_SIZES.delete(chart);
  } else {
    TICK_SIZES.set(chart, tickSize);
  }
}

/** The price tick `setDrawingTickSize` set for `chart`, or `null`. */
export function drawingTickSize(chart: object): number | null {
  return TICK_SIZES.get(chart) ?? null;
}

/** The library's crosshair date templates per period type. */
const CROSSHAIR_TEMPLATES: Readonly<Record<PeriodType, string>> = {
  second: "HH:mm:ss",
  minute: "YYYY-MM-DD HH:mm",
  hour: "YYYY-MM-DD HH:mm",
  day: "YYYY-MM-DD",
  week: "YYYY-MM-DD",
  month: "YYYY-MM",
  year: "YYYY",
};

const DATE_TIME_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The library's date parts format in `timezone` (`""`: the runtime zone). */
function dateTimeFormatOf(timezone: string): Intl.DateTimeFormat {
  const known = DATE_TIME_FORMATS.get(timezone);
  if (known !== undefined) {
    return known;
  }
  const format = new Intl.DateTimeFormat("en", {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    ...(timezone === "" ? {} : { timeZone: timezone }),
  });
  DATE_TIME_FORMATS.set(timezone, format);
  return format;
}

/** `timestamp` as the crosshair's time label writes it (the chart's formatter and zone). */
export function axisTimeText(
  chart: Pick<Chart, "getFormatter" | "getTimezone" | "getPeriod">,
  timestamp: number
): string {
  return chart.getFormatter().formatDate({
    dateTimeFormat: dateTimeFormatOf(chart.getTimezone()),
    timestamp,
    template: CROSSHAIR_TEMPLATES[chart.getPeriod()?.type ?? "minute"],
    type: "crosshair",
  });
}

/** The library's date template of a drawing point's time label, on every period. */
const POINT_TIME_TEMPLATE = "YYYY-MM-DD HH:mm";

/**
 * `timestamp` as the library writes a drawing point's time label on the time axis (the
 * chart's formatter and zone; klinecharts `OverlayXAxisView.getDefaultFigures`).
 */
export function pointTimeText(
  chart: Pick<Chart, "getFormatter" | "getTimezone">,
  timestamp: number
): string {
  return chart.getFormatter().formatDate({
    dateTimeFormat: dateTimeFormatOf(chart.getTimezone()),
    timestamp,
    template: POINT_TIME_TEMPLATE,
    type: "crosshair",
  });
}

/** Klinecharts `currentStep` of an overlay being drawn before its first click. */
const FIRST_DRAW_STEP = 1;

/** What a time label's width depends on of the library's overlay text style. */
export type PointTimeLabelFont = Pick<
  TextStyle,
  "size" | "weight" | "family" | "paddingLeft" | "paddingRight"
>;

/** What `pointTimeLabelFigures` reads; the klinecharts figure callback parameters fit it. */
export type PointTimeLabelParams = {
  chart: Pick<Chart, "getFormatter" | "getTimezone"> & {
    getStyles: () => { overlay: { text: PointTimeLabelFont } };
  };
  overlay: Pick<
    Overlay<Pick<SavedDrawingOverlayData, "timeLabels"> | undefined>,
    "points" | "currentStep" | "extendData" | "styles"
  >;
  coordinates: readonly Coordinate[];
  bounding: PaneBox;
};

/** The width of a time label's text in the label's font. */
export type PointTimeLabelMeasure = (
  text: string,
  font: Pick<TextStyle, "size" | "weight" | "family">
) => number;

/** Text widths measured on a canvas, as the library's text figure measures them. */
const canvasLabelMeasure: PointTimeLabelMeasure = (
  text,
  { size, weight, family }
) => utils.calcTextWidth(text, size, weight, family);

/**
 * The time band and the point time labels of a drawing on the time axis, as klinecharts draws
 * them on the overlay it holds as clicked (`OverlayXAxisView.getDefaultFigures`: the same
 * figures, overlay styles and text), with each label kept whole inside the axis
 * (`timeAxisLabelPlace`), as klinecharts keeps the crosshair's time label. klinecharts centres
 * every label on its point, so the axis cut the label of a point near either end; the drawing
 * templates draw these instead, with `needDefaultXAxisFigure` off. A point out of view gets no
 * label; the band still reaches to it, cut by the axis as before. Shown while the drawing is
 * drawn, from its first click on (klinecharts then holds it as clicked), and on a saved
 * drawing with `timeLabels` (the drawing controller's flag).
 */
export function pointTimeLabelFigures(
  { chart, overlay, coordinates, bounding }: PointTimeLabelParams,
  measure: PointTimeLabelMeasure = canvasLabelMeasure
): OverlayFigure[] {
  const shown = isOverlayInProgress(overlay)
    ? overlay.currentStep > FIRST_DRAW_STEP
    : overlay.extendData?.timeLabels === true;
  if (!shown) {
    return [];
  }
  const style = { ...chart.getStyles().overlay.text, ...overlay.styles?.text };
  const labels = coordinates.flatMap((at, index): OverlayFigure[] => {
    const timestamp = overlay.points[index]?.timestamp;
    if (timestamp === undefined || !Number.isFinite(timestamp)) {
      return [];
    }
    const text = pointTimeText(chart, timestamp);
    const width = style.paddingLeft + measure(text, style) + style.paddingRight;
    const place = timeAxisLabelPlace(at.x, width, bounding.width);
    if (place === null) {
      return [];
    }
    const attrs: TextAttrs = { x: place.x, y: 0, text, align: place.align };
    return [{ type: "text", attrs, ignoreEvent: true }];
  });
  if (coordinates.length < 2) {
    return labels;
  }
  const xs = coordinates.map(({ x }) => x);
  const left = Math.min(...xs);
  const band: RectAttrs = {
    x: left,
    y: 0,
    width: Math.max(...xs) - left,
    height: bounding.height,
  };
  return [{ type: "rect", attrs: band, ignoreEvent: true }, ...labels];
}

// ---------------------------------------------------------------------------------------------
// Segments: trendline, ray, info line, extended line, trend angle
// ---------------------------------------------------------------------------------------------

/** A segment drawing's properties from its overlay data; the tool's defaults while drawn. */
export function segmentPropertiesOf(
  tool: SegmentTool,
  data: DrawingOverlayExtend
): SegmentProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "trendLine":
      case "ray":
      case "infoLine":
      case "extendedLine":
      case "trendAngle":
      case "arrow":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.segment(tool);
}

function chartPoint(
  point: Partial<Point> | undefined
): ChartDrawingPoint | null {
  return point?.timestamp === undefined || point.value === undefined
    ? null
    : { timestamp: point.timestamp, value: point.value };
}

/** The stats rows of a segment at its points (empty until both points have a time and price). */
export function segmentStatsRowsOf(
  params: DrawingFigureParams,
  properties: SegmentProperties
): string[] {
  const { chart, overlay, coordinates, xAxis } = params;
  const from = chartPoint(overlay.points[0]);
  const to = chartPoint(overlay.points[1]);
  const [a, b] = coordinates;
  if (from === null || to === null || a === undefined || b === undefined) {
    return [];
  }
  const bars =
    xAxis === null
      ? 0
      : xAxis.convertFromPixel(b.x) - xAxis.convertFromPixel(a.x);
  const measures = segmentMeasures({
    from,
    to,
    fromPixel: a,
    toPixel: b,
    bars,
    tickSize: drawingTickSize(chart),
  });
  return segmentStatsRows(properties.stats, measures, (price) =>
    formatAxisPrice(chart, price)
  );
}

/**
 * The figures of a segment tool: its line and parts (`segmentPrimitives`), the stats while
 * they show, and the point marks in a multi-selection.
 */
export function segmentFigures(
  tool: SegmentTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const { overlay, coordinates } = params;
  const [a, b] = coordinates;
  if (a === undefined || b === undefined) {
    return [];
  }
  const properties = segmentPropertiesOf(tool, overlay.extendData);
  const shown = segmentStatsShown(properties, {
    selected: overlay.extendData?.selected === true,
    inProgress: isOverlayInProgress(overlay),
  });
  const primitives = segmentPrimitives({
    tool,
    properties,
    a,
    b,
    box: params.bounding,
    stats: shown ? segmentStatsRowsOf(params, properties) : [],
    measure: params.measure,
  });
  return [
    ...trendFigures(primitives, params.theme),
    ...selectionFigures(params),
  ];
}

/** The price labels of a segment's two points on the price axis ("Price labels"). */
export function segmentYAxisFigures(
  tool: SegmentTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = segmentPropertiesOf(tool, params.overlay.extendData);
  if (!properties.showPriceLabels) {
    return [];
  }
  const axis = {
    fromZero: params.yAxis?.isFromZero() ?? true,
    width: params.bounding.width,
  };
  const labels = params.coordinates.slice(0, 2).flatMap((at, index) => {
    const value = params.overlay.points[index]?.value;
    return value === undefined
      ? []
      : [
          priceAxisLabel(
            `price:${index}`,
            at.y,
            formatAxisPrice(params.chart, value),
            properties.stroke.color,
            axis
          ),
        ];
  });
  return trendFigures(labels, params.theme);
}

// ---------------------------------------------------------------------------------------------
// Lines through one point: horizontal line and ray, vertical line, crossline
// ---------------------------------------------------------------------------------------------

/** A line tool's properties from its overlay data; the tool's defaults while drawn. */
export function levelLinePropertiesOf(
  tool: LevelLineTool,
  data: DrawingOverlayExtend
): LevelLineProperties {
  const shape = overlayDrawingShape(tool, data);
  if (shape !== null) {
    switch (shape.tool) {
      case "horizontalLine":
      case "horizontalRay":
      case "verticalLine":
      case "crossLine":
        return shape.properties;
    }
  }
  return DRAWING_DEFAULTS.levelLine(tool);
}

/** The figures of a line through one point (`levelLinePrimitives`) and its selection mark. */
export function levelLineFigures(
  tool: LevelLineTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const [at] = params.coordinates;
  if (at === undefined) {
    return [];
  }
  const properties = levelLinePropertiesOf(tool, params.overlay.extendData);
  return [
    ...trendFigures(
      levelLinePrimitives(tool, properties, at, params.bounding),
      params.theme
    ),
    ...selectionFigures(params),
  ];
}

/**
 * Whether the `tool` overlay `overlay` draws its price label: the `showAxisLabel` of a saved
 * drawing's properties, as `levelLinePropertiesOf` decodes it (klinecharts gives the data of
 * other overlays untyped), and the tool's default while it is drawn (no data).
 */
function showsPriceLabel(
  tool: LevelLineTool,
  overlay: Pick<Overlay, "extendData">
): boolean {
  if (
    typeof overlay.extendData === "object" &&
    overlay.extendData !== null &&
    "properties" in overlay.extendData &&
    typeof overlay.extendData.properties === "object" &&
    overlay.extendData.properties !== null &&
    "showAxisLabel" in overlay.extendData.properties &&
    typeof overlay.extendData.properties.showAxisLabel === "boolean"
  ) {
    return overlay.extendData.properties.showAxisLabel;
  }
  return DRAWING_DEFAULTS.levelLine(tool).showAxisLabel;
}

/**
 * The price label of a horizontal line (and the crossline) on the price axis of its pane. No
 * overlapping labels places it with the price labels of the pane's overlays (`labels`,
 * `paneAxisLabels`: lines, alerts, open orders; this line's label alone without them), apart
 * from each other and off `fixed` (`overlayAxisFixedLabels`: klinecharts' last price label and
 * indicator value labels, which cannot move), with `paneAxisLabelY`. Nothing to keep apart from
 * keeps it at the line.
 */
export function levelLineYAxisFigures(
  tool: LevelLineTool,
  params: DrawingFigureParams,
  fixed: readonly FixedLabel[] = [],
  labels: PaneAxisLabels | null = null
): OverlayFigure[] {
  const properties = levelLinePropertiesOf(tool, params.overlay.extendData);
  const [at] = params.coordinates;
  const value = params.overlay.points[0]?.value;
  if (
    !hasHorizontalLine(tool) ||
    !properties.showAxisLabel ||
    at === undefined ||
    value === undefined
  ) {
    return [];
  }
  return trendFigures(
    [
      priceAxisLabel(
        "price",
        paneAxisLabelY(at.y, params.bounding.height, fixed, labels),
        formatAxisPrice(params.chart, value),
        properties.stroke.color,
        {
          fromZero: params.yAxis?.isFromZero() ?? true,
          width: params.bounding.width,
        }
      ),
    ],
    params.theme
  );
}

/**
 * The time label of a vertical line (and the crossline) on the time axis, kept whole inside
 * the axis at either end (`timeAxisLabel`); none while the line is out of view.
 */
export function levelLineXAxisFigures(
  tool: LevelLineTool,
  params: DrawingFigureParams
): OverlayFigure[] {
  const properties = levelLinePropertiesOf(tool, params.overlay.extendData);
  const [at] = params.coordinates;
  const timestamp = params.overlay.points[0]?.timestamp;
  if (
    !hasVerticalLine(tool) ||
    !properties.showAxisLabel ||
    at === undefined ||
    timestamp === undefined
  ) {
    return [];
  }
  const label = timeAxisLabel(
    "time",
    at.x,
    axisTimeText(params.chart, timestamp),
    properties.stroke.color,
    params.bounding.width,
    params.measure
  );
  return label === null ? [] : trendFigures([label], params.theme);
}

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

/**
 * The template of each LINES tool. `ltxTrendLine`, `ltxRay`, `ltxHorizontalLine`,
 * `ltxHorizontalRay` and `ltxVerticalLine` replace the library's `segment`, `rayLine`,
 * `horizontalStraightLine`, `horizontalRayLine` and `verticalStraightLine` (storage keeps
 * tool ids, so no migration); the built-ins stay registered for their other users.
 */
export const LINE_OVERLAY_NAMES: Readonly<Record<LineTool, string>> = {
  trendLine: "ltxTrendLine",
  ray: "ltxRay",
  infoLine: "ltxInfoLine",
  extendedLine: "ltxExtendedLine",
  trendAngle: "ltxTrendAngle",
  horizontalLine: "ltxHorizontalLine",
  horizontalRay: "ltxHorizontalRay",
  verticalLine: "ltxVerticalLine",
  crossLine: "ltxCrossLine",
};

const SEGMENT_TOOLS: readonly Exclude<SegmentTool, "arrow">[] = [
  "trendLine",
  "ray",
  "infoLine",
  "extendedLine",
  "trendAngle",
];

const LEVEL_LINE_TOOLS: readonly LevelLineTool[] = [
  "horizontalLine",
  "horizontalRay",
  "verticalLine",
  "crossLine",
];

/** A two-point segment tool: its line, parts, stats and the price labels of its points. */
export function segmentTemplate(
  tool: SegmentTool,
  name: string
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name,
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: (params) =>
      segmentFigures(tool, drawingFigureParams(params)),
    createXAxisFigures: pointTimeLabelFigures,
    createYAxisFigures: (params) =>
      segmentYAxisFigures(tool, drawingFigureParams(params)),
  };
}

function levelLineTemplate(
  tool: LevelLineTool
): OverlayTemplate<DrawingOverlayExtend> {
  return {
    name: LINE_OVERLAY_NAMES[tool],
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: (params) =>
      levelLineFigures(tool, drawingFigureParams(params)),
    createYAxisFigures: (params) =>
      levelLineYAxisFigures(
        tool,
        drawingFigureParams(params),
        overlayAxisFixedLabels(params),
        paneAxisLabels(params)
      ),
    createXAxisFigures: (params) =>
      levelLineXAxisFigures(tool, drawingFigureParams(params)),
  };
}

SEGMENT_TOOLS.forEach((tool) => {
  registerOverlay(segmentTemplate(tool, LINE_OVERLAY_NAMES[tool]));
});
LEVEL_LINE_TOOLS.forEach((tool) => {
  registerOverlay(levelLineTemplate(tool));
  // Its price label is placed with the price labels of the pane's other overlays.
  if (hasHorizontalLine(tool)) {
    registerPaneAxisLabel(LINE_OVERLAY_NAMES[tool], (line, y) =>
      showsPriceLabel(tool, line) ? y : null
    );
  }
});
