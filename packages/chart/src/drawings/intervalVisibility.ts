import type { IntervalRange, IntervalVisibility } from "../types/client/chart";
import { intervalMonths } from "../data/customIntervals";
import { resolveTimeframeSpan } from "../utils/timeframe";
import {
  DEFAULT_INTERVAL_VISIBILITY,
  INTERVAL_UNIT_LIMITS,
  decodeIntervalVisibility,
} from "./drawingSettings";

/** An interval unit of the Visibility tab with a range of counts. */
export type IntervalUnit = keyof typeof INTERVAL_UNIT_LIMITS;

/**
 * The interval a chart shows, as the Visibility tab sees it: a time interval in seconds (a
 * minute to weeks) or a number of months.
 */
export type VisibilityInterval =
  | { kind: "time"; seconds: number }
  | { kind: "months"; count: number };

/** The unit and count of a time or month interval. */
export type IntervalUnitCount = { unit: IntervalUnit; count: number };

/** Order of the units from the shortest interval to the longest. */
const UNIT_ORDER: readonly IntervalUnit[] = [
  "minutes",
  "hours",
  "days",
  "weeks",
  "months",
];

/** The time unit of each `resolveTimeframeSpan` unit (`utils/timeframe.ts`). */
const TIMEFRAME_UNITS = {
  minute: "minutes",
  hour: "hours",
  day: "days",
  week: "weeks",
} as const;

/** The interval of a chart timeframe (seconds): a number of months, or a time interval. */
export function timeframeVisibilityInterval(
  seconds: number
): VisibilityInterval {
  const months = intervalMonths(seconds);
  return months === null
    ? { kind: "time", seconds }
    : { kind: "months", count: months };
}

/**
 * The unit and count of a time or month interval: a timeframe belongs to the largest unit
 * that divides it exactly (1 h is 1 hour, 90 min is 90 minutes); `null` for a time interval
 * below a minute (the chart has none).
 */
export function intervalUnitCount(
  interval: VisibilityInterval
): IntervalUnitCount | null {
  switch (interval.kind) {
    case "time": {
      const { unit, span } = resolveTimeframeSpan(interval.seconds);
      switch (unit.periodType) {
        case "minute":
        case "hour":
        case "day":
        case "week":
          return { unit: TIMEFRAME_UNITS[unit.periodType], count: span };
        default:
          return null;
      }
    }
    case "months":
      return { unit: "months", count: interval.count };
  }
}

/**
 * Whether a drawing (or an indicator) with `visibility` is drawn on `interval`. A count past
 * the unit's largest count (90 minutes) is in the range when the range reaches that count.
 */
export function visibleOnInterval(
  visibility: IntervalVisibility,
  interval: VisibilityInterval
): boolean {
  const unitCount = intervalUnitCount(interval);
  if (unitCount === null) {
    return true;
  }
  const range = visibility[unitCount.unit];
  const count = Math.min(unitCount.count, INTERVAL_UNIT_LIMITS[unitCount.unit]);
  return range.enabled && count >= range.from && count <= range.to;
}

/** Whether `visibility` draws on every interval. */
export function visibleOnAllIntervals(visibility: IntervalVisibility): boolean {
  const d = DEFAULT_INTERVAL_VISIBILITY;
  const full = (unit: IntervalUnit) => {
    const range = visibility[unit];
    return (
      range.enabled && range.from === d[unit].from && range.to === d[unit].to
    );
  };
  return UNIT_ORDER.every(full);
}

/**
 * The items of the context menu's "Visibility on intervals" (TradingView docs, partly
 * unverified).
 */
export type IntervalVisibilityPreset =
  | "current_and_above"
  | "current_and_below"
  | "current_only"
  | "all";

export const INTERVAL_VISIBILITY_PRESET_LABELS: Readonly<
  Record<IntervalVisibilityPreset, string>
> = {
  current_and_above: "Current interval and above",
  current_and_below: "Current interval and below",
  current_only: "Current interval only",
  all: "All intervals",
};

function range(enabled: boolean, from: number, to: number): IntervalRange {
  return { enabled, from, to };
}

/** The visibility a preset gives on the chart's `current` interval. */
export function intervalVisibilityPreset(
  preset: IntervalVisibilityPreset,
  current: VisibilityInterval
): IntervalVisibility {
  const all = decodeIntervalVisibility(undefined);
  if (preset === "all") {
    return all;
  }
  const none: IntervalVisibility = {
    minutes: { ...all.minutes, enabled: false },
    hours: { ...all.hours, enabled: false },
    days: { ...all.days, enabled: false },
    weeks: { ...all.weeks, enabled: false },
    months: { ...all.months, enabled: false },
  };

  const unitCount = intervalUnitCount(current);
  if (unitCount === null) {
    return all;
  }
  const { unit } = unitCount;
  const limit = INTERVAL_UNIT_LIMITS[unit];
  const count = Math.min(unitCount.count, limit);
  const place = UNIT_ORDER.indexOf(unit);
  const result: IntervalVisibility = { ...none };
  UNIT_ORDER.forEach((other, index) => {
    const full = range(true, 1, INTERVAL_UNIT_LIMITS[other]);
    switch (preset) {
      case "current_only":
        result[other] =
          index === place ? range(true, count, count) : none[other];
        break;
      case "current_and_above":
        result[other] =
          index < place
            ? none[other]
            : index === place
              ? range(true, count, limit)
              : full;
        break;
      case "current_and_below":
        result[other] =
          index > place
            ? none[other]
            : index === place
              ? range(true, 1, count)
              : full;
        break;
    }
  });
  return result;
}
