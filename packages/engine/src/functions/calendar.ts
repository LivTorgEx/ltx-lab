/**
 * Proleptic Gregorian calendar arithmetic for `datetime.*`, with chrono's
 * value range (years -262143..=262142) and leap-second representation.
 *
 * A `UtcDateTime` is the count of whole non-leap seconds since the Unix epoch
 * plus the nanoseconds within that second. As in chrono, `nanos` reaches
 * 1_000_000_000..=1_999_999_999 only for a leap second (`23:59:60`), which
 * RFC 3339 text can name; millisecond timestamps never produce one.
 */

export type UtcDateTime = {
  /** Whole non-leap seconds since 1970-01-01T00:00:00Z. */
  readonly seconds: number;
  /** 0..=1_999_999_999; 1e9 and above only during a leap second. */
  readonly nanos: number;
};

export type CivilDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
};

/** Calendar fields of a `UtcDateTime`. */
export type DateTimeFields = CivilDate & {
  readonly hour: number;
  readonly minute: number;
  /** 0..=59; a leap second reports 59 with `nanos` >= 1e9. */
  readonly second: number;
  readonly nanos: number;
  /** Day of the year, 1..=366. */
  readonly ordinal: number;
  /** Sunday = 0 .. Saturday = 6. */
  readonly weekdayFromSunday: number;
  /** Non-leap seconds since the epoch. */
  readonly timestamp: number;
};

export const MIN_YEAR = -262143;
export const MAX_YEAR = 262142;

const SECONDS_PER_DAY = 86400;
const MILLIS_PER_DAY = 86_400_000;

/** Floor division and modulo for possibly negative operands. */
export function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

export function floorMod(value: number, divisor: number): number {
  return value - floorDiv(value, divisor) * divisor;
}

export function isLeapYear(year: number): boolean {
  return (
    floorMod(year, 4) === 0 &&
    (floorMod(year, 100) !== 0 || floorMod(year, 400) === 0)
  );
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/** Days since 1970-01-01 of a civil date (H. Hinnant's `days_from_civil`). */
export function daysFromCivil(
  year: number,
  month: number,
  day: number
): number {
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = floorDiv(shiftedYear, 400);
  const yearOfEra = shiftedYear - era * 400;
  const dayOfYear =
    floorDiv(153 * (month > 2 ? month - 3 : month + 9) + 2, 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    floorDiv(yearOfEra, 4) -
    floorDiv(yearOfEra, 100) +
    dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** Civil date of a day count since 1970-01-01 (`civil_from_days`). */
export function civilFromDays(days: number): CivilDate {
  const shifted = days + 719468;
  const era = floorDiv(shifted, 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = floorDiv(
    dayOfEra -
      floorDiv(dayOfEra, 1460) +
      floorDiv(dayOfEra, 36524) -
      floorDiv(dayOfEra, 146096),
    365
  );
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
  const monthIndex = floorDiv(5 * dayOfYear + 2, 153);
  const day = dayOfYear - floorDiv(153 * monthIndex + 2, 5) + 1;
  const month = monthIndex < 10 ? monthIndex + 3 : monthIndex - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return { year, month, day };
}

/** First and last millisecond chrono can represent. */
export const MIN_TIMESTAMP_MILLIS =
  daysFromCivil(MIN_YEAR, 1, 1) * MILLIS_PER_DAY;
export const MAX_TIMESTAMP_MILLIS =
  (daysFromCivil(MAX_YEAR, 12, 31) + 1) * MILLIS_PER_DAY - 1;

/**
 * chrono `Utc.timestamp_millis_opt(ms).single()`: null for a fractional
 * value or one outside chrono's range.
 */
export function dateTimeFromMillis(millis: number): UtcDateTime | null {
  if (
    !Number.isInteger(millis) ||
    millis < MIN_TIMESTAMP_MILLIS ||
    millis > MAX_TIMESTAMP_MILLIS
  ) {
    return null;
  }
  const seconds = floorDiv(millis, 1000);
  return { seconds, nanos: (millis - seconds * 1000) * 1_000_000 };
}

/** chrono `timestamp_millis`: a leap second adds its extra 1000 ms. */
export function timestampMillis(dateTime: UtcDateTime): number {
  return dateTime.seconds * 1000 + Math.floor(dateTime.nanos / 1_000_000);
}

export function dateTimeFields(dateTime: UtcDateTime): DateTimeFields {
  const days = floorDiv(dateTime.seconds, SECONDS_PER_DAY);
  const secondOfDay = dateTime.seconds - days * SECONDS_PER_DAY;
  const date = civilFromDays(days);
  return {
    ...date,
    hour: floorDiv(secondOfDay, 3600),
    minute: floorDiv(secondOfDay, 60) % 60,
    second: secondOfDay % 60,
    nanos: dateTime.nanos,
    ordinal: days - daysFromCivil(date.year, 1, 1) + 1,
    weekdayFromSunday: floorMod(days + 4, 7),
    timestamp: dateTime.seconds,
  };
}

/** ISO 8601 week-numbering year and week (01..=53). */
export function isoWeek(fields: DateTimeFields): {
  readonly year: number;
  readonly week: number;
} {
  const weekdayFromMonday = floorMod(fields.weekdayFromSunday + 6, 7) + 1;
  const week = floorDiv(fields.ordinal - weekdayFromMonday + 10, 7);
  if (week < 1) {
    return { year: fields.year - 1, week: isoWeeksInYear(fields.year - 1) };
  }
  if (week > isoWeeksInYear(fields.year)) {
    return { year: fields.year + 1, week: 1 };
  }
  return { year: fields.year, week };
}

function isoWeeksInYear(year: number): number {
  const weekdayOfDecember31 = (value: number): number =>
    floorMod(
      value + floorDiv(value, 4) - floorDiv(value, 100) + floorDiv(value, 400),
      7
    );
  return weekdayOfDecember31(year) === 4 || weekdayOfDecember31(year - 1) === 3
    ? 53
    : 52;
}
