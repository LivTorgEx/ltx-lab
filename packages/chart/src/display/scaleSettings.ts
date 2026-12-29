import {
  CHART_DATE_FORMATS,
  type ChartSettingsScale,
  type ChartSettingsTimeScale,
} from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import {
  jsonChild,
  jsonChoice,
  jsonFlag,
  jsonNumber,
} from "../utils/jsonFields";

/** Price axis defaults: today's right axis with its last-price label and line. */
export const DEFAULT_SCALE: ChartSettingsScale = {
  auto: true,
  lockRatio: null,
  mainSeriesOnly: false,
  invert: false,
  position: "right",
  plusButton: true,
  visible: true,
  noOverlap: true,
  labels: {
    symbolName: false,
    lastPrice: true,
    prevDayClose: false,
    highLow: false,
    bidAsk: false,
    indicatorNames: false,
    indicatorValues: true,
    countdown: true,
  },
  lines: {
    price: true,
    prevDayClose: false,
    highLow: false,
    bidAsk: false,
  },
};

/** Time axis defaults: the runtime zone, today's labels. */
export const DEFAULT_TIME_SCALE: ChartSettingsTimeScale = {
  timezone: "",
  sessionBreaks: false,
  dateFormat: "dd MMM 'yy",
  hours: "24",
  dayOfWeek: true,
};

const LOCK_RATIO = {
  min: Number.MIN_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
} as const;

export function decodeScale(value: JsonValue | undefined): ChartSettingsScale {
  const item = jsonObject(value);
  const labels = jsonChild(item, "labels");
  const lines = jsonChild(item, "lines");
  const d = DEFAULT_SCALE;
  return {
    auto: jsonFlag(item, "auto", d.auto),
    lockRatio: jsonNumber(item, "lockRatio", LOCK_RATIO),
    mainSeriesOnly: jsonFlag(item, "mainSeriesOnly", d.mainSeriesOnly),
    invert: jsonFlag(item, "invert", d.invert),
    position: jsonChoice(["right", "left"], item, "position", d.position),
    plusButton: jsonFlag(item, "plusButton", d.plusButton),
    visible: jsonFlag(item, "visible", d.visible),
    noOverlap: jsonFlag(item, "noOverlap", d.noOverlap),
    labels: {
      symbolName: jsonFlag(labels, "symbolName", d.labels.symbolName),
      lastPrice: jsonFlag(labels, "lastPrice", d.labels.lastPrice),
      prevDayClose: jsonFlag(labels, "prevDayClose", d.labels.prevDayClose),
      highLow: jsonFlag(labels, "highLow", d.labels.highLow),
      bidAsk: jsonFlag(labels, "bidAsk", d.labels.bidAsk),
      indicatorNames: jsonFlag(
        labels,
        "indicatorNames",
        d.labels.indicatorNames
      ),
      indicatorValues: jsonFlag(
        labels,
        "indicatorValues",
        d.labels.indicatorValues
      ),
      countdown: jsonFlag(labels, "countdown", d.labels.countdown),
    },
    lines: {
      price: jsonFlag(lines, "price", d.lines.price),
      prevDayClose: jsonFlag(lines, "prevDayClose", d.lines.prevDayClose),
      highLow: jsonFlag(lines, "highLow", d.lines.highLow),
      bidAsk: jsonFlag(lines, "bidAsk", d.lines.bidAsk),
    },
  };
}

/** Whether the runtime knows `zone` as an IANA time zone. */
export function isKnownTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function decodeTimeScale(
  value: JsonValue | undefined
): ChartSettingsTimeScale {
  const item = jsonObject(value);
  const d = DEFAULT_TIME_SCALE;
  const timezone = item?.["timezone"];
  return {
    timezone:
      typeof timezone === "string" &&
      (timezone === "" || isKnownTimeZone(timezone))
        ? timezone
        : d.timezone,
    sessionBreaks: jsonFlag(item, "sessionBreaks", d.sessionBreaks),
    dateFormat: jsonChoice(
      CHART_DATE_FORMATS,
      item,
      "dateFormat",
      d.dateFormat
    ),
    hours: jsonChoice(["24", "12"], item, "hours", d.hours),
    dayOfWeek: jsonFlag(item, "dayOfWeek", d.dayOfWeek),
  };
}
