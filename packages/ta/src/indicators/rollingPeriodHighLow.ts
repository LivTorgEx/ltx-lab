import type { TimedBar } from "../candle";
import { calendarPeriodStart, type CalendarPeriod } from "./calendarPeriods";
import { RollingWindow } from "./rollingWindow";

export type RollingPeriodHighLowOutput = {
  high: number;
  low: number;
};

/**
 * Rolling-period high/low from the chart's bars: the highest high and
 * lowest low of the current period (UTC calendar periods) and of the
 * `length − 1` completed periods before it. Until `length − 1` periods have
 * completed, the current period alone counts (`ta.highest` is `na` before
 * its window is full).
 */
export class RollingPeriodHighLow {
  private readonly period: CalendarPeriod;
  private readonly highs: RollingWindow | undefined;
  private readonly lows: RollingWindow | undefined;
  private periodStart: number | undefined;
  private currentHigh = Number.NEGATIVE_INFINITY;
  private currentLow = Number.POSITIVE_INFINITY;
  private previousHigh: number | undefined;
  private previousLow: number | undefined;

  constructor(length: number, period: CalendarPeriod) {
    this.period = period;
    const previous = Math.floor(length) - 1;
    this.highs = previous >= 1 ? new RollingWindow(previous) : undefined;
    this.lows = previous >= 1 ? new RollingWindow(previous) : undefined;
  }

  next(bar: TimedBar): RollingPeriodHighLowOutput {
    const start = calendarPeriodStart(bar.timestamp, this.period);
    if (start !== this.periodStart) {
      if (this.periodStart !== undefined && this.highs && this.lows) {
        this.highs.push(this.currentHigh);
        this.lows.push(this.currentLow);
        this.previousHigh = this.highs.highest();
        this.previousLow = this.lows.lowest();
      }
      this.periodStart = start;
      this.currentHigh = bar.high;
      this.currentLow = bar.low;
    } else {
      this.currentHigh = Math.max(this.currentHigh, bar.high);
      this.currentLow = Math.min(this.currentLow, bar.low);
    }
    return {
      high: Math.max(this.currentHigh, this.previousHigh ?? this.currentHigh),
      low: Math.min(this.currentLow, this.previousLow ?? this.currentLow),
    };
  }
}
