import type { KLineData } from "klinecharts";

import type { QuickSearchCommand } from "../components/QuickSearchDialog";
import { bucketShift } from "../data/aggregateBars";
import type { DrawingSummary } from "../drawings/drawingController";
import { drawingTextContent } from "../drawings/serialize";
import type {
  DrawingField,
  DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type { Drawing } from "../drawings/types";
import { realBarCount } from "../forecast/forecastData";
import { agentTime, agentTimeMs } from "./chartCommandResult";
import type {
  ChartAgentBar,
  ChartAgentClosedBar,
  ChartAgentDrawing,
  ChartAgentDrawingDetail,
  ChartBarRange,
  ChartCommandInfo,
  DrawingFieldInfo,
  DrawingFieldTab,
} from "./chartCommandTypes";

/** The drawings as the state lists them (top of the visual order first, as the session does). */
export function agentDrawingSummaries(
  summaries: readonly DrawingSummary[]
): ChartAgentDrawing[] {
  return summaries.map(
    ({ id, tool, label, pane, hidden, locked, selected }) => ({
      id,
      tool,
      label,
      pane,
      hidden,
      locked,
      selected,
    })
  );
}

function assertNever(value: never): never {
  throw new Error(`Unexpected drawing ${JSON.stringify(value)}`);
}

/** A drawing's line and its Fibonacci log-scale option, where its tool has them. */
function drawingLook(
  drawing: Drawing
): Pick<ChartAgentDrawingDetail, "stroke" | "fibLog"> {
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
    case "parallelChannel":
    case "flatTopBottom":
    case "disjointChannel":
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
    case "sector":
    case "priceRange":
    case "dateRange":
    case "dateAndPriceRange":
    case "brush":
    case "highlighter":
    case "rectangle":
    case "circle":
    case "rotatedRectangle":
    case "ellipse":
    case "triangle":
    case "arc":
    case "curve":
    case "doubleCurve":
    case "path":
    case "polyline":
      return { stroke: drawing.properties.stroke, fibLog: null };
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
      return {
        stroke: null,
        fibLog: drawing.properties.fibLevelsBasedOnLogScale,
      };
    case "regressionTrend":
    case "pitchfork":
    case "schiffPitchfork":
    case "modifiedSchiffPitchfork":
    case "insidePitchfork":
    case "gannBox":
    case "gannSquareFixed":
    case "gannSquare":
    case "gannFan":
    case "barsPattern":
    case "ghostFeed":
    case "anchoredVwap":
    case "fixedRangeVolumeProfile":
    case "anchoredVolumeProfile":
    case "arrowMarker":
    case "arrowMarkUp":
    case "arrowMarkDown":
    case "textNote":
    case "note":
    case "pin":
    case "comment":
    case "priceLabel":
    case "signpost":
    case "flagMark":
    case "priceNote":
    case "callout":
    case "table":
    case "image":
    case "emoji":
    case "icon":
      return { stroke: null, fibLog: null };
    default:
      return assertNever(drawing);
  }
}

/** A stored drawing's points (ISO times), text and look, as `drawingDetails` lists it. */
export function agentDrawingDetail(drawing: Drawing): ChartAgentDrawingDetail {
  const text = drawingTextContent(drawing);
  return {
    id: drawing.id,
    tool: drawing.tool,
    points: drawing.points.map(({ timestamp, value }) => ({
      time: agentTime(timestamp),
      price: value,
    })),
    text: text === "" ? null : text,
    ...drawingLook(drawing),
  };
}

/** A range bound in ms: `open` when absent, `invalid` when it is not a date. */
function boundMs(bound: string | null): number | "open" | "invalid" {
  if (bound === null) {
    return "open";
  }
  return agentTimeMs(bound) ?? "invalid";
}

/**
 * Whether a bar opening at `timestamp` (ms) is in `range`: from `range.from` to `range.to`
 * inclusive, open-ended where a bound is absent (`null`: every bar). A bound that is not a date
 * matches no bar, so a bad bound never reads the whole list.
 */
export function barRangeTest(
  range: ChartBarRange | null
): (timestamp: number) => boolean {
  const from = range === null ? "open" : boundMs(range.from);
  const to = range === null ? "open" : boundMs(range.to);
  if (from === "invalid" || to === "invalid") {
    return () => false;
  }
  return (timestamp) =>
    (from === "open" || timestamp >= from) &&
    (to === "open" || timestamp <= to);
}

/**
 * The chart's bars opening from `range.from` to `range.to` (`barRangeTest`); the Simulation's
 * forecast candles come with `forecast: true`.
 */
export function agentBars(
  list: readonly KLineData[],
  range: ChartBarRange | null
): ChartAgentBar[] {
  const inRange = barRangeTest(range);
  return list
    .filter(({ timestamp }) => inRange(timestamp))
    .map((bar) => ({
      time: agentTime(bar.timestamp),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume ?? null,
      forecast: bar.forecast === true,
    }));
}

/**
 * The newest real bar of `list` that has closed at `now`: its open plus one interval of
 * `timeframe` seconds is not after `now`. A month interval ends with its calendar month, as the
 * chart's bars loader counts it. `null` without one.
 */
export function agentLastClosed(
  list: readonly KLineData[],
  timeframe: number,
  now: number
): ChartAgentClosedBar | null {
  for (let index = realBarCount(list) - 1; index >= 0; index -= 1) {
    const bar = list[index];
    if (bar !== undefined && bucketShift(bar.timestamp, timeframe, 1) <= now) {
      return {
        time: agentTime(bar.timestamp),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      };
    }
  }
  return null;
}

/** The first and last real bar in view (`getVisibleRange`), or `null` without one. */
export function agentVisibleRange(
  list: readonly KLineData[],
  range: { from: number; to: number }
): { from: string; to: string } | null {
  const last = Math.min(range.to, realBarCount(list)) - 1;
  const first = list[Math.max(0, range.from)];
  const end = list[last];
  return first === undefined || end === undefined || last < range.from
    ? null
    : { from: agentTime(first.timestamp), to: agentTime(end.timestamp) };
}

function fieldInfo(
  tab: DrawingFieldTab,
  field: DrawingField
): DrawingFieldInfo {
  const info: DrawingFieldInfo = {
    tab,
    path: field.path,
    label: field.label,
    kind: field.kind,
  };
  switch (field.kind) {
    case "choice":
    case "group_choice":
    case "tool":
      return { ...info, options: field.options.map(({ value }) => value) };
    case "number":
      return {
        ...info,
        ...(field.min === undefined ? {} : { min: field.min }),
        ...(field.max === undefined ? {} : { max: field.max }),
      };
    case "opacity":
      return { ...info, min: 0, max: 1 };
    case "point_price":
      return { ...info, point: field.point };
    default:
      return info;
  }
}

/** The fields of a tool's Settings dialog, tab by tab (none without a field table). */
export function agentToolFields(
  table: DrawingFieldTable | null
): DrawingFieldInfo[] {
  if (table === null) {
    return [];
  }
  return [
    ...table.inputs.map((field) => fieldInfo("inputs", field)),
    ...table.style.map((field) => fieldInfo("style", field)),
    ...table.text.map((field) => fieldInfo("text", field)),
  ];
}

/** Quick search's rows as the surface lists them. */
export function agentCommandInfos(
  rows: readonly QuickSearchCommand[]
): ChartCommandInfo[] {
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    group: row.group,
    check: row.check?.checked ?? null,
    disabled: row.disabled === true,
  }));
}
