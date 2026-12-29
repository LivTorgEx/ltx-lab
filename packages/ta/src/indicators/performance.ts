/** A daily close: the bar open time (ms, UTC) and its close. */
export type DailyClose = { time: number; close: number };

/** The change over one period of TradingView's Performance table. */
export type PerformanceChange = {
  period: string;
  /** Percent change from the close at `since` to the newest close. */
  change: number | undefined;
  /** Open time of the daily bar the change is measured from. */
  since: number | undefined;
};

/** TradingView's default "Timeframe list" of the Performance built-in. */
export const PERFORMANCE_PERIODS: readonly string[] = [
  "1W",
  "1M",
  "3M",
  "6M",
  "12M",
  "YTD",
  "5Y",
];

const DAY = 86_400_000;

function multiplier(period: string): number {
  const value = Number.parseInt(period.slice(0, -1), 10);
  return Number.isFinite(value) ? value : 1;
}

/**
 * `periodToTimestamp` of TradingView's ValueAtTime library: the time
 * `period` (nY, nM, nW, nD or YTD) before `reference` (ms, UTC). Years and
 * months keep the day and time of day; YTD is 1 January.
 */
export function performancePeriodStart(
  period: string,
  reference: number
): number | undefined {
  const date = new Date(reference);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  if (period === "YTD") {
    return Date.UTC(year, 0, 1);
  }
  if (period.endsWith("Y")) {
    return Date.UTC(year - multiplier(period), month - 1, day, hour, minute);
  }
  if (period.endsWith("M")) {
    const totalMonths = year * 12 + month - multiplier(period);
    let pastYear = Math.trunc(totalMonths / 12);
    let pastMonth = totalMonths % 12;
    if (pastMonth === 0) {
      pastYear -= 1;
      pastMonth = 12;
    }
    return Date.UTC(pastYear, pastMonth - 1, day, hour, minute);
  }
  if (period.endsWith("W")) {
    return reference - multiplier(period) * 7 * DAY;
  }
  if (period.endsWith("D")) {
    return reference - multiplier(period) * DAY;
  }
  return undefined;
}

/**
 * `array.binary_search_leftmost`: the first index holding `value`, else the
 * index of the last element below it (−1 when every element is above it).
 */
function binarySearchLeftmost(times: readonly number[], value: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((times[middle] ?? Number.POSITIVE_INFINITY) < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return times[low] === value ? low : low - 1;
}

/**
 * The Performance table row of one symbol: for each period, the percent
 * change from the daily close found at the period's start (the library's
 * leftmost binary search; an index of −1 reads the newest close, as Pine's
 * negative array index does) to the newest daily close. `reference` is
 * the chart's last bar time.
 */
export function performanceChanges(
  closes: readonly DailyClose[],
  periods: readonly string[],
  reference: number
): PerformanceChange[] {
  const times = closes.map((bar) => bar.time);
  const current = closes[closes.length - 1]?.close;
  return periods.map((period) => {
    const start = performancePeriodStart(period, reference);
    if (start === undefined || current === undefined) {
      return { period, change: undefined, since: undefined };
    }
    const found = binarySearchLeftmost(times, start);
    const at = closes[found >= 0 ? found : closes.length + found];
    if (at === undefined) {
      return { period, change: undefined, since: undefined };
    }
    const change = ((current - at.close) / at.close) * 100;
    return {
      period,
      change: Number.isFinite(change) ? change : undefined,
      since: at.time,
    };
  });
}
