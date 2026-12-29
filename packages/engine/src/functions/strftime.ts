/**
 * chrono 0.4.45 strftime formatting of a UTC time (`StrftimeItems` with the
 * default locale), used by `datetime.to_timestamp(value, format)`.
 *
 * Supported: `%Y %C %y %q %m %b %B %h %d %e %a %A %w %u %U %W %G %g %V %j
 * %D %x %F %v %H %k %I %l %P %p %M %S %f %.f %.3f %.6f %.9f %3f %6f %9f %R
 * %T %X %r %Z %z %:z %::z %:::z %c %+ %s %t %n %%`, and the padding
 * modifiers `%-?` (none), `%_?` (spaces) and `%0?` (zeros) on single numeric
 * specifiers. `%Z` prints `UTC` and every offset is `+00:00`.
 *
 * Intentional differences from live:
 * - An unknown or malformed specifier (`%Q`, a trailing `%`, `%#z`, a padding
 *   modifier on a non-numeric specifier) is a function error. Live chrono
 *   fails inside `to_string()`, which panics the evaluation.
 * - `%C` prints the floor-divided century with its sign for years outside
 *   0..=9999 (`-1` for year -99), as chrono documents; chrono's code
 *   truncates the value to a byte there.
 */
import { assertNever } from "../assertNever";
import { fail, ok } from "../value/result";
import { dateTimeFields, floorDiv, floorMod, isoWeek } from "./calendar";
import { autoFraction, formatRfc3339 } from "./rfc3339";
import type { ValueResult } from "../value/result";
import type { DateTimeFields, UtcDateTime } from "./calendar";

export const INVALID_FORMAT_MESSAGE =
  "invalid datetime format: bad or unsupported format string";

type Pad = "none" | "zero" | "space";

type NumericSpec =
  | "year"
  | "year_div_100"
  | "year_mod_100"
  | "iso_year"
  | "iso_year_mod_100"
  | "quarter"
  | "month"
  | "day"
  | "week_from_sunday"
  | "week_from_monday"
  | "iso_week"
  | "days_from_sunday"
  | "weekday_from_monday"
  | "ordinal"
  | "hour"
  | "hour12"
  | "minute"
  | "second"
  | "nanosecond"
  | "timestamp";

type FixedSpec =
  | "short_month"
  | "long_month"
  | "short_weekday"
  | "long_weekday"
  | "lower_am_pm"
  | "upper_am_pm"
  | "nanosecond_auto"
  | "nanosecond_3"
  | "nanosecond_6"
  | "nanosecond_9"
  | "nanosecond_3_no_dot"
  | "nanosecond_6_no_dot"
  | "nanosecond_9_no_dot"
  | "timezone_name"
  | "offset"
  | "offset_colon"
  | "offset_double_colon"
  | "offset_triple_colon"
  | "rfc3339"
  | "offset_permissive";

type FormatItem =
  | { readonly kind: "literal"; readonly text: string }
  | { readonly kind: "numeric"; readonly spec: NumericSpec; readonly pad: Pad }
  | { readonly kind: "fixed"; readonly spec: FixedSpec };

/** A specifier: one item, or a fixed sequence such as `%F`. */
type Specifier =
  | { readonly kind: "item"; readonly item: FormatItem }
  | { readonly kind: "sequence"; readonly items: readonly FormatItem[] }
  | { readonly kind: "error" };

const SHORT_MONTHS = [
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
];
const LONG_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function literal(text: string): FormatItem {
  return { kind: "literal", text };
}

function numeric(spec: NumericSpec, pad: Pad): FormatItem {
  return { kind: "numeric", spec, pad };
}

function fixed(spec: FixedSpec): FormatItem {
  return { kind: "fixed", spec };
}

function single(item: FormatItem): Specifier {
  return { kind: "item", item };
}

function sequence(...items: FormatItem[]): Specifier {
  return { kind: "sequence", items };
}

const ERROR: Specifier = { kind: "error" };

const DATE_ITEMS = sequence(
  numeric("month", "zero"),
  literal("/"),
  numeric("day", "zero"),
  literal("/"),
  numeric("year_mod_100", "zero")
);
const TIME_ITEMS = sequence(
  numeric("hour", "zero"),
  literal(":"),
  numeric("minute", "zero"),
  literal(":"),
  numeric("second", "zero")
);

/** The specifier for `%<spec>` (chrono `parse_next_item`). */
function specifierFor(spec: string): Specifier {
  switch (spec) {
    case "A":
      return single(fixed("long_weekday"));
    case "B":
      return single(fixed("long_month"));
    case "C":
      return single(numeric("year_div_100", "zero"));
    case "D":
    case "x":
      return DATE_ITEMS;
    case "F":
      return sequence(
        numeric("year", "zero"),
        literal("-"),
        numeric("month", "zero"),
        literal("-"),
        numeric("day", "zero")
      );
    case "G":
      return single(numeric("iso_year", "zero"));
    case "H":
      return single(numeric("hour", "zero"));
    case "I":
      return single(numeric("hour12", "zero"));
    case "M":
      return single(numeric("minute", "zero"));
    case "P":
      return single(fixed("lower_am_pm"));
    case "R":
      return sequence(
        numeric("hour", "zero"),
        literal(":"),
        numeric("minute", "zero")
      );
    case "S":
      return single(numeric("second", "zero"));
    case "T":
    case "X":
      return TIME_ITEMS;
    case "U":
      return single(numeric("week_from_sunday", "zero"));
    case "V":
      return single(numeric("iso_week", "zero"));
    case "W":
      return single(numeric("week_from_monday", "zero"));
    case "Y":
      return single(numeric("year", "zero"));
    case "Z":
      return single(fixed("timezone_name"));
    case "a":
      return single(fixed("short_weekday"));
    case "b":
    case "h":
      return single(fixed("short_month"));
    case "c":
      return sequence(
        fixed("short_weekday"),
        literal(" "),
        fixed("short_month"),
        literal(" "),
        numeric("day", "space"),
        literal(" "),
        numeric("hour", "zero"),
        literal(":"),
        numeric("minute", "zero"),
        literal(":"),
        numeric("second", "zero"),
        literal(" "),
        numeric("year", "zero")
      );
    case "d":
      return single(numeric("day", "zero"));
    case "e":
      return single(numeric("day", "space"));
    case "f":
      return single(numeric("nanosecond", "zero"));
    case "g":
      return single(numeric("iso_year_mod_100", "zero"));
    case "j":
      return single(numeric("ordinal", "zero"));
    case "k":
      return single(numeric("hour", "space"));
    case "l":
      return single(numeric("hour12", "space"));
    case "m":
      return single(numeric("month", "zero"));
    case "n":
      return single(literal("\n"));
    case "p":
      return single(fixed("upper_am_pm"));
    case "q":
      return single(numeric("quarter", "none"));
    case "r":
      return sequence(
        numeric("hour12", "zero"),
        literal(":"),
        numeric("minute", "zero"),
        literal(":"),
        numeric("second", "zero"),
        literal(" "),
        fixed("upper_am_pm")
      );
    case "s":
      return single(numeric("timestamp", "none"));
    case "t":
      return single(literal("\t"));
    case "u":
      return single(numeric("weekday_from_monday", "none"));
    case "v":
      return sequence(
        numeric("day", "space"),
        literal("-"),
        fixed("short_month"),
        literal("-"),
        numeric("year", "zero")
      );
    case "w":
      return single(numeric("days_from_sunday", "none"));
    case "y":
      return single(numeric("year_mod_100", "zero"));
    case "z":
      return single(fixed("offset"));
    case "+":
      return single(fixed("rfc3339"));
    case "%":
      return single(literal("%"));
    default:
      return ERROR;
  }
}

/** Parses the format into items; null for an invalid specifier. */
function formatItems(format: string): FormatItem[] | null {
  const items: FormatItem[] = [];
  let index = 0;
  while (index < format.length) {
    const next = format.indexOf("%", index);
    if (next !== index) {
      const end = next < 0 ? format.length : next;
      items.push(literal(format.slice(index, end)));
      index = end;
      continue;
    }
    index += 1;
    const take = (): string | null => {
      if (index >= format.length) {
        return null;
      }
      const char = format.charAt(index);
      index += 1;
      return char;
    };
    let spec = take();
    if (spec === null) {
      return null;
    }
    const pad: Pad | null =
      spec === "-"
        ? "none"
        : spec === "0"
          ? "zero"
          : spec === "_"
            ? "space"
            : null;
    const alternate = spec === "#";
    if (pad !== null || alternate) {
      spec = take();
      if (spec === null) {
        return null;
      }
    }
    if (alternate && spec !== "z") {
      return null;
    }
    let specifier: Specifier;
    if (alternate) {
      specifier = single(fixed("offset_permissive"));
    } else if (spec === ":") {
      if (format.startsWith("::z", index)) {
        index += 3;
        specifier = single(fixed("offset_triple_colon"));
      } else if (format.startsWith(":z", index)) {
        index += 2;
        specifier = single(fixed("offset_double_colon"));
      } else if (format.startsWith("z", index)) {
        index += 1;
        specifier = single(fixed("offset_colon"));
      } else {
        return null;
      }
    } else if (spec === ".") {
      const digit = take();
      if (digit === null) {
        return null;
      }
      if (digit === "f") {
        specifier = single(fixed("nanosecond_auto"));
      } else {
        const fractionSpec = dottedFraction(digit);
        if (fractionSpec === null || take() !== "f") {
          return null;
        }
        specifier = single(fixed(fractionSpec));
      }
    } else if (spec === "3" || spec === "6" || spec === "9") {
      if (take() !== "f") {
        return null;
      }
      specifier = single(
        fixed(
          spec === "3"
            ? "nanosecond_3_no_dot"
            : spec === "6"
              ? "nanosecond_6_no_dot"
              : "nanosecond_9_no_dot"
        )
      );
    } else {
      specifier = specifierFor(spec);
    }
    switch (specifier.kind) {
      case "error":
        return null;
      case "sequence":
        if (pad !== null) {
          return null;
        }
        items.push(...specifier.items);
        break;
      case "item":
        if (pad === null) {
          items.push(specifier.item);
        } else if (specifier.item.kind === "numeric") {
          items.push(numeric(specifier.item.spec, pad));
        } else {
          return null;
        }
        break;
      default:
        return assertNever(specifier);
    }
  }
  return items;
}

function dottedFraction(digit: string): FixedSpec | null {
  switch (digit) {
    case "3":
      return "nanosecond_3";
    case "6":
      return "nanosecond_6";
    case "9":
      return "nanosecond_9";
    default:
      return null;
  }
}

/** Formats a UTC time with a chrono strftime format. */
export function formatStrftime(
  dateTime: UtcDateTime,
  format: string
): ValueResult<string> {
  const items = formatItems(format);
  if (items === null) {
    return fail(INVALID_FORMAT_MESSAGE);
  }
  const fields = dateTimeFields(dateTime);
  let result = "";
  for (const item of items) {
    switch (item.kind) {
      case "literal":
        result += item.text;
        break;
      case "numeric":
        result += formatNumeric(fields, item.spec, item.pad);
        break;
      case "fixed": {
        const text = formatFixed(dateTime, fields, item.spec);
        if (text === null) {
          return fail(INVALID_FORMAT_MESSAGE);
        }
        result += text;
        break;
      }
      default:
        return assertNever(item);
    }
  }
  return ok(result);
}

/** chrono `write_two` for 0..=99. */
function writeTwo(value: number, pad: Pad): string {
  const ones = String(value % 10);
  const tens = Math.floor(value / 10);
  if (tens === 0) {
    switch (pad) {
      case "none":
        return ones;
      case "space":
        return ` ${ones}`;
      case "zero":
        return `0${ones}`;
      default:
        return assertNever(pad);
    }
  }
  return `${tens}${ones}`;
}

/** chrono `write_n`: Rust `{v}`, `{v:0w$}`, `{v:w$}` and the `+` forms. */
function writeN(
  width: number,
  value: number,
  pad: Pad,
  alwaysSign: boolean
): string {
  const sign = value < 0 ? "-" : alwaysSign ? "+" : "";
  const digits = String(Math.abs(value));
  const total = alwaysSign ? width + 1 : width;
  switch (pad) {
    case "none":
      return `${sign}${digits}`;
    case "zero":
      return `${sign}${digits.padStart(total - sign.length, "0")}`;
    case "space":
      return `${sign}${digits}`.padStart(total, " ");
    default:
      return assertNever(pad);
  }
}

/** chrono `write_year`: four digits, with a sign outside 0..=9999. */
function writeYear(year: number, pad: Pad): string {
  if (year >= 1000 && year <= 9999) {
    return String(year);
  }
  return writeN(4, year, pad, year < 0 || year >= 10000);
}

function formatNumeric(
  fields: DateTimeFields,
  spec: NumericSpec,
  pad: Pad
): string {
  switch (spec) {
    case "year":
      return writeYear(fields.year, pad);
    case "year_div_100":
      return writeN(2, floorDiv(fields.year, 100), pad, false);
    case "year_mod_100":
      return writeTwo(floorMod(fields.year, 100), pad);
    case "iso_year":
      return writeYear(isoWeek(fields).year, pad);
    case "iso_year_mod_100":
      return writeTwo(floorMod(isoWeek(fields).year, 100), pad);
    case "quarter":
      return String(Math.floor((fields.month - 1) / 3) + 1);
    case "month":
      return writeTwo(fields.month, pad);
    case "day":
      return writeTwo(fields.day, pad);
    case "week_from_sunday":
      return writeTwo(weeksFrom(fields, fields.weekdayFromSunday), pad);
    case "week_from_monday":
      return writeTwo(
        weeksFrom(fields, floorMod(fields.weekdayFromSunday + 6, 7)),
        pad
      );
    case "iso_week":
      return writeTwo(isoWeek(fields).week, pad);
    case "days_from_sunday":
      return String(fields.weekdayFromSunday);
    case "weekday_from_monday":
      return String(floorMod(fields.weekdayFromSunday + 6, 7) + 1);
    case "ordinal":
      return writeN(3, fields.ordinal, pad, false);
    case "hour":
      return writeTwo(fields.hour, pad);
    case "hour12":
      return writeTwo(hour12(fields.hour), pad);
    case "minute":
      return writeTwo(fields.minute, pad);
    case "second":
      return writeTwo(
        fields.second + Math.floor(fields.nanos / 1_000_000_000),
        pad
      );
    case "nanosecond":
      return writeN(9, fields.nanos % 1_000_000_000, pad, false);
    case "timestamp":
      return writeN(9, fields.timestamp, pad, false);
    default:
      return assertNever(spec);
  }
}

/** chrono `weeks_from`: `(ordinal - days_since(start) + 6) / 7`. */
function weeksFrom(fields: DateTimeFields, daysSinceStart: number): number {
  return Math.floor((fields.ordinal - daysSinceStart + 6) / 7);
}

function hour12(hour: number): number {
  const value = hour % 12;
  return value === 0 ? 12 : value;
}

function formatFixed(
  dateTime: UtcDateTime,
  fields: DateTimeFields,
  spec: FixedSpec
): string | null {
  switch (spec) {
    case "short_month":
      return SHORT_MONTHS[fields.month - 1] ?? "";
    case "long_month":
      return LONG_MONTHS[fields.month - 1] ?? "";
    case "short_weekday":
      return SHORT_WEEKDAYS[fields.weekdayFromSunday] ?? "";
    case "long_weekday":
      return LONG_WEEKDAYS[fields.weekdayFromSunday] ?? "";
    case "lower_am_pm":
      return fields.hour >= 12 ? "pm" : "am";
    case "upper_am_pm":
      return fields.hour >= 12 ? "PM" : "AM";
    case "nanosecond_auto":
      return autoFraction(fields.nanos % 1_000_000_000);
    case "nanosecond_3":
      return `.${fractionDigits(fields.nanos, 3)}`;
    case "nanosecond_6":
      return `.${fractionDigits(fields.nanos, 6)}`;
    case "nanosecond_9":
      return `.${fractionDigits(fields.nanos, 9)}`;
    case "nanosecond_3_no_dot":
      return fractionDigits(fields.nanos, 3);
    case "nanosecond_6_no_dot":
      return fractionDigits(fields.nanos, 6);
    case "nanosecond_9_no_dot":
      return fractionDigits(fields.nanos, 9);
    case "timezone_name":
      return "UTC";
    case "offset":
      return "+0000";
    case "offset_colon":
      return "+00:00";
    case "offset_double_colon":
      return "+00:00:00";
    case "offset_triple_colon":
      return "+00";
    case "rfc3339":
      return formatRfc3339(dateTime, "auto", false);
    case "offset_permissive":
      return null;
    default:
      return assertNever(spec);
  }
}

/** The first `digits` fractional digits of the second (chrono `%.Nf`). */
function fractionDigits(nanos: number, digits: number): string {
  const divisor = 10 ** (9 - digits);
  const value = Math.floor(nanos / divisor) % 10 ** digits;
  return String(value).padStart(digits, "0");
}
