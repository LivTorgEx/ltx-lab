import type {
  ChartDrawingCursor,
  ChartSettingsDrawings,
  IntervalRange,
  IntervalVisibility,
} from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import {
  jsonChild,
  jsonChoice,
  jsonFlag,
  jsonNumber,
  type JsonFields,
} from "../utils/jsonFields";

export const CHART_DRAWING_CURSORS: readonly ChartDrawingCursor[] = [
  "cross",
  "horizontal",
  "vertical",
  "dot",
  "arrow",
  "demonstration",
  "magic",
];

/** Drawing toolbar defaults: everything shown and unlocked, the cross cursor. */
export const DEFAULT_DRAWINGS: ChartSettingsDrawings = {
  visible: true,
  indicatorsVisible: true,
  tradingVisible: true,
  hideOption: "drawings",
  lockDrawings: false,
  lockIndicators: false,
  lockOption: "drawings",
  keepDrawing: false,
  magnetChoice: "weak_magnet",
  snapToIndicators: false,
  alwaysRemoveLocked: false,
  newDrawingSync: "global",
  panelVisible: null,
  compactPanelVisible: null,
  cursor: "cross",
  valuesTooltipOnLongPress: true,
  toolbarOffset: null,
};

/**
 * Whether the left drawing toolbar shows: the choice stored for the chart's width, else shown
 * on wide charts and hidden on compact ones. Wide and compact charts keep separate choices, so
 * turning the panel on and off on a compact chart leaves the wide chart as it was.
 */
export function drawingsPanelVisible(
  drawings: ChartSettingsDrawings,
  compact: boolean
): boolean {
  return compact
    ? (drawings.compactPanelVisible ?? false)
    : (drawings.panelVisible ?? true);
}

/** The drawing settings with the Drawings panel choice for the chart's width (compact or wide). */
export function withDrawingsPanelVisible(
  drawings: ChartSettingsDrawings,
  compact: boolean,
  visible: boolean
): ChartSettingsDrawings {
  return compact
    ? { ...drawings, compactPanelVisible: visible }
    : { ...drawings, panelVisible: visible };
}

/** A stored choice (`true` / `false`); anything else is "not chosen yet" (`null`). */
function chosenFlag(item: JsonFields, key: string): boolean | null {
  const value = item?.[key];
  return typeof value === "boolean" ? value : null;
}

const OFFSET = {
  min: -Number.MAX_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
} as const;

function toolbarOffset(
  value: JsonValue | undefined
): ChartSettingsDrawings["toolbarOffset"] {
  const item = jsonObject(value);
  const x = jsonNumber(item, "x", OFFSET);
  const y = jsonNumber(item, "y", OFFSET);
  return x === null || y === null ? null : { x, y };
}

export function decodeDrawings(
  value: JsonValue | undefined
): ChartSettingsDrawings {
  const item = jsonObject(value);
  const d = DEFAULT_DRAWINGS;
  return {
    visible: jsonFlag(item, "visible", d.visible),
    indicatorsVisible: jsonFlag(item, "indicatorsVisible", d.indicatorsVisible),
    tradingVisible: jsonFlag(item, "tradingVisible", d.tradingVisible),
    hideOption: jsonChoice(
      ["drawings", "indicators", "trading", "all"],
      item,
      "hideOption",
      d.hideOption
    ),
    lockDrawings: jsonFlag(item, "lockDrawings", d.lockDrawings),
    lockIndicators: jsonFlag(item, "lockIndicators", d.lockIndicators),
    lockOption: jsonChoice(
      ["drawings", "indicators", "all"],
      item,
      "lockOption",
      d.lockOption
    ),
    keepDrawing: jsonFlag(item, "keepDrawing", d.keepDrawing),
    magnetChoice: jsonChoice(
      ["weak_magnet", "strong_magnet"],
      item,
      "magnetChoice",
      d.magnetChoice
    ),
    snapToIndicators: jsonFlag(item, "snapToIndicators", d.snapToIndicators),
    alwaysRemoveLocked: jsonFlag(
      item,
      "alwaysRemoveLocked",
      d.alwaysRemoveLocked
    ),
    newDrawingSync: jsonChoice(
      ["chart", "layout", "global"],
      item,
      "newDrawingSync",
      d.newDrawingSync
    ),
    panelVisible: chosenFlag(item, "panelVisible"),
    compactPanelVisible: chosenFlag(item, "compactPanelVisible"),
    cursor: jsonChoice(CHART_DRAWING_CURSORS, item, "cursor", d.cursor),
    valuesTooltipOnLongPress: jsonFlag(
      item,
      "valuesTooltipOnLongPress",
      d.valuesTooltipOnLongPress
    ),
    toolbarOffset: toolbarOffset(item?.["toolbarOffset"]),
  };
}

/** The interval units of the Visibility tab and the counts each unit allows. */
export const INTERVAL_UNIT_LIMITS: Readonly<
  Record<keyof IntervalVisibility, number>
> = {
  minutes: 59,
  hours: 24,
  days: 366,
  weeks: 52,
  months: 12,
};

function fullRange(max: number): IntervalRange {
  return { enabled: true, from: 1, to: max };
}

/** Drawn on every interval. */
export const DEFAULT_INTERVAL_VISIBILITY: IntervalVisibility = {
  minutes: fullRange(INTERVAL_UNIT_LIMITS.minutes),
  hours: fullRange(INTERVAL_UNIT_LIMITS.hours),
  days: fullRange(INTERVAL_UNIT_LIMITS.days),
  weeks: fullRange(INTERVAL_UNIT_LIMITS.weeks),
  months: fullRange(INTERVAL_UNIT_LIMITS.months),
};

function intervalRange(
  item: JsonFields,
  max: number,
  fallback: IntervalRange
): IntervalRange {
  const bounds = { min: 1, max, integer: true };
  const from = jsonNumber(item, "from", bounds);
  const to = jsonNumber(item, "to", bounds);
  return {
    enabled: jsonFlag(item, "enabled", fallback.enabled),
    ...(from === null || to === null || from > to
      ? { from: fallback.from, to: fallback.to }
      : { from, to }),
  };
}

/**
 * A stored Visibility tab value; each unit that is missing or invalid is drawn on every count.
 * The chart has no tick, seconds or range intervals: a stored `ticks`, `seconds` or `ranges`
 * key is ignored.
 */
export function decodeIntervalVisibility(
  value: JsonValue | undefined
): IntervalVisibility {
  const item = jsonObject(value);
  const d = DEFAULT_INTERVAL_VISIBILITY;
  const limits = INTERVAL_UNIT_LIMITS;
  return {
    minutes: intervalRange(
      jsonChild(item, "minutes"),
      limits.minutes,
      d.minutes
    ),
    hours: intervalRange(jsonChild(item, "hours"), limits.hours, d.hours),
    days: intervalRange(jsonChild(item, "days"), limits.days, d.days),
    weeks: intervalRange(jsonChild(item, "weeks"), limits.weeks, d.weeks),
    months: intervalRange(jsonChild(item, "months"), limits.months, d.months),
  };
}
