import { shortcutText, type ChartShortcutId } from "../constants/shortcuts";
import type { JsonValue } from "../types/client/json";
import type { DrawingMagnet, DrawingTool, DrawingToolGroup } from "./types";

/** Overlay group of the saved drawings. */
export const DRAWINGS_GROUP_ID = "ltx-drawings";

/** Overlay group of the measure tool (never saved). */
export const MEASURE_GROUP_ID = "ltx-measure";

/** Every drawing sits on the candle pane, where the magnet works. */
export const DRAWINGS_PANE_ID = "candle_pane";

/** Klinecharts overlay of the measure tool. */
export const MEASURE_OVERLAY_NAME = "measure";

/** Pointer distance (px) of the weak magnet. */
export const DRAWING_MAGNET_SENSITIVITY = 8;

/** Longest text of a text note in the text note dialog. */
export const MAX_TEXT_NOTE_LENGTH = 200;

/** Klinecharts overlay templates of the custom tools (registered in `overlays/`). */
export const RECTANGLE_OVERLAY_NAME = "ltxRectangle";
export const FIB_RETRACEMENT_OVERLAY_NAME = "ltxFibRetracement";
export const TEXT_NOTE_OVERLAY_NAME = "ltxTextNote";

/** A fly-out section of the left toolbar, under its CAPS heading. */
export type DrawingToolSection =
  | "lines"
  | "channels"
  | "pitchforks"
  | "fibonacci"
  | "gann"
  | "chart_patterns"
  | "elliott_waves"
  | "cycles"
  | "forecasting"
  | "volume_based"
  | "measurers"
  | "brushes"
  | "arrows"
  | "shapes"
  | "text_notes"
  | "content";

/** Section headings as TradingView shows them. */
export const DRAWING_TOOL_SECTION_HEADINGS: Readonly<
  Record<DrawingToolSection, string>
> = {
  lines: "LINES",
  channels: "CHANNELS",
  pitchforks: "PITCHFORKS",
  fibonacci: "FIBONACCI",
  gann: "GANN",
  chart_patterns: "CHART PATTERNS",
  elliott_waves: "ELLIOTT WAVES",
  cycles: "CYCLES",
  forecasting: "FORECASTING",
  volume_based: "VOLUME-BASED",
  measurers: "MEASURERS",
  brushes: "BRUSHES",
  arrows: "ARROWS",
  shapes: "SHAPES",
  text_notes: "TEXT & NOTES",
  content: "CONTENT",
};

/**
 * How an open tool's points are put in:
 * - `clicks`: a point per click, a double-click ends it (path, ghost feed);
 * - `closing_clicks`: as `clicks`, and a click on the first vertex also ends it, closing the
 *   shape there (polyline);
 * - `freehand`: the engine's continuous mode, a point per pointer move while pressed (brush,
 *   highlighter).
 */
export type DrawingOpenInput = "clicks" | "closing_clicks" | "freehand";

/**
 * How many points a saved drawing of the tool has: exactly `count`, or (path, polyline,
 * brush, highlighter, ghost feed) `min` or more, put in as `input` says.
 */
export type DrawingPointsRule =
  | { kind: "fixed"; count: 1 | 2 | 3 | 4 | 5 | 6 | 7 }
  | { kind: "open"; min: 2; input: DrawingOpenInput };

export type DrawingToolDefinition<Tool extends DrawingTool = DrawingTool> = {
  tool: Tool;
  /** Klinecharts overlay template that draws the tool. */
  overlay: string;
  /** TradingView's name of the tool. */
  label: string;
  group: DrawingToolGroup;
  /** Fly-out section; `null` in the Icons panel. */
  section: DrawingToolSection | null;
  /** The tool's keyboard shortcut (`constants/shortcuts.ts`), when it has one. */
  shortcut: ChartShortcutId | null;
  points: DrawingPointsRule;
};

const ONE: DrawingPointsRule = { kind: "fixed", count: 1 };
const TWO: DrawingPointsRule = { kind: "fixed", count: 2 };
const THREE: DrawingPointsRule = { kind: "fixed", count: 3 };
const FOUR: DrawingPointsRule = { kind: "fixed", count: 4 };
const FIVE: DrawingPointsRule = { kind: "fixed", count: 5 };
const SIX: DrawingPointsRule = { kind: "fixed", count: 6 };
const SEVEN: DrawingPointsRule = { kind: "fixed", count: 7 };
const CLICKED: DrawingPointsRule = { kind: "open", min: 2, input: "clicks" };
const CLOSING: DrawingPointsRule = {
  kind: "open",
  min: 2,
  input: "closing_clicks",
};
const FREEHAND: DrawingPointsRule = { kind: "open", min: 2, input: "freehand" };

/**
 * Every saved tool of the left toolbar, in TradingView's fly-out order (the key order of this
 * table). Every tool is drawn by an `ltx` template registered by its family's overlay file; the
 * LINES tools by the ones of `overlays/lines.ts` (its `LINE_OVERLAY_NAMES`), which replace the
 * library's `segment`, `rayLine`, `horizontalStraightLine`, `horizontalRayLine` and
 * `verticalStraightLine` for Trendline, Ray, Horizontal line, Horizontal ray and Vertical line.
 * Storage keeps tool ids, never template names, so drawings saved before draw with the new
 * templates; the library's templates stay registered for their other users.
 */
export const DRAWING_TOOL_DEFINITIONS: {
  readonly [Tool in DrawingTool]: DrawingToolDefinition<Tool>;
} = {
  // Trend tools
  trendLine: {
    tool: "trendLine",
    overlay: "ltxTrendLine",
    label: "Trendline",
    group: "trend",
    section: "lines",
    shortcut: "trend_line",
    points: TWO,
  },
  ray: {
    tool: "ray",
    overlay: "ltxRay",
    label: "Ray",
    group: "trend",
    section: "lines",
    shortcut: null,
    points: TWO,
  },
  infoLine: {
    tool: "infoLine",
    overlay: "ltxInfoLine",
    label: "Info line",
    group: "trend",
    section: "lines",
    shortcut: null,
    points: TWO,
  },
  extendedLine: {
    tool: "extendedLine",
    overlay: "ltxExtendedLine",
    label: "Extended line",
    group: "trend",
    section: "lines",
    shortcut: null,
    points: TWO,
  },
  trendAngle: {
    tool: "trendAngle",
    overlay: "ltxTrendAngle",
    label: "Trend angle",
    group: "trend",
    section: "lines",
    shortcut: null,
    points: TWO,
  },
  horizontalLine: {
    tool: "horizontalLine",
    overlay: "ltxHorizontalLine",
    label: "Horizontal line",
    group: "trend",
    section: "lines",
    shortcut: "horizontal_line",
    points: ONE,
  },
  horizontalRay: {
    tool: "horizontalRay",
    overlay: "ltxHorizontalRay",
    label: "Horizontal ray",
    group: "trend",
    section: "lines",
    shortcut: "horizontal_ray",
    points: ONE,
  },
  verticalLine: {
    tool: "verticalLine",
    overlay: "ltxVerticalLine",
    label: "Vertical line",
    group: "trend",
    section: "lines",
    shortcut: "vertical_line",
    points: ONE,
  },
  crossLine: {
    tool: "crossLine",
    overlay: "ltxCrossLine",
    label: "Crossline",
    group: "trend",
    section: "lines",
    shortcut: "cross_line",
    points: ONE,
  },
  parallelChannel: {
    tool: "parallelChannel",
    overlay: "ltxParallelChannel",
    label: "Parallel channel",
    group: "trend",
    section: "channels",
    shortcut: null,
    points: THREE,
  },
  regressionTrend: {
    tool: "regressionTrend",
    overlay: "ltxRegressionTrend",
    label: "Regression trend",
    group: "trend",
    section: "channels",
    shortcut: null,
    points: TWO,
  },
  flatTopBottom: {
    tool: "flatTopBottom",
    overlay: "ltxFlatTopBottom",
    label: "Flat top/bottom",
    group: "trend",
    section: "channels",
    shortcut: null,
    points: THREE,
  },
  disjointChannel: {
    tool: "disjointChannel",
    overlay: "ltxDisjointChannel",
    label: "Disjoint channel",
    group: "trend",
    section: "channels",
    shortcut: null,
    points: THREE,
  },
  pitchfork: {
    tool: "pitchfork",
    overlay: "ltxPitchfork",
    label: "Pitchfork",
    group: "trend",
    section: "pitchforks",
    shortcut: null,
    points: THREE,
  },
  schiffPitchfork: {
    tool: "schiffPitchfork",
    overlay: "ltxSchiffPitchfork",
    label: "Schiff pitchfork",
    group: "trend",
    section: "pitchforks",
    shortcut: null,
    points: THREE,
  },
  modifiedSchiffPitchfork: {
    tool: "modifiedSchiffPitchfork",
    overlay: "ltxModifiedSchiffPitchfork",
    label: "Modified Schiff pitchfork",
    group: "trend",
    section: "pitchforks",
    shortcut: null,
    points: THREE,
  },
  insidePitchfork: {
    tool: "insidePitchfork",
    overlay: "ltxInsidePitchfork",
    label: "Inside pitchfork",
    group: "trend",
    section: "pitchforks",
    shortcut: null,
    points: THREE,
  },
  // Gann and Fibonacci tools
  fibRetracement: {
    tool: "fibRetracement",
    overlay: FIB_RETRACEMENT_OVERLAY_NAME,
    label: "Fib retracement",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: "fib_retracement",
    points: TWO,
  },
  trendBasedFibExtension: {
    tool: "trendBasedFibExtension",
    overlay: "ltxTrendBasedFibExtension",
    label: "Trend-based fib extension",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: THREE,
  },
  fibChannel: {
    tool: "fibChannel",
    overlay: "ltxFibChannel",
    label: "Fib channel",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: THREE,
  },
  fibTimeZone: {
    tool: "fibTimeZone",
    overlay: "ltxFibTimeZone",
    label: "Fib time zone",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: TWO,
  },
  fibSpeedResistanceFan: {
    tool: "fibSpeedResistanceFan",
    overlay: "ltxFibSpeedResistanceFan",
    label: "Fib speed resistance fan",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: TWO,
  },
  trendBasedFibTime: {
    tool: "trendBasedFibTime",
    overlay: "ltxTrendBasedFibTime",
    label: "Trend-based fib time",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: THREE,
  },
  fibCircles: {
    tool: "fibCircles",
    overlay: "ltxFibCircles",
    label: "Fib circles",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: TWO,
  },
  fibSpiral: {
    tool: "fibSpiral",
    overlay: "ltxFibSpiral",
    label: "Fib spiral",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: TWO,
  },
  fibSpeedResistanceArcs: {
    tool: "fibSpeedResistanceArcs",
    overlay: "ltxFibSpeedResistanceArcs",
    label: "Fib speed resistance arcs",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: TWO,
  },
  fibWedge: {
    tool: "fibWedge",
    overlay: "ltxFibWedge",
    label: "Fib wedge",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: THREE,
  },
  pitchfan: {
    tool: "pitchfan",
    overlay: "ltxPitchfan",
    label: "Pitchfan",
    group: "gann_fibonacci",
    section: "fibonacci",
    shortcut: null,
    points: THREE,
  },
  gannBox: {
    tool: "gannBox",
    overlay: "ltxGannBox",
    label: "Gann box",
    group: "gann_fibonacci",
    section: "gann",
    shortcut: null,
    points: TWO,
  },
  gannSquareFixed: {
    tool: "gannSquareFixed",
    overlay: "ltxGannSquareFixed",
    label: "Gann square fixed",
    group: "gann_fibonacci",
    section: "gann",
    shortcut: null,
    points: TWO,
  },
  gannSquare: {
    tool: "gannSquare",
    overlay: "ltxGannSquare",
    label: "Gann square",
    group: "gann_fibonacci",
    section: "gann",
    shortcut: null,
    points: TWO,
  },
  gannFan: {
    tool: "gannFan",
    overlay: "ltxGannFan",
    label: "Gann fan",
    group: "gann_fibonacci",
    section: "gann",
    shortcut: null,
    points: TWO,
  },
  // Patterns
  xabcdPattern: {
    tool: "xabcdPattern",
    overlay: "ltxXabcdPattern",
    label: "XABCD pattern",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: FIVE,
  },
  cypherPattern: {
    tool: "cypherPattern",
    overlay: "ltxCypherPattern",
    label: "Cypher pattern",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: FIVE,
  },
  headAndShoulders: {
    tool: "headAndShoulders",
    overlay: "ltxHeadAndShoulders",
    label: "Head and shoulders",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: SEVEN,
  },
  abcdPattern: {
    tool: "abcdPattern",
    overlay: "ltxAbcdPattern",
    label: "ABCD pattern",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: FOUR,
  },
  trianglePattern: {
    tool: "trianglePattern",
    overlay: "ltxTrianglePattern",
    label: "Triangle pattern",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: FOUR,
  },
  threeDrives: {
    tool: "threeDrives",
    overlay: "ltxThreeDrives",
    label: "Three drives pattern",
    group: "patterns",
    section: "chart_patterns",
    shortcut: null,
    points: SEVEN,
  },
  elliottImpulse: {
    tool: "elliottImpulse",
    overlay: "ltxElliottImpulse",
    label: "Elliott impulse wave (1·2·3·4·5)",
    group: "patterns",
    section: "elliott_waves",
    shortcut: null,
    points: SIX,
  },
  elliottCorrection: {
    tool: "elliottCorrection",
    overlay: "ltxElliottCorrection",
    label: "Elliott correction wave (A·B·C)",
    group: "patterns",
    section: "elliott_waves",
    shortcut: null,
    points: FOUR,
  },
  elliottTriangle: {
    tool: "elliottTriangle",
    overlay: "ltxElliottTriangle",
    label: "Elliott triangle wave (A·B·C·D·E)",
    group: "patterns",
    section: "elliott_waves",
    shortcut: null,
    points: SIX,
  },
  elliottDoubleCombo: {
    tool: "elliottDoubleCombo",
    overlay: "ltxElliottDoubleCombo",
    label: "Elliott double combo wave (W·X·Y)",
    group: "patterns",
    section: "elliott_waves",
    shortcut: null,
    points: FOUR,
  },
  elliottTripleCombo: {
    tool: "elliottTripleCombo",
    overlay: "ltxElliottTripleCombo",
    label: "Elliott triple combo wave (W·X·Y·X·Z)",
    group: "patterns",
    section: "elliott_waves",
    shortcut: null,
    points: SIX,
  },
  cyclicLines: {
    tool: "cyclicLines",
    overlay: "ltxCyclicLines",
    label: "Cyclic lines",
    group: "patterns",
    section: "cycles",
    shortcut: null,
    points: TWO,
  },
  timeCycles: {
    tool: "timeCycles",
    overlay: "ltxTimeCycles",
    label: "Time cycles",
    group: "patterns",
    section: "cycles",
    shortcut: null,
    points: TWO,
  },
  sineLine: {
    tool: "sineLine",
    overlay: "ltxSineLine",
    label: "Sine line",
    group: "patterns",
    section: "cycles",
    shortcut: null,
    points: TWO,
  },
  // Forecasting and measurement tools (the Simulation forecast is not saved)
  longPosition: {
    tool: "longPosition",
    overlay: "ltxLongPosition",
    label: "Long position",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: THREE,
  },
  shortPosition: {
    tool: "shortPosition",
    overlay: "ltxShortPosition",
    label: "Short position",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: THREE,
  },
  positionForecast: {
    tool: "positionForecast",
    overlay: "ltxPositionForecast",
    label: "Position forecast",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: TWO,
  },
  barsPattern: {
    tool: "barsPattern",
    overlay: "ltxBarsPattern",
    label: "Bars pattern",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: TWO,
  },
  ghostFeed: {
    tool: "ghostFeed",
    overlay: "ltxGhostFeed",
    label: "Ghost feed",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: CLICKED,
  },
  sector: {
    tool: "sector",
    overlay: "ltxSector",
    label: "Sector",
    group: "forecasting",
    section: "forecasting",
    shortcut: null,
    points: THREE,
  },
  anchoredVwap: {
    tool: "anchoredVwap",
    overlay: "ltxAnchoredVwap",
    label: "Anchored VWAP",
    group: "forecasting",
    section: "volume_based",
    shortcut: null,
    points: ONE,
  },
  fixedRangeVolumeProfile: {
    tool: "fixedRangeVolumeProfile",
    overlay: "ltxFixedRangeVolumeProfile",
    label: "Fixed range volume profile",
    group: "forecasting",
    section: "volume_based",
    shortcut: null,
    points: TWO,
  },
  anchoredVolumeProfile: {
    tool: "anchoredVolumeProfile",
    overlay: "ltxAnchoredVolumeProfile",
    label: "Anchored volume profile",
    group: "forecasting",
    section: "volume_based",
    shortcut: null,
    points: ONE,
  },
  priceRange: {
    tool: "priceRange",
    overlay: "ltxPriceRange",
    label: "Price range",
    group: "forecasting",
    section: "measurers",
    shortcut: null,
    points: TWO,
  },
  dateRange: {
    tool: "dateRange",
    overlay: "ltxDateRange",
    label: "Date range",
    group: "forecasting",
    section: "measurers",
    shortcut: null,
    points: TWO,
  },
  dateAndPriceRange: {
    tool: "dateAndPriceRange",
    overlay: "ltxDateAndPriceRange",
    label: "Date and price range",
    group: "forecasting",
    section: "measurers",
    shortcut: null,
    points: TWO,
  },
  // Geometric shapes
  brush: {
    tool: "brush",
    overlay: "ltxBrush",
    label: "Brush",
    group: "shapes",
    section: "brushes",
    shortcut: null,
    points: FREEHAND,
  },
  highlighter: {
    tool: "highlighter",
    overlay: "ltxHighlighter",
    label: "Highlighter",
    group: "shapes",
    section: "brushes",
    shortcut: null,
    points: FREEHAND,
  },
  arrowMarker: {
    tool: "arrowMarker",
    overlay: "ltxArrowMarker",
    label: "Arrow marker",
    group: "shapes",
    section: "arrows",
    shortcut: null,
    points: TWO,
  },
  arrow: {
    tool: "arrow",
    overlay: "ltxArrow",
    label: "Arrow",
    group: "shapes",
    section: "arrows",
    shortcut: null,
    points: TWO,
  },
  arrowMarkUp: {
    tool: "arrowMarkUp",
    overlay: "ltxArrowMarkUp",
    label: "Arrow mark up",
    group: "shapes",
    section: "arrows",
    shortcut: null,
    points: ONE,
  },
  arrowMarkDown: {
    tool: "arrowMarkDown",
    overlay: "ltxArrowMarkDown",
    label: "Arrow mark down",
    group: "shapes",
    section: "arrows",
    shortcut: null,
    points: ONE,
  },
  rectangle: {
    tool: "rectangle",
    overlay: RECTANGLE_OVERLAY_NAME,
    label: "Rectangle",
    group: "shapes",
    section: "shapes",
    shortcut: "rectangle",
    points: TWO,
  },
  rotatedRectangle: {
    tool: "rotatedRectangle",
    overlay: "ltxRotatedRectangle",
    label: "Rotated rectangle",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: THREE,
  },
  path: {
    tool: "path",
    overlay: "ltxPath",
    label: "Path",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: CLICKED,
  },
  circle: {
    tool: "circle",
    overlay: "ltxCircle",
    label: "Circle",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: TWO,
  },
  ellipse: {
    tool: "ellipse",
    overlay: "ltxEllipse",
    label: "Ellipse",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: THREE,
  },
  polyline: {
    tool: "polyline",
    overlay: "ltxPolyline",
    label: "Polyline",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: CLOSING,
  },
  triangle: {
    tool: "triangle",
    overlay: "ltxTriangle",
    label: "Triangle",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: THREE,
  },
  arc: {
    tool: "arc",
    overlay: "ltxArc",
    label: "Arc",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: THREE,
  },
  curve: {
    tool: "curve",
    overlay: "ltxCurve",
    label: "Curve",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: THREE,
  },
  doubleCurve: {
    tool: "doubleCurve",
    overlay: "ltxDoubleCurve",
    label: "Double curve",
    group: "shapes",
    section: "shapes",
    shortcut: null,
    points: FOUR,
  },
  // Annotation tools
  textNote: {
    tool: "textNote",
    overlay: TEXT_NOTE_OVERLAY_NAME,
    label: "Text",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  note: {
    tool: "note",
    overlay: "ltxNote",
    label: "Note",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  priceNote: {
    tool: "priceNote",
    overlay: "ltxPriceNote",
    label: "Price note",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: TWO,
  },
  pin: {
    tool: "pin",
    overlay: "ltxPin",
    label: "Pin",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  table: {
    tool: "table",
    overlay: "ltxTable",
    label: "Table",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  callout: {
    tool: "callout",
    overlay: "ltxCallout",
    label: "Callout",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: TWO,
  },
  comment: {
    tool: "comment",
    overlay: "ltxComment",
    label: "Comment",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  priceLabel: {
    tool: "priceLabel",
    overlay: "ltxPriceLabel",
    label: "Price label",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  signpost: {
    tool: "signpost",
    overlay: "ltxSignpost",
    label: "Signpost",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  flagMark: {
    tool: "flagMark",
    overlay: "ltxFlagMark",
    label: "Flag mark",
    group: "annotations",
    section: "text_notes",
    shortcut: null,
    points: ONE,
  },
  image: {
    tool: "image",
    overlay: "ltxImage",
    label: "Image",
    group: "annotations",
    section: "content",
    shortcut: null,
    points: TWO,
  },
  // Icons panel
  emoji: {
    tool: "emoji",
    overlay: "ltxEmoji",
    label: "Emoji",
    group: "icons",
    section: null,
    shortcut: null,
    points: ONE,
  },
  icon: {
    tool: "icon",
    overlay: "ltxIcon",
    label: "Icon",
    group: "icons",
    section: null,
    shortcut: null,
    points: ONE,
  },
};

/** Every saved tool's definition, in fly-out order. */
export const DRAWING_TOOL_LIST: readonly DrawingToolDefinition[] =
  Object.values(DRAWING_TOOL_DEFINITIONS);

/** The saved tool named `name`, or `undefined` when no tool has that id. */
export function drawingToolNamed(
  name: JsonValue | undefined
): DrawingTool | undefined {
  return DRAWING_TOOL_LIST.find(({ tool }) => tool === name)?.tool;
}

/** The definitions of `group`'s tools, in fly-out order. */
export function drawingToolsOfGroup(
  group: DrawingToolGroup
): DrawingToolDefinition[] {
  return DRAWING_TOOL_LIST.filter((definition) => definition.group === group);
}

/** Whether `count` points fit `tool`. */
export function drawingPointsFit(tool: DrawingTool, count: number): boolean {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? count === rule.count : count >= rule.min;
}

/**
 * The text tools (TEXT & NOTES of the Annotation tools): placing one opens its Settings dialog
 * on its Text tab, and so does a double-click on one.
 */
export function isTextTool(tool: DrawingTool): boolean {
  switch (DRAWING_TOOL_DEFINITIONS[tool].section) {
    case "text_notes":
      return true;
    default:
      return false;
  }
}

/** Button title of a tool: its label and shortcut, as "Trendline (Alt+T)". */
export function drawingToolTitle(tool: DrawingTool, apple = false): string {
  const { label, shortcut } = DRAWING_TOOL_DEFINITIONS[tool];
  const keys = shortcut === null ? undefined : shortcutText(shortcut, apple);
  return keys === undefined ? label : `${label} (${keys})`;
}

export const DRAWING_MAGNETS: readonly DrawingMagnet[] = [
  "normal",
  "weak_magnet",
  "strong_magnet",
];

export const DRAWING_MAGNET_LABELS: Readonly<Record<DrawingMagnet, string>> = {
  normal: "Magnet off",
  weak_magnet: "Weak magnet",
  strong_magnet: "Strong magnet",
};
