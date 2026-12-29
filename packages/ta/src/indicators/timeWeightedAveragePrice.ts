import { calendarPeriodStart, type CalendarPeriod } from "./calendarPeriods";

/**
 * Time-weighted average price: the plain average of the source over the
 * bars of the current anchor period (UTC calendar periods).
 */
export class TimeWeightedAveragePrice {
  private readonly anchor: CalendarPeriod;
  private periodStart: number | undefined;
  private sum = 0;
  private count = 0;

  constructor(anchor: CalendarPeriod) {
    this.anchor = anchor;
  }

  next(timestamp: number, source: number): number {
    const start = calendarPeriodStart(timestamp, this.anchor);
    if (start !== this.periodStart) {
      this.periodStart = start;
      this.sum = 0;
      this.count = 0;
    }
    this.sum += source;
    this.count += 1;
    return this.sum / this.count;
  }
}
