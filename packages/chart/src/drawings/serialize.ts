import type { DeepPartial, OverlayStyle } from "klinecharts";

import { storedChartColor, themeColor } from "../display/chartColor";
import { CHART_PRICE_SOURCES } from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { jsonObject, type JsonValue } from "../types/client/json";
import {
  jsonAmount,
  jsonChild,
  jsonChoice,
  jsonFlag,
  jsonNumber,
  type JsonFields,
  type JsonNumberRange,
} from "../utils/jsonFields";
import {
  DRAWING_DEFAULTS,
  legacyFibRetracementProperties,
  legacyLevelLineProperties,
  legacyRectangleProperties,
  legacySegmentProperties,
  legacyTextNoteProperties,
  type DrawingPropertySource,
} from "./drawingDefaults";
import { decodeIntervalVisibility } from "./drawingSettings";
import {
  DRAWING_MAGNET_SENSITIVITY,
  DRAWING_TOOL_DEFINITIONS,
  DRAWINGS_GROUP_ID,
  DRAWINGS_PANE_ID,
  MAX_TEXT_NOTE_LENGTH,
  drawingToolNamed,
} from "./drawingTools";
import {
  type AnchoredVwapBand,
  type AnchoredVwapProperties,
  type ArrowMarkProperties,
  type BarsPatternBar,
  type BarsPatternProperties,
  type BrushProperties,
  type ChannelProperties,
  type ChartDrawingPoint,
  type ChartDrawingTemplate,
  type CycleProperties,
  type Drawing,
  type DrawingBase,
  type DrawingFill,
  type DrawingGroup,
  type DrawingImageSource,
  type DrawingLabel,
  type DrawingLevel,
  type DrawingLevelFill,
  type DrawingLevelsStroke,
  type DrawingMagnet,
  type DrawingOpenPoints,
  type DrawingOverlayCallbacks,
  type DrawingOverlayCreate,
  type DrawingOverlayData,
  type DrawingPane,
  type DrawingPoints1,
  type DrawingPoints2,
  type DrawingPoints3,
  type DrawingPoints4,
  type DrawingPoints5,
  type DrawingPoints6,
  type DrawingPoints7,
  type DrawingProperties,
  type DrawingRatioLevel,
  type DrawingShape,
  type DrawingStroke,
  type DrawingSync,
  type DrawingText,
  type DrawingTextStyle,
  type DrawingToggledStroke,
  type DrawingTool,
  type ElliottProperties,
  type FibProperties,
  type GannProperties,
  type GhostFeedProperties,
  type GlyphProperties,
  type ImageProperties,
  type LevelLineProperties,
  type ParallelChannelProperties,
  type PathProperties,
  type PatternProperties,
  type PitchforkProperties,
  type PositionForecastProperties,
  type RangeProperties,
  type RegressionTrendProperties,
  type RiskRewardProperties,
  type SectorProperties,
  type SegmentProperties,
  type ShapeProperties,
  type TableProperties,
  type TextBlockProperties,
  type VolumeProfileProperties,
} from "./types";

/** Version of the stored drawings document (`{schemaVersion: 2, drawings}`). */
export const DRAWINGS_SCHEMA_VERSION = 2;

/** Version of the documents saved before every tool had properties. */
export const LEGACY_DRAWINGS_SCHEMA_VERSION = 1;

function assertNever(value: never): never {
  throw new Error(`Unexpected drawing tool: ${String(value)}`);
}

function finiteNumber(value: JsonValue | number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// ---------------------------------------------------------------------------------------------
// Points
// ---------------------------------------------------------------------------------------------

/**
 * Complete points (finite timestamp and value) without the data index; `null` when any
 * point is partial, which happens while a point is outside the chart's bars.
 */
export function completeDrawingPoints(
  points: ReadonlyArray<Partial<ChartDrawingPoint>>
): ChartDrawingPoint[] | null {
  const complete: ChartDrawingPoint[] = [];
  for (const { timestamp, value } of points) {
    const time = finiteNumber(timestamp);
    const price = finiteNumber(value);
    if (time === null || price === null) {
      return null;
    }
    complete.push({ timestamp: time, value: price });
  }
  return complete;
}

export function sameDrawingPoints(
  left: readonly ChartDrawingPoint[],
  right: ReadonlyArray<Partial<ChartDrawingPoint>>
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (point, index) =>
        point.timestamp === right[index]?.timestamp &&
        point.value === right[index]?.value
    )
  );
}

/** Time of the drawing's latest point. */
export function latestDrawingTime(drawing: {
  points: readonly ChartDrawingPoint[];
}): number {
  return Math.max(...drawing.points.map(({ timestamp }) => timestamp));
}

type P = ChartDrawingPoint;

function points1(points: readonly P[]): DrawingPoints1 | null {
  const [a] = points;
  return points.length === 1 && a !== undefined ? [a] : null;
}

function points2(points: readonly P[]): DrawingPoints2 | null {
  const [a, b] = points;
  return points.length === 2 && a !== undefined && b !== undefined
    ? [a, b]
    : null;
}

function points3(points: readonly P[]): DrawingPoints3 | null {
  const [a, b, c] = points;
  return points.length === 3 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined
    ? [a, b, c]
    : null;
}

function points4(points: readonly P[]): DrawingPoints4 | null {
  const [a, b, c, d] = points;
  return points.length === 4 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined &&
    d !== undefined
    ? [a, b, c, d]
    : null;
}

function points5(points: readonly P[]): DrawingPoints5 | null {
  const [a, b, c, d, e] = points;
  return points.length === 5 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined &&
    d !== undefined &&
    e !== undefined
    ? [a, b, c, d, e]
    : null;
}

function points6(points: readonly P[]): DrawingPoints6 | null {
  const [a, b, c, d, e, f] = points;
  return points.length === 6 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined &&
    d !== undefined &&
    e !== undefined &&
    f !== undefined
    ? [a, b, c, d, e, f]
    : null;
}

function points7(points: readonly P[]): DrawingPoints7 | null {
  const [a, b, c, d, e, f, g] = points;
  return points.length === 7 &&
    a !== undefined &&
    b !== undefined &&
    c !== undefined &&
    d !== undefined &&
    e !== undefined &&
    f !== undefined &&
    g !== undefined
    ? [a, b, c, d, e, f, g]
    : null;
}

function openPoints(points: readonly P[]): DrawingOpenPoints | null {
  const [a, b, ...rest] = points;
  return a !== undefined && b !== undefined ? [a, b, ...rest] : null;
}

// ---------------------------------------------------------------------------------------------
// Shapes: tool, points (checked against the tool's points rule) and properties
// ---------------------------------------------------------------------------------------------

/**
 * The shape of a `tool` drawing at `points` with the properties `source` gives, or `null`
 * when the point count does not fit the tool.
 */
export function drawingShape(
  tool: DrawingTool,
  points: readonly ChartDrawingPoint[],
  source: DrawingPropertySource
): DrawingShape | null {
  switch (tool) {
    case "trendLine":
    case "ray":
    case "infoLine":
    case "extendedLine":
    case "trendAngle":
    case "arrow": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.segment(tool) };
    }
    case "horizontalLine":
    case "horizontalRay":
    case "verticalLine":
    case "crossLine": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.levelLine(tool) };
    }
    case "parallelChannel": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.parallelChannel() };
    }
    case "regressionTrend": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.regressionTrend() };
    }
    case "flatTopBottom":
    case "disjointChannel": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.channel(tool) };
    }
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.pitchfork(tool) };
    }
    case "fibRetracement":
    case "fibTimeZone":
    case "fibSpeedResistanceFan":
    case "fibCircles":
    case "fibSpiral":
    case "fibSpeedResistanceArcs": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.fib(tool) };
    }
    case "trendBasedFibExtension":
    case "fibChannel":
    case "trendBasedFibTime":
    case "fibWedge":
    case "pitchfan": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.fib(tool) };
    }
    case "gannBox":
    case "gannSquareFixed":
    case "gannSquare":
    case "gannFan": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.gann(tool) };
    }
    case "abcdPattern":
    case "trianglePattern": {
      const p = points4(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.pattern(tool) };
    }
    case "xabcdPattern":
    case "cypherPattern": {
      const p = points5(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.pattern(tool) };
    }
    case "headAndShoulders":
    case "threeDrives": {
      const p = points7(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.pattern(tool) };
    }
    case "elliottCorrection":
    case "elliottDoubleCombo": {
      const p = points4(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.elliott(tool) };
    }
    case "elliottImpulse":
    case "elliottTriangle":
    case "elliottTripleCombo": {
      const p = points6(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.elliott(tool) };
    }
    case "cyclicLines":
    case "timeCycles":
    case "sineLine": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.cycle(tool) };
    }
    case "longPosition":
    case "shortPosition": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.riskReward(tool) };
    }
    case "positionForecast": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.positionForecast() };
    }
    case "barsPattern": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.barsPattern() };
    }
    case "ghostFeed": {
      const p = openPoints(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.ghostFeed() };
    }
    case "sector": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.sector() };
    }
    case "anchoredVwap": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.anchoredVwap() };
    }
    case "fixedRangeVolumeProfile": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.volumeProfile(tool) };
    }
    case "anchoredVolumeProfile": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.volumeProfile(tool) };
    }
    case "priceRange":
    case "dateRange":
    case "dateAndPriceRange": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.range(tool) };
    }
    case "brush":
    case "highlighter": {
      const p = openPoints(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.brush(tool) };
    }
    case "arrowMarker": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.arrowMark(tool) };
    }
    case "arrowMarkUp":
    case "arrowMarkDown": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.arrowMark(tool) };
    }
    case "rectangle":
    case "circle": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.shape(tool) };
    }
    case "rotatedRectangle":
    case "ellipse":
    case "triangle":
    case "arc":
    case "curve": {
      const p = points3(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.shape(tool) };
    }
    case "doubleCurve": {
      const p = points4(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.shape(tool) };
    }
    case "path":
    case "polyline": {
      const p = openPoints(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.path(tool) };
    }
    case "textNote":
    case "note":
    case "pin":
    case "comment":
    case "priceLabel":
    case "signpost":
    case "flagMark": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.textBlock(tool) };
    }
    case "priceNote":
    case "callout": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.textBlock(tool) };
    }
    case "table": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.table() };
    }
    case "image": {
      const p = points2(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.image() };
    }
    case "emoji":
    case "icon": {
      const p = points1(points);
      return p === null
        ? null
        : { tool, points: p, properties: source.glyph(tool) };
    }
    default:
      return assertNever(tool);
  }
}

/** A drawing template of `tool` with the properties `source` gives. */
export function drawingTemplate(
  id: string,
  name: string,
  tool: DrawingTool,
  source: DrawingPropertySource
): ChartDrawingTemplate {
  switch (tool) {
    case "trendLine":
    case "ray":
    case "infoLine":
    case "extendedLine":
    case "trendAngle":
    case "arrow":
      return { id, name, tool, properties: source.segment(tool) };
    case "horizontalLine":
    case "horizontalRay":
    case "verticalLine":
    case "crossLine":
      return { id, name, tool, properties: source.levelLine(tool) };
    case "parallelChannel":
      return { id, name, tool, properties: source.parallelChannel() };
    case "regressionTrend":
      return { id, name, tool, properties: source.regressionTrend() };
    case "flatTopBottom":
    case "disjointChannel":
      return { id, name, tool, properties: source.channel(tool) };
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork":
      return { id, name, tool, properties: source.pitchfork(tool) };
    case "fibRetracement":
    case "fibTimeZone":
    case "fibSpeedResistanceFan":
    case "fibCircles":
    case "fibSpiral":
    case "fibSpeedResistanceArcs":
      return { id, name, tool, properties: source.fib(tool) };
    case "trendBasedFibExtension":
    case "fibChannel":
    case "trendBasedFibTime":
    case "fibWedge":
    case "pitchfan":
      return { id, name, tool, properties: source.fib(tool) };
    case "gannBox":
    case "gannSquareFixed":
    case "gannSquare":
    case "gannFan":
      return { id, name, tool, properties: source.gann(tool) };
    case "abcdPattern":
    case "trianglePattern":
      return { id, name, tool, properties: source.pattern(tool) };
    case "xabcdPattern":
    case "cypherPattern":
      return { id, name, tool, properties: source.pattern(tool) };
    case "headAndShoulders":
    case "threeDrives":
      return { id, name, tool, properties: source.pattern(tool) };
    case "elliottCorrection":
    case "elliottDoubleCombo":
      return { id, name, tool, properties: source.elliott(tool) };
    case "elliottImpulse":
    case "elliottTriangle":
    case "elliottTripleCombo":
      return { id, name, tool, properties: source.elliott(tool) };
    case "cyclicLines":
    case "timeCycles":
    case "sineLine":
      return { id, name, tool, properties: source.cycle(tool) };
    case "longPosition":
    case "shortPosition":
      return { id, name, tool, properties: source.riskReward(tool) };
    case "positionForecast":
      return { id, name, tool, properties: source.positionForecast() };
    case "barsPattern":
      return { id, name, tool, properties: source.barsPattern() };
    case "ghostFeed":
      return { id, name, tool, properties: source.ghostFeed() };
    case "sector":
      return { id, name, tool, properties: source.sector() };
    case "anchoredVwap":
      return { id, name, tool, properties: source.anchoredVwap() };
    case "fixedRangeVolumeProfile":
      return { id, name, tool, properties: source.volumeProfile(tool) };
    case "anchoredVolumeProfile":
      return { id, name, tool, properties: source.volumeProfile(tool) };
    case "priceRange":
    case "dateRange":
    case "dateAndPriceRange":
      return { id, name, tool, properties: source.range(tool) };
    case "brush":
    case "highlighter":
      return { id, name, tool, properties: source.brush(tool) };
    case "arrowMarker":
      return { id, name, tool, properties: source.arrowMark(tool) };
    case "arrowMarkUp":
    case "arrowMarkDown":
      return { id, name, tool, properties: source.arrowMark(tool) };
    case "rectangle":
    case "circle":
      return { id, name, tool, properties: source.shape(tool) };
    case "rotatedRectangle":
    case "ellipse":
    case "triangle":
    case "arc":
    case "curve":
      return { id, name, tool, properties: source.shape(tool) };
    case "doubleCurve":
      return { id, name, tool, properties: source.shape(tool) };
    case "path":
    case "polyline":
      return { id, name, tool, properties: source.path(tool) };
    case "textNote":
    case "note":
    case "pin":
    case "comment":
    case "priceLabel":
    case "signpost":
    case "flagMark":
      return { id, name, tool, properties: source.textBlock(tool) };
    case "priceNote":
    case "callout":
      return { id, name, tool, properties: source.textBlock(tool) };
    case "table":
      return { id, name, tool, properties: source.table() };
    case "image":
      return { id, name, tool, properties: source.image() };
    case "emoji":
    case "icon":
      return { id, name, tool, properties: source.glyph(tool) };
    default:
      return assertNever(tool);
  }
}

// ---------------------------------------------------------------------------------------------
// Property decoders. A missing or invalid field takes the tool's default; a colour that is
// present but not valid makes the whole drawing invalid (it is dropped).
// ---------------------------------------------------------------------------------------------

/** What the property decoders found: `failed` once a stored colour is not valid. */
type DecodeResult = { failed: boolean };

const ANY_NUMBER: JsonNumberRange = {
  min: -Number.MAX_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
};
const POSITIVE: JsonNumberRange = {
  min: Number.MIN_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
};
const NON_NEGATIVE: JsonNumberRange = {
  min: 0,
  max: Number.MAX_VALUE,
  integer: false,
};
const UNIT: JsonNumberRange = { min: 0, max: 1, integer: false };
const PERCENT: JsonNumberRange = { min: 0, max: 100, integer: false };
const COUNT: JsonNumberRange = {
  min: 1,
  max: Number.MAX_SAFE_INTEGER,
  integer: true,
};
const INDEX: JsonNumberRange = {
  min: 0,
  max: Number.MAX_SAFE_INTEGER,
  integer: true,
};
const UINT32: JsonNumberRange = { min: 0, max: 4_294_967_295, integer: true };

const LINE_STYLES = ["solid", "dashed", "dotted"] as const;
const LINE_ENDS = ["normal", "arrow"] as const;
const HORZ_ALIGNS = ["left", "center", "right"] as const;
const VERT_ALIGNS = ["top", "middle", "bottom"] as const;

function colorField(
  result: DecodeResult,
  item: JsonFields,
  key: string,
  fallback: ChartColor
): ChartColor {
  const value = item?.[key];
  if (value === undefined) {
    return fallback;
  }
  const color = storedChartColor(value);
  if (color === null) {
    result.failed = true;
    return fallback;
  }
  return color;
}

function textValue(item: JsonFields, key: string, fallback: string): string {
  const value = item?.[key];
  return typeof value === "string" ? value : fallback;
}

function nullableText(
  item: JsonFields,
  key: string,
  fallback: string | null
): string | null {
  const value = item?.[key];
  if (value === null) {
    return null;
  }
  return typeof value === "string" ? value : fallback;
}

function strokeField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingStroke
): DrawingStroke {
  const item = jsonChild(parent, key);
  return {
    color: colorField(result, item, "color", fallback.color),
    width: jsonAmount(item, "width", POSITIVE, fallback.width),
    style: jsonChoice(LINE_STYLES, item, "style", fallback.style),
  };
}

function fillField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingFill
): DrawingFill {
  const item = jsonChild(parent, key);
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    color: colorField(result, item, "color", fallback.color),
  };
}

function levelFillField(
  parent: JsonFields,
  key: string,
  fallback: DrawingLevelFill
): DrawingLevelFill {
  const item = jsonChild(parent, key);
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    opacity: jsonAmount(item, "opacity", UNIT, fallback.opacity),
  };
}

function toggledStrokeField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingToggledStroke
): DrawingToggledStroke {
  const item = jsonChild(parent, key);
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    stroke: strokeField(result, item, "stroke", fallback.stroke),
  };
}

function levelsStrokeField(
  parent: JsonFields,
  key: string,
  fallback: DrawingLevelsStroke
): DrawingLevelsStroke {
  const item = jsonChild(parent, key);
  return {
    width: jsonAmount(item, "width", POSITIVE, fallback.width),
    style: jsonChoice(LINE_STYLES, item, "style", fallback.style),
  };
}

function textStyleField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingTextStyle
): DrawingTextStyle {
  const item = jsonChild(parent, key);
  return {
    color: colorField(result, item, "color", fallback.color),
    size: jsonAmount(item, "size", POSITIVE, fallback.size),
    bold: jsonFlag(item, "bold", fallback.bold),
    italic: jsonFlag(item, "italic", fallback.italic),
  };
}

function textFields(
  result: DecodeResult,
  item: JsonFields,
  fallback: DrawingText
): DrawingText {
  return {
    content: textValue(item, "content", fallback.content),
    style: textStyleField(result, item, "style", fallback.style),
    horzAlign: jsonChoice(HORZ_ALIGNS, item, "horzAlign", fallback.horzAlign),
    vertAlign: jsonChoice(VERT_ALIGNS, item, "vertAlign", fallback.vertAlign),
  };
}

function textField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingText
): DrawingText {
  return textFields(result, jsonChild(parent, key), fallback);
}

function labelField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: DrawingLabel
): DrawingLabel {
  const item = jsonChild(parent, key);
  return {
    ...textFields(result, item, fallback),
    visible: jsonFlag(item, "visible", fallback.visible),
  };
}

function itemsOf(parent: JsonFields, key: string): JsonValue[] | null {
  const value = parent?.[key];
  return Array.isArray(value) ? value : null;
}

/** Stored levels; levels without a finite coefficient are dropped. */
function levelsField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: readonly DrawingLevel[]
): DrawingLevel[] {
  const items = itemsOf(parent, key);
  if (items === null) {
    return [...fallback];
  }
  const levels: DrawingLevel[] = [];
  for (const value of items) {
    const item = jsonObject(value);
    const coeff = jsonNumber(item, "coeff", ANY_NUMBER);
    if (coeff === null) {
      continue;
    }
    const known = fallback.find((entry) => entry.coeff === coeff);
    levels.push({
      coeff,
      visible: jsonFlag(item, "visible", known?.visible ?? true),
      color: colorField(
        result,
        item,
        "color",
        known?.color ?? themeColor("primary")
      ),
      text: nullableText(item, "text", null),
    });
  }
  return levels;
}

function ratioLevelsField(
  result: DecodeResult,
  parent: JsonFields,
  key: string,
  fallback: readonly DrawingRatioLevel[]
): DrawingRatioLevel[] {
  const items = itemsOf(parent, key);
  if (items === null) {
    return [...fallback];
  }
  const levels: DrawingRatioLevel[] = [];
  for (const value of items) {
    const item = jsonObject(value);
    const coeff1 = jsonNumber(item, "coeff1", ANY_NUMBER);
    const coeff2 = jsonNumber(item, "coeff2", ANY_NUMBER);
    if (coeff1 === null || coeff2 === null) {
      continue;
    }
    const known = fallback.find(
      (entry) => entry.coeff1 === coeff1 && entry.coeff2 === coeff2
    );
    levels.push({
      coeff1,
      coeff2,
      visible: jsonFlag(item, "visible", known?.visible ?? true),
      color: colorField(
        result,
        item,
        "color",
        known?.color ?? themeColor("primary")
      ),
    });
  }
  return levels;
}

function decodeSegment(
  r: DecodeResult,
  i: JsonFields,
  d: SegmentProperties
): SegmentProperties {
  const stats = jsonChild(i, "stats");
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    extendLeft: jsonFlag(i, "extendLeft", d.extendLeft),
    extendRight: jsonFlag(i, "extendRight", d.extendRight),
    leftEnd: jsonChoice(LINE_ENDS, i, "leftEnd", d.leftEnd),
    rightEnd: jsonChoice(LINE_ENDS, i, "rightEnd", d.rightEnd),
    text: textField(r, i, "text", d.text),
    stats: {
      priceRange: jsonFlag(stats, "priceRange", d.stats.priceRange),
      percentChange: jsonFlag(stats, "percentChange", d.stats.percentChange),
      ticksChange: jsonFlag(stats, "ticksChange", d.stats.ticksChange),
      barsRange: jsonFlag(stats, "barsRange", d.stats.barsRange),
      dateTimeRange: jsonFlag(stats, "dateTimeRange", d.stats.dateTimeRange),
      distance: jsonFlag(stats, "distance", d.stats.distance),
      angle: jsonFlag(stats, "angle", d.stats.angle),
    },
    statsPosition: jsonChoice(HORZ_ALIGNS, i, "statsPosition", d.statsPosition),
    alwaysShowStats: jsonFlag(i, "alwaysShowStats", d.alwaysShowStats),
    showMiddlePoint: jsonFlag(i, "showMiddlePoint", d.showMiddlePoint),
    showPriceLabels: jsonFlag(i, "showPriceLabels", d.showPriceLabels),
  };
}

function decodeLevelLine(
  r: DecodeResult,
  i: JsonFields,
  d: LevelLineProperties
): LevelLineProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    text: textField(r, i, "text", d.text),
    showAxisLabel: jsonFlag(i, "showAxisLabel", d.showAxisLabel),
  };
}

function decodeParallelChannel(
  r: DecodeResult,
  i: JsonFields,
  d: ParallelChannelProperties
): ParallelChannelProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    midline: toggledStrokeField(r, i, "midline", d.midline),
    fill: fillField(r, i, "fill", d.fill),
    extendLeft: jsonFlag(i, "extendLeft", d.extendLeft),
    extendRight: jsonFlag(i, "extendRight", d.extendRight),
    label: labelField(r, i, "label", d.label),
  };
}

function decodeRegressionTrend(
  r: DecodeResult,
  i: JsonFields,
  d: RegressionTrendProperties
): RegressionTrendProperties {
  const inputs = jsonChild(i, "inputs");
  return {
    inputs: {
      source: jsonChoice(
        CHART_PRICE_SOURCES,
        inputs,
        "source",
        d.inputs.source
      ),
      upperDeviation: jsonAmount(
        inputs,
        "upperDeviation",
        ANY_NUMBER,
        d.inputs.upperDeviation
      ),
      lowerDeviation: jsonAmount(
        inputs,
        "lowerDeviation",
        ANY_NUMBER,
        d.inputs.lowerDeviation
      ),
      useUpper: jsonFlag(inputs, "useUpper", d.inputs.useUpper),
      useLower: jsonFlag(inputs, "useLower", d.inputs.useLower),
    },
    baseLine: toggledStrokeField(r, i, "baseLine", d.baseLine),
    upLine: toggledStrokeField(r, i, "upLine", d.upLine),
    downLine: toggledStrokeField(r, i, "downLine", d.downLine),
    fill: fillField(r, i, "fill", d.fill),
    extendLines: jsonFlag(i, "extendLines", d.extendLines),
    showPearsonsR: jsonFlag(i, "showPearsonsR", d.showPearsonsR),
  };
}

function decodeChannel(
  r: DecodeResult,
  i: JsonFields,
  d: ChannelProperties
): ChannelProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
    extendLeft: jsonFlag(i, "extendLeft", d.extendLeft),
    extendRight: jsonFlag(i, "extendRight", d.extendRight),
    label: labelField(r, i, "label", d.label),
  };
}

function decodePitchfork(
  r: DecodeResult,
  i: JsonFields,
  d: PitchforkProperties
): PitchforkProperties {
  return {
    median: toggledStrokeField(r, i, "median", d.median),
    levels: levelsField(r, i, "levels", d.levels),
    levelsStroke: levelsStrokeField(i, "levelsStroke", d.levelsStroke),
    fill: levelFillField(i, "fill", d.fill),
    extendLines: jsonFlag(i, "extendLines", d.extendLines),
  };
}

function decodeFib(
  r: DecodeResult,
  i: JsonFields,
  d: FibProperties
): FibProperties {
  return {
    levels: levelsField(r, i, "levels", d.levels),
    levelsStroke: levelsStrokeField(i, "levelsStroke", d.levelsStroke),
    trendLine: toggledStrokeField(r, i, "trendLine", d.trendLine),
    fill: levelFillField(i, "fill", d.fill),
    reverse: jsonFlag(i, "reverse", d.reverse),
    showCoeffs: jsonFlag(i, "showCoeffs", d.showCoeffs),
    showPrices: jsonFlag(i, "showPrices", d.showPrices),
    showText: jsonFlag(i, "showText", d.showText),
    coeffsAsPercents: jsonFlag(i, "coeffsAsPercents", d.coeffsAsPercents),
    fibLevelsBasedOnLogScale: jsonFlag(
      i,
      "fibLevelsBasedOnLogScale",
      d.fibLevelsBasedOnLogScale
    ),
    extendLines: jsonFlag(i, "extendLines", d.extendLines),
    extendLinesLeft: jsonFlag(i, "extendLinesLeft", d.extendLinesLeft),
    horzLabelsAlign: jsonChoice(
      HORZ_ALIGNS,
      i,
      "horzLabelsAlign",
      d.horzLabelsAlign
    ),
    vertLabelsAlign: jsonChoice(
      VERT_ALIGNS,
      i,
      "vertLabelsAlign",
      d.vertLabelsAlign
    ),
    labelFontSize: jsonAmount(i, "labelFontSize", POSITIVE, d.labelFontSize),
    showGrid: jsonFlag(i, "showGrid", d.showGrid),
    fullCircles: jsonFlag(i, "fullCircles", d.fullCircles),
    counterClockwise: jsonFlag(i, "counterClockwise", d.counterClockwise),
  };
}

function decodeGann(
  r: DecodeResult,
  i: JsonFields,
  d: GannProperties
): GannProperties {
  return {
    priceLevels: levelsField(r, i, "priceLevels", d.priceLevels),
    timeLevels: levelsField(r, i, "timeLevels", d.timeLevels),
    fanLevels: ratioLevelsField(r, i, "fanLevels", d.fanLevels),
    arcs: ratioLevelsField(r, i, "arcs", d.arcs),
    levelsStroke: levelsStrokeField(i, "levelsStroke", d.levelsStroke),
    showAngles: jsonFlag(i, "showAngles", d.showAngles),
    fill: levelFillField(i, "fill", d.fill),
    reverse: jsonFlag(i, "reverse", d.reverse),
    showLabels: jsonFlag(i, "showLabels", d.showLabels),
  };
}

function decodePattern(
  r: DecodeResult,
  i: JsonFields,
  d: PatternProperties
): PatternProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
    textStyle: textStyleField(r, i, "textStyle", d.textStyle),
    showRatios: jsonFlag(i, "showRatios", d.showRatios),
  };
}

function decodeElliott(
  r: DecodeResult,
  i: JsonFields,
  d: ElliottProperties
): ElliottProperties {
  return {
    degree: jsonAmount(i, "degree", INDEX, d.degree),
    showWave: jsonFlag(i, "showWave", d.showWave),
    stroke: strokeField(r, i, "stroke", d.stroke),
  };
}

function decodeCycle(
  r: DecodeResult,
  i: JsonFields,
  d: CycleProperties
): CycleProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
  };
}

function nullableAmount(
  item: JsonFields,
  key: string,
  range: JsonNumberRange,
  fallback: number | null
): number | null {
  const value = item?.[key];
  return value === null ? null : (jsonNumber(item, key, range) ?? fallback);
}

function decodeRiskReward(
  r: DecodeResult,
  i: JsonFields,
  d: RiskRewardProperties
): RiskRewardProperties {
  const inputs = jsonChild(i, "inputs");
  return {
    inputs: {
      accountSize: jsonAmount(
        inputs,
        "accountSize",
        POSITIVE,
        d.inputs.accountSize
      ),
      lotSize: jsonAmount(inputs, "lotSize", POSITIVE, d.inputs.lotSize),
      risk: jsonAmount(inputs, "risk", NON_NEGATIVE, d.inputs.risk),
      riskDisplayMode: jsonChoice(
        ["percents", "money"],
        inputs,
        "riskDisplayMode",
        d.inputs.riskDisplayMode
      ),
      leverage: nullableAmount(inputs, "leverage", POSITIVE, d.inputs.leverage),
      qtyPrecision: nullableAmount(
        inputs,
        "qtyPrecision",
        INDEX,
        d.inputs.qtyPrecision
      ),
    },
    stroke: strokeField(r, i, "stroke", d.stroke),
    profitFill: fillField(r, i, "profitFill", d.profitFill),
    stopFill: fillField(r, i, "stopFill", d.stopFill),
    textStyle: textStyleField(r, i, "textStyle", d.textStyle),
    compact: jsonFlag(i, "compact", d.compact),
    alwaysShowStats: jsonFlag(i, "alwaysShowStats", d.alwaysShowStats),
    showPriceLabels: jsonFlag(i, "showPriceLabels", d.showPriceLabels),
    fillLabelBackground: jsonFlag(
      i,
      "fillLabelBackground",
      d.fillLabelBackground
    ),
    drawBorder: jsonFlag(i, "drawBorder", d.drawBorder),
  };
}

function decodePositionForecast(
  r: DecodeResult,
  i: JsonFields,
  d: PositionForecastProperties
): PositionForecastProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    sourceColor: colorField(r, i, "sourceColor", d.sourceColor),
    targetColor: colorField(r, i, "targetColor", d.targetColor),
    successColor: colorField(r, i, "successColor", d.successColor),
    failureColor: colorField(r, i, "failureColor", d.failureColor),
    intermediateColor: colorField(
      r,
      i,
      "intermediateColor",
      d.intermediateColor
    ),
  };
}

function barsSnapshot(
  value: JsonValue | undefined,
  fallback: BarsPatternProperties["snapshot"]
): BarsPatternProperties["snapshot"] {
  if (value === null) {
    return null;
  }
  const item = jsonObject(value);
  const timeframe = jsonNumber(item, "timeframe", COUNT);
  const items = itemsOf(item, "bars");
  if (item === null || timeframe === null || items === null) {
    return fallback;
  }
  const bars: BarsPatternBar[] = [];
  for (const entry of items) {
    const bar = jsonObject(entry);
    const open = jsonNumber(bar, "open", ANY_NUMBER);
    const high = jsonNumber(bar, "high", ANY_NUMBER);
    const low = jsonNumber(bar, "low", ANY_NUMBER);
    const close = jsonNumber(bar, "close", ANY_NUMBER);
    if (open === null || high === null || low === null || close === null) {
      return fallback;
    }
    bars.push({ open, high, low, close });
  }
  return { timeframe, bars };
}

function decodeBarsPattern(
  r: DecodeResult,
  i: JsonFields,
  d: BarsPatternProperties
): BarsPatternProperties {
  return {
    mode: jsonChoice(
      ["hlBars", "ocBars", "lineOpen", "lineHigh", "lineLow", "lineClose"],
      i,
      "mode",
      d.mode
    ),
    mirrored: jsonFlag(i, "mirrored", d.mirrored),
    flipped: jsonFlag(i, "flipped", d.flipped),
    color: colorField(r, i, "color", d.color),
    snapshot: barsSnapshot(i?.["snapshot"], d.snapshot),
  };
}

function decodeGhostFeed(
  r: DecodeResult,
  i: JsonFields,
  d: GhostFeedProperties
): GhostFeedProperties {
  const candle = jsonChild(i, "candle");
  return {
    averageHL: jsonAmount(i, "averageHL", NON_NEGATIVE, d.averageHL),
    variance: jsonAmount(i, "variance", NON_NEGATIVE, d.variance),
    seed: jsonAmount(i, "seed", UINT32, d.seed),
    candle: {
      upColor: colorField(r, candle, "upColor", d.candle.upColor),
      downColor: colorField(r, candle, "downColor", d.candle.downColor),
      borderUpColor: colorField(
        r,
        candle,
        "borderUpColor",
        d.candle.borderUpColor
      ),
      borderDownColor: colorField(
        r,
        candle,
        "borderDownColor",
        d.candle.borderDownColor
      ),
      wickColor: colorField(r, candle, "wickColor", d.candle.wickColor),
      drawBorder: jsonFlag(candle, "drawBorder", d.candle.drawBorder),
      drawWick: jsonFlag(candle, "drawWick", d.candle.drawWick),
    },
    opacity: jsonAmount(i, "opacity", UNIT, d.opacity),
  };
}

function decodeSector(
  r: DecodeResult,
  i: JsonFields,
  d: SectorProperties
): SectorProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
    text: textField(r, i, "text", d.text),
  };
}

/**
 * Bands #1 to #3 of an Anchored VWAP, each in its place: the Settings fields address a band by
 * its index (`["inputs", "bands", n, …]`), so a missing or invalid band takes the default band
 * of its place instead of moving the bands after it. Each field of a band falls back on its own,
 * so a band keeps its stored on/off when only its multiplier is missing or invalid.
 */
function vwapBands(
  inputs: JsonFields,
  fallback: readonly AnchoredVwapBand[]
): AnchoredVwapBand[] {
  const items = itemsOf(inputs, "bands") ?? [];
  return fallback.map((band, index) => {
    const item = jsonObject(items[index]);
    return {
      enabled: jsonFlag(item, "enabled", band.enabled),
      multiplier: jsonAmount(item, "multiplier", NON_NEGATIVE, band.multiplier),
    };
  });
}

function decodeAnchoredVwap(
  r: DecodeResult,
  i: JsonFields,
  d: AnchoredVwapProperties
): AnchoredVwapProperties {
  const inputs = jsonChild(i, "inputs");
  return {
    inputs: {
      source: jsonChoice(
        CHART_PRICE_SOURCES,
        inputs,
        "source",
        d.inputs.source
      ),
      bandsMode: jsonChoice(
        ["stdev", "percentage"],
        inputs,
        "bandsMode",
        d.inputs.bandsMode
      ),
      bands: vwapBands(inputs, d.inputs.bands),
    },
    vwapStroke: strokeField(r, i, "vwapStroke", d.vwapStroke),
    upperStroke: strokeField(r, i, "upperStroke", d.upperStroke),
    lowerStroke: strokeField(r, i, "lowerStroke", d.lowerStroke),
    areaFill: fillField(r, i, "areaFill", d.areaFill),
  };
}

function decodeVolumeProfile(
  r: DecodeResult,
  i: JsonFields,
  d: VolumeProfileProperties
): VolumeProfileProperties {
  const inputs = jsonChild(i, "inputs");
  const style = jsonChild(i, "style");
  return {
    inputs: {
      rowsLayout: jsonChoice(
        ["rows", "ticksPerRow"],
        inputs,
        "rowsLayout",
        d.inputs.rowsLayout
      ),
      rowSize: jsonAmount(inputs, "rowSize", COUNT, d.inputs.rowSize),
      volume: jsonChoice(
        ["upDown", "total", "delta"],
        inputs,
        "volume",
        d.inputs.volume
      ),
      valueAreaVolume: jsonAmount(
        inputs,
        "valueAreaVolume",
        PERCENT,
        d.inputs.valueAreaVolume
      ),
      extendRight: jsonFlag(inputs, "extendRight", d.inputs.extendRight),
    },
    style: {
      widthPercent: jsonAmount(
        style,
        "widthPercent",
        PERCENT,
        d.style.widthPercent
      ),
      placement: jsonChoice(
        ["left", "right"],
        style,
        "placement",
        d.style.placement
      ),
      upColor: colorField(r, style, "upColor", d.style.upColor),
      downColor: colorField(r, style, "downColor", d.style.downColor),
      valueAreaUpColor: colorField(
        r,
        style,
        "valueAreaUpColor",
        d.style.valueAreaUpColor
      ),
      valueAreaDownColor: colorField(
        r,
        style,
        "valueAreaDownColor",
        d.style.valueAreaDownColor
      ),
      poc: toggledStrokeField(r, style, "poc", d.style.poc),
      valueAreaLines: toggledStrokeField(
        r,
        style,
        "valueAreaLines",
        d.style.valueAreaLines
      ),
      boxFill: fillField(r, style, "boxFill", d.style.boxFill),
    },
  };
}

function decodeRange(
  r: DecodeResult,
  i: JsonFields,
  d: RangeProperties
): RangeProperties {
  const border = jsonChild(i, "border");
  const stats = jsonChild(i, "stats");
  const label = jsonChild(i, "label");
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    border: {
      visible: jsonFlag(border, "visible", d.border.visible),
      width: jsonAmount(border, "width", POSITIVE, d.border.width),
    },
    fill: fillField(r, i, "fill", d.fill),
    extend: jsonFlag(i, "extend", d.extend),
    stats: {
      priceRange: jsonFlag(stats, "priceRange", d.stats.priceRange),
      percentChange: jsonFlag(stats, "percentChange", d.stats.percentChange),
      ticksChange: jsonFlag(stats, "ticksChange", d.stats.ticksChange),
      barsRange: jsonFlag(stats, "barsRange", d.stats.barsRange),
      dateTimeRange: jsonFlag(stats, "dateTimeRange", d.stats.dateTimeRange),
      volume: jsonFlag(stats, "volume", d.stats.volume),
    },
    label: {
      fontSize: jsonAmount(label, "fontSize", POSITIVE, d.label.fontSize),
      background: fillField(r, label, "background", d.label.background),
    },
    customText: labelField(r, i, "customText", d.customText),
  };
}

function decodeBrush(
  r: DecodeResult,
  i: JsonFields,
  d: BrushProperties
): BrushProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    smooth: jsonAmount(i, "smooth", NON_NEGATIVE, d.smooth),
    fill: fillField(r, i, "fill", d.fill),
    leftEnd: jsonChoice(LINE_ENDS, i, "leftEnd", d.leftEnd),
    rightEnd: jsonChoice(LINE_ENDS, i, "rightEnd", d.rightEnd),
  };
}

function decodeArrowMark(
  r: DecodeResult,
  i: JsonFields,
  d: ArrowMarkProperties
): ArrowMarkProperties {
  return {
    color: colorField(r, i, "color", d.color),
    text: textField(r, i, "text", d.text),
    size: jsonAmount(i, "size", POSITIVE, d.size),
  };
}

function decodeShapeProperties(
  r: DecodeResult,
  i: JsonFields,
  d: ShapeProperties
): ShapeProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
    text: textField(r, i, "text", d.text),
    extendLeft: jsonFlag(i, "extendLeft", d.extendLeft),
    extendRight: jsonFlag(i, "extendRight", d.extendRight),
  };
}

function decodePath(
  r: DecodeResult,
  i: JsonFields,
  d: PathProperties
): PathProperties {
  return {
    stroke: strokeField(r, i, "stroke", d.stroke),
    fill: fillField(r, i, "fill", d.fill),
    leftEnd: jsonChoice(LINE_ENDS, i, "leftEnd", d.leftEnd),
    rightEnd: jsonChoice(LINE_ENDS, i, "rightEnd", d.rightEnd),
  };
}

function decodeTextBlock(
  r: DecodeResult,
  i: JsonFields,
  d: TextBlockProperties
): TextBlockProperties {
  const border = jsonChild(i, "border");
  return {
    text: textField(r, i, "text", d.text),
    background: fillField(r, i, "background", d.background),
    border: {
      visible: jsonFlag(border, "visible", d.border.visible),
      color: colorField(r, border, "color", d.border.color),
    },
    wordWrap: jsonFlag(i, "wordWrap", d.wordWrap),
    wordWrapWidth: jsonAmount(i, "wordWrapWidth", POSITIVE, d.wordWrapWidth),
    fixedSize: jsonFlag(i, "fixedSize", d.fixedSize),
    markerColor: colorField(r, i, "markerColor", d.markerColor),
    emoji: nullableText(i, "emoji", d.emoji),
  };
}

/** Stored cells, made `rows` x `columns` (missing cells are empty). */
function tableCells(
  value: JsonValue | undefined,
  rows: number,
  columns: number
): string[][] {
  const stored = Array.isArray(value) ? value : [];
  return Array.from({ length: rows }, (_row, row) => {
    const line = stored[row];
    const cells = Array.isArray(line) ? line : [];
    return Array.from({ length: columns }, (_column, column) => {
      const cell = cells[column];
      return typeof cell === "string" ? cell : "";
    });
  });
}

function decodeTable(
  r: DecodeResult,
  i: JsonFields,
  d: TableProperties
): TableProperties {
  const rows = jsonAmount(i, "rows", COUNT, d.rows);
  const columns = jsonAmount(i, "columns", COUNT, d.columns);
  const border = jsonChild(i, "border");
  return {
    rows,
    columns,
    cells:
      i?.["cells"] === undefined
        ? tableCells(d.cells, rows, columns)
        : tableCells(i["cells"], rows, columns),
    textStyle: textStyleField(r, i, "textStyle", d.textStyle),
    cellFill: fillField(r, i, "cellFill", d.cellFill),
    border: {
      visible: jsonFlag(border, "visible", d.border.visible),
      color: colorField(r, border, "color", d.border.color),
      width: jsonAmount(border, "width", POSITIVE, d.border.width),
    },
  };
}

function imageSource(
  value: JsonValue | undefined,
  fallback: DrawingImageSource | null
): DrawingImageSource | null {
  if (value === null) {
    return null;
  }
  const item = jsonObject(value);
  const kind = item?.["kind"];
  const source = item?.["value"];
  return (kind === "dataUrl" || kind === "url") &&
    typeof source === "string" &&
    source !== ""
    ? { kind, value: source }
    : fallback;
}

function decodeImage(i: JsonFields, d: ImageProperties): ImageProperties {
  return {
    source: imageSource(i?.["source"], d.source),
    opacity: jsonAmount(i, "opacity", UNIT, d.opacity),
  };
}

function decodeGlyph(
  r: DecodeResult,
  i: JsonFields,
  d: GlyphProperties
): GlyphProperties {
  return {
    glyph: textValue(i, "glyph", d.glyph),
    color: colorField(r, i, "color", d.color),
    size: jsonAmount(i, "size", POSITIVE, d.size),
    angle: jsonAmount(i, "angle", ANY_NUMBER, d.angle),
  };
}

/**
 * Properties decoded from stored JSON: each field that is missing or invalid takes the tool's
 * TradingView default; `result.failed` is set when a stored colour is not valid.
 */
function storedPropertySource(
  value: JsonValue | undefined,
  result: DecodeResult
): DrawingPropertySource {
  const i = jsonObject(value);
  const d = DRAWING_DEFAULTS;
  return {
    segment: (tool) => decodeSegment(result, i, d.segment(tool)),
    levelLine: (tool) => decodeLevelLine(result, i, d.levelLine(tool)),
    parallelChannel: () =>
      decodeParallelChannel(result, i, d.parallelChannel()),
    regressionTrend: () =>
      decodeRegressionTrend(result, i, d.regressionTrend()),
    channel: (tool) => decodeChannel(result, i, d.channel(tool)),
    pitchfork: (tool) => decodePitchfork(result, i, d.pitchfork(tool)),
    fib: (tool) => decodeFib(result, i, d.fib(tool)),
    gann: (tool) => decodeGann(result, i, d.gann(tool)),
    pattern: (tool) => decodePattern(result, i, d.pattern(tool)),
    elliott: (tool) => decodeElliott(result, i, d.elliott(tool)),
    cycle: (tool) => decodeCycle(result, i, d.cycle(tool)),
    riskReward: (tool) => decodeRiskReward(result, i, d.riskReward(tool)),
    positionForecast: () =>
      decodePositionForecast(result, i, d.positionForecast()),
    barsPattern: () => decodeBarsPattern(result, i, d.barsPattern()),
    ghostFeed: () => decodeGhostFeed(result, i, d.ghostFeed()),
    sector: () => decodeSector(result, i, d.sector()),
    anchoredVwap: () => decodeAnchoredVwap(result, i, d.anchoredVwap()),
    volumeProfile: (tool) =>
      decodeVolumeProfile(result, i, d.volumeProfile(tool)),
    range: (tool) => decodeRange(result, i, d.range(tool)),
    brush: (tool) => decodeBrush(result, i, d.brush(tool)),
    arrowMark: (tool) => decodeArrowMark(result, i, d.arrowMark(tool)),
    shape: (tool) => decodeShapeProperties(result, i, d.shape(tool)),
    path: (tool) => decodePath(result, i, d.path(tool)),
    textBlock: (tool) => decodeTextBlock(result, i, d.textBlock(tool)),
    table: () => decodeTable(result, i, d.table()),
    image: () => decodeImage(i, d.image()),
    glyph: (tool) => decodeGlyph(result, i, d.glyph(tool)),
  };
}

/**
 * The shape of a `tool` drawing at `points` with stored `properties` (missing fields take
 * the defaults), or `null` when the points do not fit the tool or a colour is not valid.
 */
export function decodeDrawingShape(
  tool: DrawingTool,
  points: readonly ChartDrawingPoint[],
  properties: JsonValue | undefined
): DrawingShape | null {
  const result: DecodeResult = { failed: false };
  const shape = drawingShape(
    tool,
    points,
    storedPropertySource(properties, result)
  );
  return result.failed ? null : shape;
}

/**
 * A stored template of `tool`, or `null` when a colour is not valid. Missing fields take the
 * tool's defaults.
 */
export function decodeDrawingTemplate(
  id: string,
  name: string,
  tool: DrawingTool,
  properties: JsonValue | undefined
): ChartDrawingTemplate | null {
  const result: DecodeResult = { failed: false };
  const template = drawingTemplate(
    id,
    name,
    tool,
    storedPropertySource(properties, result)
  );
  return result.failed ? null : template;
}

// ---------------------------------------------------------------------------------------------
// Saved drawings (v2)
// ---------------------------------------------------------------------------------------------

/** The fields of a drawing besides its tool, points and properties. */
export function drawingBaseOf(drawing: Drawing): DrawingBase {
  return {
    id: drawing.id,
    pane: drawing.pane,
    locked: drawing.locked,
    hidden: drawing.hidden,
    zIndex: drawing.zIndex,
    group: drawing.group,
    sync: drawing.sync,
    visibility: drawing.visibility,
    updatedAt: drawing.updatedAt,
  };
}

/**
 * The base of a new drawing: on the candle pane, unlocked, shown on every chart of the symbol
 * and on every interval, unless `fields` says otherwise.
 */
export function newDrawingBase(
  fields: Pick<DrawingBase, "id" | "zIndex" | "updatedAt"> &
    Partial<DrawingBase>
): DrawingBase {
  return {
    pane: { kind: "candle" },
    locked: false,
    hidden: false,
    group: null,
    sync: { kind: "global" },
    visibility: decodeIntervalVisibility(undefined),
    ...fields,
  };
}

/**
 * A new drawing of `tool` with TradingView's defaults, or `null` when the points are partial
 * or their count does not fit the tool.
 */
export function newDrawing(
  base: DrawingBase,
  tool: DrawingTool,
  points: ReadonlyArray<Partial<ChartDrawingPoint>>
): Drawing | null {
  const complete = completeDrawingPoints(points);
  const shape =
    complete === null ? null : drawingShape(tool, complete, DRAWING_DEFAULTS);
  return shape === null ? null : { ...base, ...shape };
}

/** `drawing` moved to `points`, or `null` when they are partial or do not fit its tool. */
export function drawingAtPoints(
  drawing: Drawing,
  points: ReadonlyArray<Partial<ChartDrawingPoint>>
): Drawing | null {
  const complete = completeDrawingPoints(points);
  const shape =
    complete === null
      ? null
      : decodeDrawingShape(drawing.tool, complete, drawing.properties);
  return shape === null ? null : { ...drawingBaseOf(drawing), ...shape };
}

/**
 * `drawing` with new `properties` (from the settings dialog or a template). Missing fields
 * take the defaults; `null` when a colour is not valid.
 */
export function drawingWithProperties(
  drawing: Drawing,
  properties: JsonValue
): Drawing | null {
  const shape = decodeDrawingShape(drawing.tool, drawing.points, properties);
  return shape === null ? null : { ...drawingBaseOf(drawing), ...shape };
}

/** The drawing's text content ("" when its tool has none or it is empty). */
export function drawingTextContent(drawing: DrawingShape): string {
  switch (drawing.tool) {
    case "trendLine":
    case "ray":
    case "infoLine":
    case "extendedLine":
    case "trendAngle":
    case "arrow":
    case "horizontalLine":
    case "horizontalRay":
    case "verticalLine":
    case "crossLine":
    case "sector":
    case "arrowMarker":
    case "arrowMarkUp":
    case "arrowMarkDown":
    case "rectangle":
    case "circle":
    case "rotatedRectangle":
    case "ellipse":
    case "triangle":
    case "arc":
    case "curve":
    case "doubleCurve":
    case "textNote":
    case "note":
    case "pin":
    case "comment":
    case "priceLabel":
    case "signpost":
    case "flagMark":
    case "priceNote":
    case "callout":
      return drawing.properties.text.content;
    case "parallelChannel":
    case "flatTopBottom":
    case "disjointChannel":
      return drawing.properties.label.content;
    case "priceRange":
    case "dateRange":
    case "dateAndPriceRange":
      return drawing.properties.customText.content;
    case "regressionTrend":
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork":
    case "fibRetracement":
    case "fibTimeZone":
    case "fibSpeedResistanceFan":
    case "fibCircles":
    case "fibSpiral":
    case "fibSpeedResistanceArcs":
    case "trendBasedFibExtension":
    case "fibChannel":
    case "trendBasedFibTime":
    case "fibWedge":
    case "pitchfan":
    case "gannBox":
    case "gannSquareFixed":
    case "gannSquare":
    case "gannFan":
    case "abcdPattern":
    case "trianglePattern":
    case "xabcdPattern":
    case "cypherPattern":
    case "headAndShoulders":
    case "threeDrives":
    case "elliottCorrection":
    case "elliottDoubleCombo":
    case "elliottImpulse":
    case "elliottTriangle":
    case "elliottTripleCombo":
    case "cyclicLines":
    case "timeCycles":
    case "sineLine":
    case "longPosition":
    case "shortPosition":
    case "positionForecast":
    case "barsPattern":
    case "ghostFeed":
    case "anchoredVwap":
    case "fixedRangeVolumeProfile":
    case "anchoredVolumeProfile":
    case "brush":
    case "highlighter":
    case "path":
    case "polyline":
    case "table":
    case "image":
    case "emoji":
    case "icon":
      return "";
    default:
      return assertNever(drawing);
  }
}

/** Whether a stored drawing has the content its tool needs (a text, a glyph). */
export function drawingHasContent(shape: DrawingShape): boolean {
  switch (shape.tool) {
    case "textNote":
      return shape.properties.text.content.trim() !== "";
    case "emoji":
    case "icon":
      return shape.properties.glyph !== "";
    default:
      return true;
  }
}

function decodePane(value: JsonValue | undefined): DrawingPane | null {
  if (value === undefined) {
    return { kind: "candle" };
  }
  const item = jsonObject(value);
  const indicatorId = item?.["indicatorId"];
  switch (item?.["kind"]) {
    case "candle":
      return { kind: "candle" };
    case "indicator":
      return typeof indicatorId === "string" && indicatorId !== ""
        ? { kind: "indicator", indicatorId }
        : null;
    default:
      return null;
  }
}

function decodeSync(value: JsonValue | undefined): DrawingSync | null {
  if (value === undefined) {
    return { kind: "global" };
  }
  const item = jsonObject(value);
  const layoutId = item?.["layoutId"];
  const chartId = item?.["chartId"];
  switch (item?.["kind"]) {
    case "global":
      return { kind: "global" };
    case "layout":
      return typeof layoutId === "string" && layoutId !== ""
        ? { kind: "layout", layoutId }
        : null;
    case "chart":
      return typeof chartId === "string" && chartId !== ""
        ? { kind: "chart", chartId }
        : null;
    default:
      return null;
  }
}

/** The stored group; `undefined` when the stored value is not a valid one. */
function decodeGroup(
  value: JsonValue | undefined
): DrawingGroup | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  const item = jsonObject(value);
  const id = item?.["id"];
  const name = item?.["name"];
  return typeof id === "string" && id !== "" && typeof name === "string"
    ? { id, name }
    : undefined;
}

/** Stored points: finite timestamps and prices; `null` when any is not. */
function decodePoints(
  value: JsonValue | undefined
): ChartDrawingPoint[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const points: Partial<ChartDrawingPoint>[] = [];
  for (const point of value) {
    const fields = jsonObject(point);
    if (fields === null) {
      return null;
    }
    points.push({
      timestamp: finiteNumber(fields["timestamp"]) ?? undefined,
      value: finiteNumber(fields["value"]) ?? undefined,
    });
  }
  return completeDrawingPoints(points);
}

/**
 * One stored drawing (document version 2), or `null` when it is not valid and is dropped: no
 * id, an unknown tool, points that do not fit the tool, no properties, a colour, pane, sync
 * or group that is not valid, or a text tool without text. Missing optional fields take
 * their defaults; `zIndex` defaults to the drawing's place in the list.
 */
export function decodeStoredDrawing(
  value: JsonValue,
  listIndex: number
): Drawing | null {
  const item = jsonObject(value);
  if (item === null) {
    return null;
  }
  const id = item["id"];
  const tool = drawingToolNamed(item["tool"]);
  const locked = item["locked"];
  const updatedAt = finiteNumber(item["updatedAt"]);
  const points = decodePoints(item["points"]);
  const properties = jsonObject(item["properties"]);
  const pane = decodePane(item["pane"]);
  const sync = decodeSync(item["sync"]);
  const group = decodeGroup(item["group"]);
  if (
    typeof id !== "string" ||
    id === "" ||
    tool === undefined ||
    typeof locked !== "boolean" ||
    updatedAt === null ||
    points === null ||
    properties === null ||
    pane === null ||
    sync === null ||
    group === undefined
  ) {
    return null;
  }

  const shape = decodeDrawingShape(tool, points, properties);
  if (shape === null || !drawingHasContent(shape)) {
    return null;
  }
  return {
    id,
    pane,
    locked,
    hidden: jsonFlag(item, "hidden", false),
    zIndex: jsonAmount(item, "zIndex", ANY_NUMBER, listIndex),
    group,
    sync,
    visibility: decodeIntervalVisibility(item["visibility"]),
    updatedAt,
    ...shape,
  };
}

// ---------------------------------------------------------------------------------------------
// Drawings saved before (document version 1)
// ---------------------------------------------------------------------------------------------

/** The tools of a version 1 document. */
const LEGACY_TOOLS = [
  "horizontalLine",
  "verticalLine",
  "textNote",
  "trendLine",
  "ray",
  "horizontalRay",
  "rectangle",
  "fibRetracement",
] as const;

type LegacyDrawingBase = { id: string; locked: boolean; updatedAt: number };

/** A drawing of a version 1 document: one of its eight tools, its points and a note's text. */
export type LegacyDrawing =
  | (LegacyDrawingBase & {
      tool: "horizontalLine" | "verticalLine";
      points: DrawingPoints1;
    })
  | (LegacyDrawingBase & {
      tool: "textNote";
      points: DrawingPoints1;
      /** 1–200 characters. */
      text: string;
    })
  | (LegacyDrawingBase & {
      tool:
        | "trendLine"
        | "ray"
        | "horizontalRay"
        | "rectangle"
        | "fibRetracement";
      points: DrawingPoints2;
    });

/** The text a note keeps: one line, trimmed, at most 200 characters. Empty means no text. */
export function normalizeNoteText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_NOTE_LENGTH);
}

/**
 * One drawing of a version 1 document, or `null` when it is not valid and is dropped: no id,
 * another tool, points that do not fit the tool, or a text note without text.
 */
export function decodeLegacyDrawing(value: JsonValue): LegacyDrawing | null {
  const item = jsonObject(value);
  if (item === null) {
    return null;
  }
  const id = item["id"];
  const toolName = item["tool"];
  const tool = LEGACY_TOOLS.find((name) => name === toolName);
  const locked = item["locked"];
  const updatedAt = finiteNumber(item["updatedAt"]);
  const points = decodePoints(item["points"]);
  const text = item["text"];

  if (
    typeof id !== "string" ||
    id === "" ||
    tool === undefined ||
    typeof locked !== "boolean" ||
    updatedAt === null ||
    points === null
  ) {
    return null;
  }

  switch (tool) {
    case "horizontalLine":
    case "verticalLine": {
      const one = points1(points);
      return one === null ? null : { id, locked, updatedAt, tool, points: one };
    }
    case "textNote": {
      const one = points1(points);
      const note = normalizeNoteText(typeof text === "string" ? text : "");
      return one === null || note === ""
        ? null
        : { id, locked, updatedAt, tool, points: one, text: note };
    }
    case "trendLine":
    case "ray":
    case "horizontalRay":
    case "rectangle":
    case "fibRetracement": {
      const two = points2(points);
      return two === null ? null : { id, locked, updatedAt, tool, points: two };
    }
    default:
      return assertNever(tool);
  }
}

/**
 * A drawing saved before (version 1) as a saved drawing that keeps today's look: candle pane,
 * every chart of the symbol, every interval, `zIndex` = its place in the list. A horizontal
 * ray keeps its start; it points right, as TradingView's does.
 */
export function drawingFromLegacy(
  drawing: LegacyDrawing,
  zIndex: number
): Drawing {
  const base = newDrawingBase({
    id: drawing.id,
    zIndex,
    updatedAt: drawing.updatedAt,
    locked: drawing.locked,
  });
  switch (drawing.tool) {
    case "trendLine":
    case "ray":
      return {
        ...base,
        tool: drawing.tool,
        points: drawing.points,
        properties: legacySegmentProperties(drawing.tool),
      };
    case "horizontalLine":
    case "verticalLine":
      return {
        ...base,
        tool: drawing.tool,
        points: drawing.points,
        properties: legacyLevelLineProperties(drawing.tool),
      };
    case "horizontalRay":
      return {
        ...base,
        tool: "horizontalRay",
        points: [drawing.points[0]],
        properties: legacyLevelLineProperties("horizontalRay"),
      };
    case "rectangle":
      return {
        ...base,
        tool: "rectangle",
        points: drawing.points,
        properties: legacyRectangleProperties(),
      };
    case "fibRetracement":
      return {
        ...base,
        tool: "fibRetracement",
        points: drawing.points,
        properties: legacyFibRetracementProperties(),
      };
    case "textNote":
      return {
        ...base,
        tool: "textNote",
        points: drawing.points,
        properties: legacyTextNoteProperties(drawing.text),
      };
    default:
      return assertNever(drawing);
  }
}

// ---------------------------------------------------------------------------------------------
// Stored documents
// ---------------------------------------------------------------------------------------------

/**
 * The drawings of a stored document: version 2, or version 1 (decoded with today's look).
 * Invalid drawings and repeated ids are dropped; missing text, invalid JSON or another
 * version gives none.
 */
export function decodeDrawingsDocument(text: string | null): Drawing[] {
  if (text === null) {
    return [];
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const document = jsonObject(parsed);
  const version = document?.["schemaVersion"];
  const drawings = document?.["drawings"];
  if (
    (version !== DRAWINGS_SCHEMA_VERSION &&
      version !== LEGACY_DRAWINGS_SCHEMA_VERSION) ||
    !Array.isArray(drawings)
  ) {
    return [];
  }

  const decoded: Drawing[] = [];
  const ids = new Set<string>();
  drawings.forEach((value, index) => {
    let drawing: Drawing | null;
    if (version === DRAWINGS_SCHEMA_VERSION) {
      drawing = decodeStoredDrawing(value, index);
    } else {
      const legacy = decodeLegacyDrawing(value);
      drawing = legacy === null ? null : drawingFromLegacy(legacy, index);
    }
    if (drawing !== null && !ids.has(drawing.id)) {
      ids.add(drawing.id);
      decoded.push(drawing);
    }
  });
  return decoded;
}

export function encodeDrawingsDocument(drawings: readonly Drawing[]): string {
  return JSON.stringify({ schemaVersion: DRAWINGS_SCHEMA_VERSION, drawings });
}

// ---------------------------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------------------------

/** How a drawing overlay looks and behaves on this chart. */
export type DrawingOverlayOptions = {
  mode: DrawingMagnet;
  visible: boolean;
  styles: DeepPartial<OverlayStyle>;
  callbacks: DrawingOverlayCallbacks;
};

/** `createOverlay` options of a new drawing of `tool`: no points, so the user draws it. */
export function newDrawingOverlayCreate(
  id: string,
  tool: DrawingTool,
  { mode, styles, callbacks }: DrawingOverlayOptions
): DrawingOverlayCreate {
  return {
    id,
    name: DRAWING_TOOL_DEFINITIONS[tool].overlay,
    groupId: DRAWINGS_GROUP_ID,
    paneId: DRAWINGS_PANE_ID,
    mode,
    modeSensitivity: DRAWING_MAGNET_SENSITIVITY,
    lock: false,
    visible: true,
    styles,
    ...callbacks,
  };
}

/** `extendData` of a saved drawing's overlay: its text and its properties. */
export function drawingOverlayData(
  drawing: Drawing
): DrawingOverlayData<DrawingProperties> {
  return { text: drawingTextContent(drawing), properties: drawing.properties };
}

/** Options of a saved drawing's overlay on the pane `paneId` (its `DrawingPane` resolved). */
export type SavedDrawingOverlayOptions = DrawingOverlayOptions & {
  paneId: string;
};

/**
 * `createOverlay` options of a saved drawing: its tool's template, timestamps and prices, its
 * visual order and its data (text and properties). A hidden drawing is created hidden.
 */
export function savedDrawingOverlayCreate(
  drawing: Drawing,
  { mode, visible, styles, callbacks, paneId }: SavedDrawingOverlayOptions
): DrawingOverlayCreate {
  return {
    id: drawing.id,
    name: DRAWING_TOOL_DEFINITIONS[drawing.tool].overlay,
    groupId: DRAWINGS_GROUP_ID,
    paneId,
    mode,
    modeSensitivity: DRAWING_MAGNET_SENSITIVITY,
    lock: drawing.locked,
    visible: visible && !drawing.hidden,
    zLevel: drawing.zIndex,
    points: drawing.points.map(({ timestamp, value }) => ({
      timestamp,
      value,
    })),
    extendData: drawingOverlayData(drawing),
    styles,
    ...callbacks,
  };
}

/** `overrideOverlay` options that bring a saved drawing's overlay to `drawing`. */
export function savedDrawingOverlayUpdate(
  drawing: Drawing,
  visible: boolean
): Partial<DrawingOverlayCreate> {
  return {
    id: drawing.id,
    lock: drawing.locked,
    visible: visible && !drawing.hidden,
    zLevel: drawing.zIndex,
    points: drawing.points.map(({ timestamp, value }) => ({
      timestamp,
      value,
    })),
    extendData: drawingOverlayData(drawing),
  };
}
