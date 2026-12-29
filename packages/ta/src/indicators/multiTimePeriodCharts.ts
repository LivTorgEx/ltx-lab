import type { Candle } from "../candle";
import { calendarPeriodStart, type CalendarPeriod } from "./calendarPeriods";

/** The box modes of Multi-time period charts, in input order. */
export const MULTI_TIME_PERIOD_CALCULATIONS = [
  "highLow",
  "openClose",
  "ohlc",
  "trueRange",
] as const;

export type MultiTimePeriodCalculation =
  (typeof MULTI_TIME_PERIOD_CALCULATIONS)[number];

/** A higher-timeframe period: a whole number of minutes or a calendar period. */
export type MultiTimePeriod =
  | { kind: "minutes"; minutes: number }
  | { kind: "calendar"; period: CalendarPeriod };

/** One higher-timeframe bar drawn over its chart bars. */
export type MultiTimePeriodBox = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The open–close body (OHLC mode). */
  body: { top: number; bottom: number } | undefined;
  down: boolean;
};

export type MultiTimePeriodOptions = {
  period: MultiTimePeriod;
  calculation: MultiTimePeriodCalculation;
  heikinAshi: boolean;
};

type TimedOhlc = Pick<Candle, "timestamp" | "open" | "high" | "low" | "close">;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 1440 * MINUTE;

/**
 * The automatic higher timeframe for a chart with bars `interval` ms apart:
 * 2 hours on seconds charts, 1 day below a day, 1 week below a week, 1 month
 * below a month, 3 months below 3 months, else 12 months.
 */
export function multiTimePeriodAuto(interval: number): MultiTimePeriod {
  const seconds = interval / SECOND;
  if (interval < DAY) {
    // A seconds chart has bars less than a minute apart or between minutes.
    return interval < MINUTE || interval % MINUTE !== 0
      ? { kind: "minutes", minutes: 120 }
      : { kind: "minutes", minutes: 1440 };
  }
  if (seconds < 604_800) {
    return { kind: "calendar", period: "week" };
  }
  if (seconds < 2_628_003) {
    return { kind: "calendar", period: "month" };
  }
  if (seconds < 7_884_009) {
    return { kind: "calendar", period: "quarter" };
  }
  return { kind: "calendar", period: "year" };
}

/** Start (ms, UTC) of the higher-timeframe period that contains `time`. */
export function multiTimePeriodStart(
  time: number,
  period: MultiTimePeriod
): number {
  switch (period.kind) {
    case "minutes": {
      const length = period.minutes * MINUTE;
      return Math.floor(time / length) * length;
    }
    case "calendar":
      return calendarPeriodStart(time, period.period);
  }
}

type Ohlc = { open: number; high: number; low: number; close: number };

/**
 * Multi-time period charts (TradingView built-in): each higher-timeframe bar
 * built from the chart bars of its period as a box over them (high–low,
 * open–close, both, or the true range against the previous period's
 * close), optionally as Heikin Ashi values. The newest period is drawn as
 * it develops, from its second bar on.
 */
export function multiTimePeriodBoxes(
  bars: readonly TimedOhlc[],
  options: MultiTimePeriodOptions
): MultiTimePeriodBox[] {
  const boxes: MultiTimePeriodBox[] = [];
  let left = 0;
  let current: Ohlc | undefined;
  let previousClose: number | undefined;
  let previousHeikinAshi: Ohlc | undefined;
  let heikinAshi: Ohlc | undefined;
  const shown = (
    bar: Ohlc
  ): { bar: Ohlc; previousClose: number | undefined } => {
    if (!options.heikinAshi) {
      return { bar, previousClose };
    }
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open =
      previousHeikinAshi === undefined
        ? (bar.open + bar.close) / 2
        : (previousHeikinAshi.open + previousHeikinAshi.close) / 2;
    heikinAshi = {
      open,
      high: Math.max(bar.high, open, close),
      low: Math.min(bar.low, open, close),
      close,
    };
    return { bar: heikinAshi, previousClose: previousHeikinAshi?.close };
  };
  const box = (period: Ohlc, right: number): MultiTimePeriodBox => {
    const { bar, previousClose: before } = shown(period);
    const down = bar.close - bar.open < 0;
    const range = (): { top: number; bottom: number } => {
      switch (options.calculation) {
        case "openClose":
          return { top: bar.close, bottom: bar.open };
        case "trueRange":
          return before === undefined
            ? { top: Number.NaN, bottom: Number.NaN }
            : {
                top: Math.max(bar.high, before),
                bottom: Math.min(bar.low, before),
              };
        case "highLow":
        case "ohlc":
          return { top: bar.high, bottom: bar.low };
      }
    };
    return {
      left,
      right,
      ...range(),
      body:
        options.calculation === "ohlc"
          ? { top: bar.open, bottom: bar.close }
          : undefined,
      down,
    };
  };
  bars.forEach((bar, index) => {
    const previous = bars[index - 1];
    const isNew =
      previous === undefined ||
      multiTimePeriodStart(bar.timestamp, options.period) !==
        multiTimePeriodStart(previous.timestamp, options.period);
    if (isNew) {
      if (current !== undefined) {
        const finished = box(current, index - 1);
        if (Number.isFinite(finished.top) && Number.isFinite(finished.bottom)) {
          boxes.push(finished);
        }
        previousHeikinAshi = heikinAshi;
      }
      previousClose = previous?.close;
      left = index;
      current = { ...bar };
    } else if (current !== undefined) {
      current = {
        open: current.open,
        high: Math.max(current.high, bar.high),
        low: Math.min(current.low, bar.low),
        close: bar.close,
      };
    }
  });
  // A period that opens on the last bar is not drawn until a second bar.
  if (current !== undefined && left < bars.length - 1) {
    const developing = box(current, bars.length - 1);
    if (Number.isFinite(developing.top) && Number.isFinite(developing.bottom)) {
      boxes.push(developing);
    }
  }
  return boxes;
}
