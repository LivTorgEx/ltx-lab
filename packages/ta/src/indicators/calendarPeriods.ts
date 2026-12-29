/** Calendar periods that anchor period-based indicators (UTC), shortest first. */
export const CALENDAR_PERIODS = [
  "day",
  "week",
  "month",
  "quarter",
  "year",
] as const;

export type CalendarPeriod = (typeof CALENDAR_PERIODS)[number];

const DAY_MS = 86_400_000;

/**
 * Start (ms, UTC) of the calendar period that contains `time`. Weeks start
 * on Monday, quarters in January, April, July and October.
 */
export function calendarPeriodStart(
  time: number,
  period: CalendarPeriod
): number {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  switch (period) {
    case "day":
      return Date.UTC(year, month, date.getUTCDate());
    case "week": {
      const dayStart = Date.UTC(year, month, date.getUTCDate());
      const weekday = (date.getUTCDay() + 6) % 7;
      return dayStart - weekday * DAY_MS;
    }
    case "month":
      return Date.UTC(year, month, 1);
    case "quarter":
      return Date.UTC(year, month - (month % 3), 1);
    case "year":
      return Date.UTC(year, 0, 1);
  }
}

/** End (ms, UTC, exclusive) of the calendar period that starts at `start`. */
export function calendarPeriodEnd(
  start: number,
  period: CalendarPeriod
): number {
  const date = new Date(start);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  switch (period) {
    case "day":
      return start + DAY_MS;
    case "week":
      return start + 7 * DAY_MS;
    case "month":
      return Date.UTC(year, month + 1, 1);
    case "quarter":
      return Date.UTC(year, month + 3, 1);
    case "year":
      return Date.UTC(year + 1, 0, 1);
  }
}
