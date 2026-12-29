import type { Candle } from "../candle";
import { calendarPeriodEnd, calendarPeriodStart } from "./calendarPeriods";

/** One year row of the Seasonality heatmap: monthly changes in percent. */
export type SeasonalityYear = {
  year: number;
  /** Index 0 = January; `undefined` where the month has no change. */
  months: (number | undefined)[];
};

/** The statistics of one calendar month over the heatmap's years. */
export type SeasonalityMonthStats = {
  /** Mean change (percent) of the months with a value. */
  average: number | undefined;
  /** Sample standard deviation of those changes. */
  stdev: number | undefined;
  /** Number of months with a value. */
  count: number;
  /** Share of those months with a change ≥ 0, in percent. */
  positive: number | undefined;
};

/** The monthly projection box of one month. */
export type SeasonalityProjection = {
  /** First bar of the month (bar index) and the month's end (ms). */
  index: number;
  end: number;
  /** Close of the bar before the month. */
  base: number;
  /** Expected price: the base moved by the month's historical average. */
  expected: number | undefined;
  stats: SeasonalityMonthStats;
};

export type SeasonalityOutput = {
  years: SeasonalityYear[];
  projections: SeasonalityProjection[];
};

type TimedClose = Pick<Candle, "timestamp" | "close">;

const emptyMonths = (): (number | undefined)[] =>
  Array.from({ length: 12 }, () => undefined);

/** Average, sample deviation, count and positive share of one month column. */
export function seasonalityMonthStats(
  years: readonly SeasonalityYear[],
  month: number
): SeasonalityMonthStats {
  const values: number[] = [];
  for (const row of years) {
    const value = row.months[month];
    if (value !== undefined) {
      values.push(value);
    }
  }
  const count = values.length;
  if (count === 0) {
    return { average: undefined, stdev: undefined, count, positive: undefined };
  }
  const average = values.reduce((sum, value) => sum + value, 0) / count;
  const stdev =
    count < 2
      ? undefined
      : Math.sqrt(
          values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
            (count - 1)
        );
  const positive = (100 * values.filter((value) => value >= 0).length) / count;
  return { average, stdev, count, positive };
}

/**
 * Seasonality (TradingView built-in) from the chart bars: the monthly
 * closes (the last close of each calendar month, UTC) give each completed
 * month's change against the month before, in a row per year from
 * `startYear`. On the first bar of each month, the month's historical
 * average (over the earlier years only) projects the price from the
 * previous bar's close to the month's end.
 */
export function seasonality(
  bars: readonly TimedClose[],
  startYear: number
): SeasonalityOutput {
  const years: SeasonalityYear[] = [];
  const projections: SeasonalityProjection[] = [];
  // Monthly closes so far: [month start, close], the newest still open.
  const monthly: { start: number; close: number }[] = [];
  const record = (index: number) => {
    // Monthly bar `index` sets the change of the month before it.
    const month = monthly[index - 1];
    if (month === undefined) {
      return;
    }
    const date = new Date(month.start);
    const year = date.getUTCFullYear();
    if (year < startYear) {
      return;
    }
    const before = monthly[index - 2];
    const change =
      before === undefined
        ? undefined
        : (100 * (month.close - before.close)) / Math.abs(before.close);
    const previousYear =
      index >= 2 && monthly[index - 2] !== undefined
        ? new Date(monthly[index - 2]?.start ?? 0).getUTCFullYear()
        : undefined;
    let row = years[years.length - 1];
    if (row === undefined || previousYear !== year) {
      row = { year, months: emptyMonths() };
      years.push(row);
    }
    row.months[date.getUTCMonth()] = change;
  };
  bars.forEach((bar, index) => {
    const start = calendarPeriodStart(bar.timestamp, "month");
    const current = monthly[monthly.length - 1];
    if (current !== undefined && current.start === start) {
      current.close = bar.close;
      return;
    }
    monthly.push({ start, close: bar.close });
    record(monthly.length - 1);
    const previous = bars[index - 1];
    if (previous === undefined) {
      return;
    }
    const stats = seasonalityMonthStats(years, new Date(start).getUTCMonth());
    projections.push({
      index,
      end: calendarPeriodEnd(start, "month"),
      base: previous.close,
      expected:
        stats.average === undefined
          ? undefined
          : previous.close + (previous.close * stats.average) / 100,
      stats,
    });
  });
  return { years, projections };
}
