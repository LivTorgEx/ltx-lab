import { zonedDateTime, zonedTimeToUtc } from "./timeZones";

/** The date range buttons of the bottom toolbar, in TradingView's order. */
export type DateRangeId =
  | "1D"
  | "5D"
  | "1M"
  | "3M"
  | "6M"
  | "YTD"
  | "1Y"
  | "5Y"
  | "All";

/** How far back a range starts from now, in the chart's time zone. */
export type DateRangeSpan =
  | { kind: "days"; days: number }
  | { kind: "months"; months: number }
  | { kind: "year_to_date" }
  | { kind: "all" };

export type DateRange = {
  id: DateRangeId;
  /** TradingView's tooltip of the button. */
  tooltip: string;
  /** The interval TradingView switches to, in seconds; `null` (All) keeps the largest one. */
  interval: number | null;
  span: DateRangeSpan;
};

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;
const WEEK = 604_800;

/** TradingView's date ranges with their tooltips and intervals. */
export const DATE_RANGES: readonly DateRange[] = [
  {
    id: "1D",
    tooltip: "1 day in 1 minute intervals",
    interval: MINUTE,
    span: { kind: "days", days: 1 },
  },
  {
    id: "5D",
    tooltip: "5 days in 5 minutes intervals",
    interval: 5 * MINUTE,
    span: { kind: "days", days: 5 },
  },
  {
    id: "1M",
    tooltip: "1 month in 30 minutes intervals",
    interval: 30 * MINUTE,
    span: { kind: "months", months: 1 },
  },
  {
    id: "3M",
    tooltip: "3 months in 1 hour intervals",
    interval: HOUR,
    span: { kind: "months", months: 3 },
  },
  {
    id: "6M",
    tooltip: "6 months in 2 hours intervals",
    interval: 2 * HOUR,
    span: { kind: "months", months: 6 },
  },
  {
    id: "YTD",
    tooltip: "Year to day in 1 day intervals",
    interval: DAY,
    span: { kind: "year_to_date" },
  },
  {
    id: "1Y",
    tooltip: "1 year in 1 day intervals",
    interval: DAY,
    span: { kind: "months", months: 12 },
  },
  {
    id: "5Y",
    tooltip: "5 years in 1 week intervals",
    interval: WEEK,
    span: { kind: "months", months: 60 },
  },
  {
    id: "All",
    tooltip: "All data",
    interval: null,
    span: { kind: "all" },
  },
];

/** The reason a date range is off while a Simulation forecast is shown. */
export const SIMULATION_DISABLED_REASON = "Not available in Simulation";

/**
 * The supported timeframe nearest to `wanted` (seconds); a tie goes to the larger one. `null`
 * when nothing is supported.
 */
export function nearestSupportedTimeframe(
  wanted: number,
  supported: readonly number[]
): number | null {
  let best: number | null = null;
  for (const timeframe of supported) {
    const better =
      best === null ||
      Math.abs(timeframe - wanted) < Math.abs(best - wanted) ||
      (Math.abs(timeframe - wanted) === Math.abs(best - wanted) &&
        timeframe > best);
    if (better) {
      best = timeframe;
    }
  }
  return best;
}

/** The interval a range switches to among `supported`: the nearest one, All the largest. */
export function dateRangeInterval(
  range: DateRange,
  supported: readonly number[]
): number | null {
  if (range.interval === null) {
    return supported.length === 0 ? null : Math.max(...supported);
  }
  return nearestSupportedTimeframe(range.interval, supported);
}

export type DateRangeState = {
  range: DateRange;
  /** The interval the button switches to; `null` when none is supported. */
  interval: number | null;
  disabled: boolean;
  /** Why the button is off, when it says so. */
  reason: string | null;
};

export type DateRangeContext = {
  /** The chart's supported timeframes, in seconds. */
  supported: readonly number[];
  /** The timeframe is locked (a backtest replay runs). */
  locked: boolean;
  /** The Simulation's interval rule while a forecast is shown (`forecast.isTimeframeAllowed`). */
  isTimeframeAllowed?: (seconds: number) => boolean;
};

/**
 * Every date range button with its interval and state. A range is off while the timeframe is
 * locked, without a supported interval, and while the Simulation rejects its interval.
 */
export function dateRangeStates({
  supported,
  locked,
  isTimeframeAllowed,
}: DateRangeContext): DateRangeState[] {
  return DATE_RANGES.map((range) => {
    const interval = dateRangeInterval(range, supported);
    const rejected =
      interval !== null &&
      isTimeframeAllowed !== undefined &&
      !isTimeframeAllowed(interval);
    return {
      range,
      interval,
      disabled: locked || interval === null || rejected,
      reason: rejected ? SIMULATION_DISABLED_REASON : null,
    };
  });
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The first time a range shows, for `now` in `zone`: the same wall-clock time N days or months
 * back (the day is clamped to the shorter month), or 1 January 00:00 for Year to day. `null`
 * for All.
 */
export function dateRangeStart(
  span: DateRangeSpan,
  now: number,
  zone: string
): number | null {
  const local = zonedDateTime(now, zone);
  const time = {
    hour: local.hour,
    minute: local.minute,
    second: local.second,
  };
  switch (span.kind) {
    case "days": {
      const date = new Date(
        Date.UTC(local.year, local.month - 1, local.day - span.days)
      );
      return zonedTimeToUtc(
        {
          year: date.getUTCFullYear(),
          month: date.getUTCMonth() + 1,
          day: date.getUTCDate(),
          ...time,
        },
        zone
      );
    }
    case "months": {
      const index = local.year * 12 + (local.month - 1) - span.months;
      const year = Math.floor(index / 12);
      const month = (index % 12) + 1;
      return zonedTimeToUtc(
        {
          year,
          month,
          day: Math.min(local.day, daysInMonth(year, month)),
          ...time,
        },
        zone
      );
    }
    case "year_to_date":
      return zonedTimeToUtc({ year: local.year, month: 1, day: 1 }, zone);
    case "all":
      return null;
    default: {
      const unexpected: never = span;
      throw new Error(`Unexpected date range: ${String(unexpected)}`);
    }
  }
}
