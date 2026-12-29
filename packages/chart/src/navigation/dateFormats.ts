import type { Chart, FormatDate, FormatDateType } from "klinecharts";

import type {
  ChartDateFormat,
  ChartSettingsTimeScale,
} from "../types/client/chart";
import { dateTimeFromParts, type ZonedDateTime } from "./timeZones";

/** The date and time keys of Settings → Scales and lines that the labels follow. */
export type ChartLabelFormat = Pick<
  ChartSettingsTimeScale,
  "dateFormat" | "hours" | "dayOfWeek"
>;

type CalendarDate = Pick<ZonedDateTime, "year" | "month" | "day">;

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const WEEKDAY_NAMES = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

/** The short month name of `month` (1 to 12): "Dec". */
export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? "";
}

/** The short day name of `weekday` (0 = Sunday): "Wed". */
export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday] ?? "";
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function shortYear(year: number): string {
  return twoDigits(year % 100);
}

/** TradingView's date formats (Settings → Scales and lines → Date format), one writer each. */
export const CHART_DATE_FORMATTERS: Readonly<
  Record<ChartDateFormat, (date: CalendarDate) => string>
> = {
  "dd MMM 'yy": ({ year, month, day }) =>
    `${twoDigits(day)} ${monthName(month)} '${shortYear(year)}`,
  "MMM dd, yyyy": ({ year, month, day }) =>
    `${monthName(month)} ${twoDigits(day)}, ${year}`,
  "MMM dd": ({ month, day }) => `${monthName(month)} ${twoDigits(day)}`,
  "yyyy-MM-dd": ({ year, month, day }) =>
    `${year}-${twoDigits(month)}-${twoDigits(day)}`,
  "yy-MM-dd": ({ year, month, day }) =>
    `${shortYear(year)}-${twoDigits(month)}-${twoDigits(day)}`,
  "yy/MM/dd": ({ year, month, day }) =>
    `${shortYear(year)}/${twoDigits(month)}/${twoDigits(day)}`,
  "yyyy/MM/dd": ({ year, month, day }) =>
    `${year}/${twoDigits(month)}/${twoDigits(day)}`,
  "dd-MM-yyyy": ({ year, month, day }) =>
    `${twoDigits(day)}-${twoDigits(month)}-${year}`,
  "dd-MM-yy": ({ year, month, day }) =>
    `${twoDigits(day)}-${twoDigits(month)}-${shortYear(year)}`,
  "dd/MM/yy": ({ year, month, day }) =>
    `${twoDigits(day)}/${twoDigits(month)}/${shortYear(year)}`,
  "dd/MM/yyyy": ({ year, month, day }) =>
    `${twoDigits(day)}/${twoDigits(month)}/${year}`,
  "MM/dd/yy": ({ year, month, day }) =>
    `${twoDigits(month)}/${twoDigits(day)}/${shortYear(year)}`,
  "MM/dd/yyyy": ({ year, month, day }) =>
    `${twoDigits(month)}/${twoDigits(day)}/${year}`,
};

/** A time of day: "14:05" with 24 hours, "2:05 PM" with 12; seconds when asked. */
export function formatChartTime(
  time: Pick<ZonedDateTime, "hour" | "minute" | "second">,
  hours: ChartSettingsTimeScale["hours"],
  withSeconds: boolean
): string {
  const rest = withSeconds
    ? `${twoDigits(time.minute)}:${twoDigits(time.second)}`
    : twoDigits(time.minute);
  if (hours === "24") {
    return `${twoDigits(time.hour)}:${rest}`;
  }
  const hour = time.hour % 12 === 0 ? 12 : time.hour % 12;
  return `${hour}:${rest} ${time.hour < 12 ? "AM" : "PM"}`;
}

/** A date in `format`, after its day name ("Wed 23 Dec '26") when `dayOfWeek` is on. */
export function formatChartDate(
  date: ZonedDateTime,
  { dateFormat, dayOfWeek }: Pick<ChartLabelFormat, "dateFormat" | "dayOfWeek">
): string {
  const text = CHART_DATE_FORMATTERS[dateFormat](date);
  return dayOfWeek ? `${weekdayName(date.weekday)} ${text}` : text;
}

/**
 * The text of a klinecharts date label. `template` is the library's choice for the label
 * ("YYYY" a year tick, "YYYY-MM" a month tick, "MM-DD" a day tick, "HH:mm" a time tick; a
 * period's own template for the crosshair and the tooltip).
 * - Time axis ticks: the year, the month name, the day number or the time, as TradingView.
 * - Crosshair and tooltip: the date in the chosen format (with the day name when "Day of week
 *   on labels" is on) and, on intraday bars, the time.
 */
export function formatChartTimestamp(
  date: ZonedDateTime,
  template: string,
  type: FormatDateType,
  format: ChartLabelFormat
): string {
  const hasTime = template.includes("HH");
  const withSeconds = template.includes("ss");
  if (template === "YYYY") {
    return String(date.year);
  }
  if (template === "YYYY-MM") {
    return type === "xAxis"
      ? monthName(date.month)
      : `${monthName(date.month)} '${shortYear(date.year)}`;
  }
  if (type === "xAxis") {
    if (hasTime) {
      return formatChartTime(date, format.hours, withSeconds);
    }
    if (template === "MM-DD") {
      return String(date.day);
    }
    return CHART_DATE_FORMATTERS[format.dateFormat](date);
  }
  const text = formatChartDate(date, format);
  return hasTime
    ? `${text}  ${formatChartTime(date, format.hours, withSeconds)}`
    : text;
}

/**
 * The klinecharts `formatDate` for the Scales settings. It reads the date in the chart's time
 * zone from the library's own `dateTimeFormat`.
 */
export function chartDateFormatter(format: ChartLabelFormat): FormatDate {
  return ({ dateTimeFormat, timestamp, template, type }) =>
    formatChartTimestamp(
      dateTimeFromParts(dateTimeFormat.formatToParts(new Date(timestamp))),
      template,
      type,
      format
    );
}

/**
 * Applies the time scale settings to `chart`: the time zone (`""` is the runtime zone) and the
 * date and time label formats. The chart's single settings effect calls it.
 */
export function applyTimeScaleSettings(
  chart: Pick<Chart, "setTimezone" | "setFormatter">,
  timeScale: ChartSettingsTimeScale
): void {
  chart.setTimezone(timeScale.timezone);
  chart.setFormatter({ formatDate: chartDateFormatter(timeScale) });
}
