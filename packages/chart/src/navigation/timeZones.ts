import { isKnownTimeZone } from "../display/scaleSettings";

/** TradingView's first time zone entry, "UTC". */
export const TIME_ZONE_UTC = "Etc/UTC";

/** A city entry of the time zone menu: its IANA zone and the name the menu shows. */
export type TimeZoneCity = { zone: string; city: string };

/**
 * The city entries of TradingView's time zone menu (after "UTC" and "Exchange"), from the
 * charting library's time zone list. The menu sorts them by their current UTC offset, then by
 * name; a zone the runtime does not know is left out.
 */
export const TIME_ZONE_CITIES: readonly TimeZoneCity[] = [
  { zone: "Africa/Cairo", city: "Cairo" },
  { zone: "Africa/Casablanca", city: "Casablanca" },
  { zone: "Africa/Johannesburg", city: "Johannesburg" },
  { zone: "Africa/Lagos", city: "Lagos" },
  { zone: "Africa/Nairobi", city: "Nairobi" },
  { zone: "Africa/Tunis", city: "Tunis" },
  { zone: "America/Anchorage", city: "Anchorage" },
  { zone: "America/Argentina/Buenos_Aires", city: "Buenos Aires" },
  { zone: "America/Bogota", city: "Bogota" },
  { zone: "America/Caracas", city: "Caracas" },
  { zone: "America/Chicago", city: "Chicago" },
  { zone: "America/El_Salvador", city: "San Salvador" },
  { zone: "America/Halifax", city: "Halifax" },
  { zone: "America/Juneau", city: "Juneau" },
  { zone: "America/Lima", city: "Lima" },
  { zone: "America/Los_Angeles", city: "Los Angeles" },
  { zone: "America/Mexico_City", city: "Mexico City" },
  { zone: "America/New_York", city: "New York" },
  { zone: "America/Phoenix", city: "Phoenix" },
  { zone: "America/Santiago", city: "Santiago" },
  { zone: "America/Sao_Paulo", city: "Sao Paulo" },
  { zone: "America/Toronto", city: "Toronto" },
  { zone: "America/Vancouver", city: "Vancouver" },
  { zone: "Asia/Astana", city: "Astana" },
  { zone: "Asia/Ashkhabad", city: "Ashgabat" },
  { zone: "Asia/Bahrain", city: "Bahrain" },
  { zone: "Asia/Bangkok", city: "Bangkok" },
  { zone: "Asia/Chongqing", city: "Chongqing" },
  { zone: "Asia/Colombo", city: "Colombo" },
  { zone: "Asia/Dhaka", city: "Dhaka" },
  { zone: "Asia/Dubai", city: "Dubai" },
  { zone: "Asia/Ho_Chi_Minh", city: "Ho Chi Minh" },
  { zone: "Asia/Hong_Kong", city: "Hong Kong" },
  { zone: "Asia/Jakarta", city: "Jakarta" },
  { zone: "Asia/Jerusalem", city: "Jerusalem" },
  { zone: "Asia/Karachi", city: "Karachi" },
  { zone: "Asia/Kabul", city: "Kabul" },
  { zone: "Asia/Kathmandu", city: "Kathmandu" },
  { zone: "Asia/Kolkata", city: "Kolkata" },
  { zone: "Asia/Kuala_Lumpur", city: "Kuala Lumpur" },
  { zone: "Asia/Kuwait", city: "Kuwait" },
  { zone: "Asia/Manila", city: "Manila" },
  { zone: "Asia/Muscat", city: "Muscat" },
  { zone: "Asia/Nicosia", city: "Nicosia" },
  { zone: "Asia/Qatar", city: "Qatar" },
  { zone: "Asia/Riyadh", city: "Riyadh" },
  { zone: "Asia/Seoul", city: "Seoul" },
  { zone: "Asia/Shanghai", city: "Shanghai" },
  { zone: "Asia/Singapore", city: "Singapore" },
  { zone: "Asia/Taipei", city: "Taipei" },
  { zone: "Asia/Tehran", city: "Tehran" },
  { zone: "Asia/Tokyo", city: "Tokyo" },
  { zone: "Asia/Yangon", city: "Yangon" },
  { zone: "Atlantic/Azores", city: "Azores" },
  { zone: "Atlantic/Reykjavik", city: "Reykjavik" },
  { zone: "Australia/Adelaide", city: "Adelaide" },
  { zone: "Australia/Brisbane", city: "Brisbane" },
  { zone: "Australia/Perth", city: "Perth" },
  { zone: "Australia/Sydney", city: "Sydney" },
  { zone: "Europe/Amsterdam", city: "Amsterdam" },
  { zone: "Europe/Athens", city: "Athens" },
  { zone: "Europe/Belgrade", city: "Belgrade" },
  { zone: "Europe/Berlin", city: "Berlin" },
  { zone: "Europe/Bratislava", city: "Bratislava" },
  { zone: "Europe/Brussels", city: "Brussels" },
  { zone: "Europe/Bucharest", city: "Bucharest" },
  { zone: "Europe/Budapest", city: "Budapest" },
  { zone: "Europe/Copenhagen", city: "Copenhagen" },
  { zone: "Europe/Dublin", city: "Dublin" },
  { zone: "Europe/Helsinki", city: "Helsinki" },
  { zone: "Europe/Istanbul", city: "Istanbul" },
  { zone: "Europe/Lisbon", city: "Lisbon" },
  { zone: "Europe/Ljubljana", city: "Ljubljana" },
  { zone: "Europe/London", city: "London" },
  { zone: "Europe/Luxembourg", city: "Luxembourg" },
  { zone: "Europe/Madrid", city: "Madrid" },
  { zone: "Europe/Malta", city: "Malta" },
  { zone: "Europe/Moscow", city: "Moscow" },
  { zone: "Europe/Oslo", city: "Oslo" },
  { zone: "Europe/Paris", city: "Paris" },
  { zone: "Europe/Prague", city: "Prague" },
  { zone: "Europe/Riga", city: "Riga" },
  { zone: "Europe/Rome", city: "Rome" },
  { zone: "Europe/Sofia", city: "Sofia" },
  { zone: "Europe/Stockholm", city: "Stockholm" },
  { zone: "Europe/Tallinn", city: "Tallinn" },
  { zone: "Europe/Vienna", city: "Vienna" },
  { zone: "Europe/Vilnius", city: "Vilnius" },
  { zone: "Europe/Warsaw", city: "Warsaw" },
  { zone: "Europe/Zagreb", city: "Zagreb" },
  { zone: "Europe/Zurich", city: "Zurich" },
  { zone: "Pacific/Auckland", city: "New Zealand" },
  { zone: "Pacific/Chatham", city: "Chatham Islands" },
  { zone: "Pacific/Fakaofo", city: "Tokelau" },
  { zone: "Pacific/Honolulu", city: "Honolulu" },
  { zone: "Pacific/Norfolk", city: "Norfolk Island" },
  { zone: "US/Mountain", city: "Denver" },
];

/** A wall-clock date and time in a time zone. `month` is 1 to 12, `weekday` 0 (Sunday) to 6. */
export type ZonedDateTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

/** A wall-clock time to convert to a timestamp; the missing parts are 0. */
export type ZonedTimeInput = Pick<ZonedDateTime, "year" | "month" | "day"> &
  Partial<Pick<ZonedDateTime, "hour" | "minute" | "second">>;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const partFormats = new Map<string, Intl.DateTimeFormat>();

/** The runtime's own time zone: what the `""` setting shows. */
export function runtimeTimeZone(): string {
  return new Intl.DateTimeFormat("en-US").resolvedOptions().timeZone;
}

/** The zone a setting stands for: `""` is the runtime zone. */
export function effectiveTimeZone(setting: string): string {
  return setting === "" ? runtimeTimeZone() : setting;
}

function partFormat(zone: string): Intl.DateTimeFormat {
  const cached = partFormats.get(zone);
  if (cached !== undefined) {
    return cached;
  }
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  partFormats.set(zone, format);
  return format;
}

/** The day of week of a calendar date (0 = Sunday). */
export function calendarWeekday(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * The wall-clock parts of `parts` (an `Intl.DateTimeFormat` with numeric year to second, as
 * klinecharts' own format) as a `ZonedDateTime`.
 */
export function dateTimeFromParts(
  parts: readonly Intl.DateTimeFormatPart[]
): ZonedDateTime {
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  parts.forEach(({ type, value }) => {
    const number = Number(value);
    switch (type) {
      case "year":
        year = number;
        break;
      case "month":
        month = number;
        break;
      case "day":
        day = number;
        break;
      case "hour":
        // A 24-hour format may write midnight as "24".
        hour = number % 24;
        break;
      case "minute":
        minute = number;
        break;
      case "second":
        second = number;
        break;
      default:
        break;
    }
  });
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: calendarWeekday(year, month, day),
  };
}

/** The wall-clock date and time of `time` (ms) in `zone`. */
export function zonedDateTime(time: number, zone: string): ZonedDateTime {
  return dateTimeFromParts(partFormat(zone).formatToParts(new Date(time)));
}

function wallClockAsUtc(local: ZonedTimeInput): number {
  return Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour ?? 0,
    local.minute ?? 0,
    local.second ?? 0
  );
}

/** The UTC offset of `zone` at `time`, in minutes (east of UTC is positive). */
export function timeZoneOffsetMinutes(zone: string, time: number): number {
  const seconds = Math.floor(time / 1000) * 1000;
  return Math.round(
    (wallClockAsUtc(zonedDateTime(seconds, zone)) - seconds) / MINUTE_MS
  );
}

/**
 * The timestamp of the wall-clock time `local` in `zone`. A time a daylight-saving change skips
 * resolves to the instant after the gap; a repeated time to its first occurrence.
 */
export function zonedTimeToUtc(local: ZonedTimeInput, zone: string): number {
  const guess = wallClockAsUtc(local);
  const candidates = [
    guess - timeZoneOffsetMinutes(zone, guess - DAY_MS) * MINUTE_MS,
    guess - timeZoneOffsetMinutes(zone, guess + DAY_MS) * MINUTE_MS,
  ];
  const exact = candidates.filter(
    (time) => wallClockAsUtc(zonedDateTime(time, zone)) === guess
  );
  return exact.length > 0 ? Math.min(...exact) : Math.max(...candidates);
}

/** The start (00:00) of the day of `time` in `zone`. */
export function startOfZonedDay(time: number, zone: string): number {
  const { year, month, day } = zonedDateTime(time, zone);
  return zonedTimeToUtc({ year, month, day }, zone);
}

/** An offset as TradingView writes it: "UTC", "UTC+1", "UTC-10", "UTC+5:30". */
export function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) {
    return "UTC";
  }
  const sign = offsetMinutes > 0 ? "+" : "-";
  const minutes = Math.abs(offsetMinutes);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(rest).padStart(2, "0")}`;
}

const canonicalNames = new Map<string, string>();

/** The IANA name the runtime uses for `zone` (aliases resolve to one name). */
export function canonicalTimeZone(zone: string): string {
  const cached = canonicalNames.get(zone);
  if (cached !== undefined) {
    return cached;
  }
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
  }).resolvedOptions().timeZone;
  canonicalNames.set(zone, name);
  return name;
}

/** One entry of the time zone menu. */
export type TimeZoneOption = {
  zone: string;
  /** "UTC", or "(UTC±h) City" with the offset at the time the menu opens. */
  label: string;
  offsetMinutes: number;
};

/**
 * The time zone menu at `time`: "UTC", then the cities the runtime knows, as
 * "(UTC±h) City", sorted by their offset at `time` and then by name.
 */
export function timeZoneOptions(
  time: number,
  known: (zone: string) => boolean = isKnownTimeZone
): TimeZoneOption[] {
  const cities = TIME_ZONE_CITIES.filter(({ zone }) => known(zone))
    .map(({ zone, city }) => {
      const offsetMinutes = timeZoneOffsetMinutes(zone, time);
      return {
        zone,
        city,
        offsetMinutes,
        label: `(${formatUtcOffset(offsetMinutes)}) ${city}`,
      };
    })
    .sort(
      (a, b) =>
        a.offsetMinutes - b.offsetMinutes || a.city.localeCompare(b.city, "en")
    );
  return [
    { zone: TIME_ZONE_UTC, label: "UTC", offsetMinutes: 0 },
    ...cities.map(({ zone, label, offsetMinutes }) => ({
      zone,
      label,
      offsetMinutes,
    })),
  ];
}

/**
 * The menu entry that stands for the `setting` zone (`""` is the runtime zone): the same zone
 * under any of its names; `null` when the menu has none.
 */
export function selectedTimeZone(
  setting: string,
  options: readonly TimeZoneOption[]
): string | null {
  const wanted = canonicalTimeZone(effectiveTimeZone(setting));
  const match = options.find(
    ({ zone }) => zone === setting || canonicalTimeZone(zone) === wanted
  );
  return match === undefined ? null : match.zone;
}

/** The zone part of the bottom toolbar clock: "UTC", or the offset as "(UTC+1)". */
export function clockZoneLabel(setting: string, time: number): string {
  const zone = effectiveTimeZone(setting);
  if (canonicalTimeZone(zone) === canonicalTimeZone(TIME_ZONE_UTC)) {
    return "UTC";
  }
  return `(${formatUtcOffset(timeZoneOffsetMinutes(zone, time))})`;
}

/** A calendar day number of `time` in `zone` (days since 1970-01-01 there). */
export function zonedDayNumber(time: number, zone: string): number {
  const { year, month, day } = zonedDateTime(time, zone);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}
