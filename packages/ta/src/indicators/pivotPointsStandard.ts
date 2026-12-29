import type { Candle } from "../candle";
import {
  calendarPeriodEnd,
  calendarPeriodStart,
  type CalendarPeriod,
} from "./calendarPeriods";

/** The pivot types of TradingView's Pivot points standard, in input order. */
export const PIVOT_POINT_TYPES = [
  "traditional",
  "fibonacci",
  "woodie",
  "classic",
  "dm",
  "camarilla",
] as const;

export type PivotPointType = (typeof PIVOT_POINT_TYPES)[number];

/** The "Pivots timeframe" options, in input order. */
export const PIVOT_POINT_TIMEFRAMES = [
  "auto",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
  "biyearly",
  "triyearly",
  "quinquennially",
  "decennially",
] as const;

export type PivotPointTimeframe = (typeof PIVOT_POINT_TIMEFRAMES)[number];

/** Level names in the order of `ta.pivot_point_levels`. */
export const PIVOT_POINT_LEVEL_NAMES = [
  "P",
  "R1",
  "S1",
  "R2",
  "S2",
  "R3",
  "S3",
  "R4",
  "S4",
  "R5",
  "S5",
] as const;

/** Eleven levels (P, R1, S1 … R5, S5); a level the type lacks is `undefined`. */
export type PivotPointLevels = readonly (number | undefined)[];

export type PivotPeriodBar = Pick<Candle, "open" | "high" | "low" | "close">;

const U = undefined;

/**
 * `ta.pivot_point_levels` for one period: the levels of `type` from the
 * previous period's OHLC (`previous`) and, for Woodie, the open of the new
 * period. Formulas from TradingView's Pivot points standard help page.
 */
export function pivotPointLevels(
  type: PivotPointType,
  previous: PivotPeriodBar,
  currentOpen: number
): PivotPointLevels {
  const { open, high, low, close } = previous;
  const range = high - low;
  switch (type) {
    case "traditional": {
      const p = (high + low + close) / 3;
      return [
        p,
        p * 2 - low,
        p * 2 - high,
        p + range,
        p - range,
        p * 2 + (high - 2 * low),
        p * 2 - (2 * high - low),
        p * 3 + (high - 3 * low),
        p * 3 - (3 * high - low),
        p * 4 + (high - 4 * low),
        p * 4 - (4 * high - low),
      ];
    }
    case "fibonacci": {
      const p = (high + low + close) / 3;
      return [
        p,
        p + 0.382 * range,
        p - 0.382 * range,
        p + 0.618 * range,
        p - 0.618 * range,
        p + range,
        p - range,
        U,
        U,
        U,
        U,
      ];
    }
    case "woodie": {
      const p = (high + low + 2 * currentOpen) / 4;
      const r3 = high + 2 * (p - low);
      const s3 = low - 2 * (high - p);
      return [
        p,
        2 * p - low,
        2 * p - high,
        p + range,
        p - range,
        r3,
        s3,
        r3 + range,
        s3 - range,
        U,
        U,
      ];
    }
    case "classic": {
      const p = (high + low + close) / 3;
      return [
        p,
        2 * p - low,
        2 * p - high,
        p + range,
        p - range,
        p + 2 * range,
        p - 2 * range,
        p + 3 * range,
        p - 3 * range,
        U,
        U,
      ];
    }
    case "dm": {
      const x =
        open === close
          ? high + low + 2 * close
          : close > open
            ? 2 * high + low + close
            : 2 * low + high + close;
      return [x / 4, x / 2 - low, x / 2 - high, U, U, U, U, U, U, U, U];
    }
    case "camarilla": {
      const p = (high + low + close) / 3;
      const r5 = (high / low) * close;
      return [
        p,
        close + (1.1 * range) / 12,
        close - (1.1 * range) / 12,
        close + (1.1 * range) / 6,
        close - (1.1 * range) / 6,
        close + (1.1 * range) / 4,
        close - (1.1 * range) / 4,
        close + (1.1 * range) / 2,
        close - (1.1 * range) / 2,
        r5,
        close - (r5 - close),
      ];
    }
  }
}

/** The calendar period, year multiple and nominal length of a pivots timeframe. */
export type PivotPeriod = {
  period: CalendarPeriod;
  years: number;
  /** `timeframe.in_seconds` of the period × the year multiple, in ms. */
  length: number;
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 86_400 * SECOND;
// `timeframe.in_seconds` of 1M, 3M and 12M.
const MONTH = 2_628_003 * SECOND;

/**
 * The period a "Pivots timeframe" resolves to on a chart with bars
 * `interval` ms apart. Auto: 1D on intraday charts up to 15 (minutes, or
 * seconds on a seconds chart), 1W on other intraday charts, 1M on daily
 * charts and 12M above.
 */
export function pivotPointPeriod(
  timeframe: PivotPointTimeframe,
  interval: number
): PivotPeriod {
  const day = { period: "day", years: 1, length: DAY } as const;
  const week = { period: "week", years: 1, length: 7 * DAY } as const;
  const month = { period: "month", years: 1, length: MONTH } as const;
  const year = (years: number): PivotPeriod => ({
    period: "year",
    years,
    length: 12 * MONTH * years,
  });
  switch (timeframe) {
    case "auto": {
      if (interval < DAY) {
        const seconds = interval % MINUTE !== 0;
        const multiplier = seconds ? interval / SECOND : interval / MINUTE;
        return multiplier <= 15 ? day : week;
      }
      return interval < 7 * DAY ? month : year(1);
    }
    case "daily":
      return day;
    case "weekly":
      return week;
    case "monthly":
      return month;
    case "quarterly":
      return { period: "quarter", years: 1, length: 3 * MONTH };
    case "yearly":
      return year(1);
    case "biyearly":
      return year(2);
    case "triyearly":
      return year(3);
    case "quinquennially":
      return year(5);
    case "decennially":
      return year(10);
  }
}

/** One drawn set of pivot levels: from `start` to `end` (ms). */
export type PivotPointSet = {
  start: number;
  end: number;
  levels: PivotPointLevels;
};

export type PivotPointsStandardOptions = {
  type: PivotPointType;
  period: PivotPeriod;
  /** "Number of pivots back". */
  maxSets: number;
  /** Bar interval in ms (the next bar opens `interval` after the last). */
  interval: number;
  /** The last bar has closed (it is not a live, still-changing bar). */
  lastBarClosed: boolean;
};

type TimedOhlc = Pick<Candle, "timestamp" | "open" | "high" | "low" | "close">;

/**
 * Pivot points standard: each pivots period gets the levels of the
 * previous period, drawn from the period's first bar to its nominal end (or
 * to where the next set starts). When the last bar closes a period, the
 * next period's levels are drawn ahead from the period's data so far
 * (except Woodie, which needs the next open). Only the newest `maxSets`
 * sets stay.
 */
export function pivotPointsStandard(
  bars: readonly TimedOhlc[],
  options: PivotPointsStandardOptions
): PivotPointSet[] {
  const { type, period, maxSets } = options;
  const sets: PivotPointSet[] = [];
  const draw = (start: number, levels: PivotPointLevels) => {
    if (levels.every((level) => level === undefined)) {
      return;
    }
    sets.push({ start, end: start + period.length, levels });
    if (sets.length > maxSets) {
      sets.shift();
    }
  };
  const affix = (end: number) => {
    const last = sets[sets.length - 1];
    if (last !== undefined) {
      last.end = end;
    }
  };
  const isAnchor = (time: number) =>
    period.period !== "year" ||
    new Date(time).getUTCFullYear() % period.years === 0;
  let developing: PivotPeriodBar | undefined;
  let fixed: PivotPointLevels | undefined;
  let count = 0;
  let skipNext = false;
  let previousTime: number | undefined;
  const firstTime = bars[0]?.timestamp;
  bars.forEach((bar, index) => {
    const periodStart = calendarPeriodStart(bar.timestamp, period.period);
    const changed =
      previousTime !== undefined &&
      periodStart !== calendarPeriodStart(previousTime, period.period) &&
      isAnchor(bar.timestamp);
    const countBefore = count;
    if (changed && developing !== undefined) {
      fixed = pivotPointLevels(type, developing, bar.open);
      developing = { ...bar };
      count += 1;
    } else {
      developing =
        developing === undefined
          ? { ...bar }
          : {
              open: developing.open,
              high: Math.max(developing.high, bar.high),
              low: Math.min(developing.low, bar.low),
              close: bar.close,
            };
    }
    const isLast = index === bars.length - 1;
    if (isLast && options.lastBarClosed && type !== "woodie") {
      const nextBarOpen = bar.timestamp + options.interval;
      const nextPeriodStart = calendarPeriodEnd(periodStart, period.period);
      if (nextBarOpen >= nextPeriodStart) {
        affix(nextPeriodStart);
        draw(nextPeriodStart, pivotPointLevels(type, developing, bar.close));
        skipNext = true;
      }
    }
    if (count !== countBefore) {
      if (skipNext) {
        skipNext = false;
      } else if (fixed !== undefined) {
        affix(bar.timestamp);
        draw(bar.timestamp, fixed);
      }
    } else {
      const last = sets[sets.length - 1];
      if (
        last !== undefined &&
        previousTime !== undefined &&
        last.end <= previousTime
      ) {
        affix(bar.timestamp);
      }
    }
    if (
      isLast &&
      sets.length === 0 &&
      count > 0 &&
      fixed !== undefined &&
      firstTime !== undefined
    ) {
      draw(firstTime, fixed);
    }
    previousTime = bar.timestamp;
  });
  return sets;
}
