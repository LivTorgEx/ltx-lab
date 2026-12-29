import type { Candle } from "../candle";
import { calendarPeriodStart, type CalendarPeriod } from "./calendarPeriods";

/** The higher-timeframe pivots of Rob Booker's ghost pivots on one bar. */
export type GhostPivotsRow = {
  /** hlc3 of the 4-hour bar ("8" mark). */
  fourHour: number | undefined;
  /** hlc3 of the daily bar ("d" mark). */
  day: number | undefined;
  /** hlc3 of the weekly bar ("w" mark). */
  week: number | undefined;
  /** hlc3 of the monthly bar ("m" mark). */
  month: number | undefined;
};

type TimedPriceBar = Pick<Candle, "timestamp" | "high" | "low" | "close">;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Bucket = "fourHour" | CalendarPeriod;

function bucketStart(time: number, bucket: Bucket): number {
  return bucket === "fourHour"
    ? Math.floor(time / (4 * HOUR)) * 4 * HOUR
    : calendarPeriodStart(time, bucket);
}

// The longest chart interval a higher-timeframe request can read from.
const LONGEST_INTERVAL: Record<"fourHour" | "day" | "week" | "month", number> =
  {
    fourHour: 4 * HOUR,
    day: DAY,
    week: 7 * DAY,
    month: 31 * DAY,
  };

/**
 * hlc3 of the 4-hour, daily, weekly and monthly bar each chart bar belongs
 * to, as `request.security(…, hlc3, lookahead_on)` gives it: the whole
 * higher-timeframe bar (its last bar so far for the newest one). A timeframe
 * below the chart's (`interval` ms between bars) has no value.
 */
export function ghostPivots(
  bars: readonly TimedPriceBar[],
  interval: number
): GhostPivotsRow[] {
  const series = (bucket: "fourHour" | "day" | "week" | "month") => {
    const values: (number | undefined)[] = bars.map(() => undefined);
    if (interval > LONGEST_INTERVAL[bucket]) {
      return values;
    }
    let from = 0;
    while (from < bars.length) {
      const first = bars[from];
      if (first === undefined) {
        break;
      }
      const start = bucketStart(first.timestamp, bucket);
      let to = from;
      let high = first.high;
      let low = first.low;
      let close = first.close;
      for (
        let bar = bars[to + 1];
        bar !== undefined && bucketStart(bar.timestamp, bucket) === start;
        bar = bars[to + 1]
      ) {
        to += 1;
        high = Math.max(high, bar.high);
        low = Math.min(low, bar.low);
        close = bar.close;
      }
      const hlc3 = (high + low + close) / 3;
      for (let index = from; index <= to; index += 1) {
        values[index] = hlc3;
      }
      from = to + 1;
    }
    return values;
  };
  const fourHour = series("fourHour");
  const day = series("day");
  const week = series("week");
  const month = series("month");
  return bars.map((_, index) => ({
    fourHour: fourHour[index],
    day: day[index],
    week: week[index],
    month: month[index],
  }));
}
