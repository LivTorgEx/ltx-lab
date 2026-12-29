/**
 * RFC 3339 text (chrono 0.4.45 `DateTime::parse_from_rfc3339` and
 * `to_rfc3339_opts`), with chrono's error texts.
 *
 * Parsing accepts `T`, `t` or a space between date and time, any number of
 * fractional second digits (digits past the ninth are ignored), a leap second
 * `:60`, `Z`/`z` or a `±HH:MM` offset (the minus may also be U+2212) below
 * 24 hours. Callers trim the text first, as live does.
 */
import { assertNever } from "../assertNever";
import { utf8Length } from "../syntax/text";
import { fail, ok } from "../value/result";
import { daysFromCivil, daysInMonth, dateTimeFields } from "./calendar";
import type { ValueResult } from "../value/result";
import type { UtcDateTime } from "./calendar";

/** chrono `ParseError` texts. */
export const CHRONO_ERRORS = {
  outOfRange: "input is out of range",
  invalid: "input contains invalid characters",
  tooShort: "premature end of input",
  tooLong: "trailing input",
} as const;

const NANOS_PER_SECOND = 1_000_000_000;
const FRACTION_SCALE = [
  0, 100_000_000, 10_000_000, 1_000_000, 100_000, 10_000, 1_000, 100, 10, 1,
];

function asciiDigit(text: string, index: number): number | null {
  const code = text.charCodeAt(index);
  return code >= 0x30 && code <= 0x39 ? code - 0x30 : null;
}

function twoDigits(text: string, index: number): number | null {
  const tens = asciiDigit(text, index);
  const ones = asciiDigit(text, index + 1);
  return tens === null || ones === null ? null : tens * 10 + ones;
}

export function parseRfc3339(text: string): ValueResult<UtcDateTime> {
  if (utf8Length(text) < 19) {
    return fail(CHRONO_ERRORS.tooShort);
  }
  const yearHigh = twoDigits(text, 0);
  const yearLow = twoDigits(text, 2);
  if (yearHigh === null || yearLow === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  if (text.charAt(4) !== "-") {
    return fail(CHRONO_ERRORS.invalid);
  }
  const month = twoDigits(text, 5);
  if (month === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  if (text.charAt(7) !== "-") {
    return fail(CHRONO_ERRORS.invalid);
  }
  const day = twoDigits(text, 8);
  if (day === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  const year = yearHigh * 100 + yearLow;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return fail(CHRONO_ERRORS.outOfRange);
  }
  const separator = text.charAt(10);
  if (separator !== "T" && separator !== "t" && separator !== " ") {
    return fail(CHRONO_ERRORS.invalid);
  }
  const hour = twoDigits(text, 11);
  if (hour === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  if (text.charAt(13) !== ":") {
    return fail(CHRONO_ERRORS.invalid);
  }
  const minute = twoDigits(text, 14);
  if (minute === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  if (text.charAt(16) !== ":") {
    return fail(CHRONO_ERRORS.invalid);
  }
  const parsedSecond = twoDigits(text, 17);
  if (parsedSecond === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  const leap = parsedSecond === 60;
  const second = leap ? 59 : parsedSecond;
  let nanos = leap ? NANOS_PER_SECOND : 0;

  let rest: string;
  if (text.charAt(19) === ".") {
    const fraction = parseFraction(text.slice(20));
    if (!fraction.ok) {
      return fraction;
    }
    nanos += fraction.value.nanos;
    rest = fraction.value.rest;
  } else {
    rest = text.slice(19);
  }
  if (hour >= 24 || minute >= 60 || second >= 60) {
    return fail(CHRONO_ERRORS.outOfRange);
  }

  const offset = parseOffset(rest);
  if (!offset.ok) {
    return offset;
  }
  if (offset.value.rest.length > 0) {
    return fail(CHRONO_ERRORS.tooLong);
  }
  if (Math.abs(offset.value.seconds) >= 86400) {
    return fail(CHRONO_ERRORS.outOfRange);
  }
  const localSeconds =
    daysFromCivil(year, month, day) * 86400 +
    hour * 3600 +
    minute * 60 +
    second;
  return ok({ seconds: localSeconds - offset.value.seconds, nanos });
}

/** chrono `scan::nanosecond`: 1..=9 digits scaled to nanoseconds. */
function parseFraction(
  text: string
): ValueResult<{ readonly nanos: number; readonly rest: string }> {
  if (text.length === 0) {
    return fail(CHRONO_ERRORS.tooShort);
  }
  let digits = 0;
  let value = 0;
  while (digits < 9) {
    const digit = asciiDigit(text, digits);
    if (digit === null) {
      break;
    }
    value = value * 10 + digit;
    digits += 1;
  }
  if (digits === 0) {
    return fail(CHRONO_ERRORS.invalid);
  }
  let end = digits;
  while (asciiDigit(text, end) !== null) {
    end += 1;
  }
  return ok({
    nanos: value * (FRACTION_SCALE[digits] ?? 1),
    rest: text.slice(end),
  });
}

/**
 * chrono `scan::timezone_offset` with a mandatory colon, `Z` allowed, the
 * minutes required and U+2212 accepted as a minus sign.
 */
function parseOffset(
  text: string
): ValueResult<{ readonly seconds: number; readonly rest: string }> {
  const first = text.charAt(0);
  if (first === "Z" || first === "z") {
    return ok({ seconds: 0, rest: text.slice(1) });
  }
  let negative: boolean;
  if (first === "+") {
    negative = false;
  } else if (first === "-" || first === "\u2212") {
    negative = true;
  } else if (text.length === 0) {
    return fail(CHRONO_ERRORS.tooShort);
  } else {
    return fail(CHRONO_ERRORS.invalid);
  }
  let rest = text.slice(1);
  if (utf8Length(rest) < 2) {
    return fail(CHRONO_ERRORS.tooShort);
  }
  const hours = twoDigits(rest, 0);
  if (hours === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  rest = rest.slice(2);
  if (rest.length === 0) {
    return fail(CHRONO_ERRORS.tooShort);
  }
  if (rest.charAt(0) !== ":") {
    return fail(CHRONO_ERRORS.invalid);
  }
  rest = rest.slice(1);
  if (utf8Length(rest) < 2) {
    return fail(CHRONO_ERRORS.tooShort);
  }
  const tens = asciiDigit(rest, 0);
  const ones = asciiDigit(rest, 1);
  if (tens !== null && ones !== null && tens >= 6) {
    return fail(CHRONO_ERRORS.outOfRange);
  }
  if (tens === null || ones === null) {
    return fail(CHRONO_ERRORS.invalid);
  }
  const seconds = hours * 3600 + (tens * 10 + ones) * 60;
  return ok({ seconds: negative ? -seconds : seconds, rest: rest.slice(2) });
}

export type SecondsFormat = "millis" | "auto";

/**
 * chrono `to_rfc3339_opts(secform, use_z)` for a UTC time: `millis` always
 * writes three fractional digits, `auto` writes 0, 3, 6 or 9 as needed. A
 * leap second prints as `:60`.
 */
export function formatRfc3339(
  dateTime: UtcDateTime,
  secondsFormat: SecondsFormat,
  useZ: boolean
): string {
  const fields = dateTimeFields(dateTime);
  let second = fields.second;
  let nanos = fields.nanos;
  if (nanos >= NANOS_PER_SECOND) {
    second += 1;
    nanos -= NANOS_PER_SECOND;
  }
  const year =
    fields.year >= 0 && fields.year <= 9999
      ? String(fields.year).padStart(4, "0")
      : `${fields.year < 0 ? "-" : "+"}${String(Math.abs(fields.year)).padStart(4, "0")}`;
  const date = `${year}-${pad2(fields.month)}-${pad2(fields.day)}`;
  const time = `${pad2(fields.hour)}:${pad2(fields.minute)}:${pad2(second)}`;
  return `${date}T${time}${fraction(nanos, secondsFormat)}${useZ ? "Z" : "+00:00"}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function fraction(nanos: number, secondsFormat: SecondsFormat): string {
  switch (secondsFormat) {
    case "millis":
      return `.${String(Math.floor(nanos / 1_000_000)).padStart(3, "0")}`;
    case "auto":
      return autoFraction(nanos);
    default:
      return assertNever(secondsFormat);
  }
}

/** chrono `AutoSi` / `%.f`: no digits for 0, else 3, 6 or 9. */
export function autoFraction(nanos: number): string {
  if (nanos === 0) {
    return "";
  }
  if (nanos % 1_000_000 === 0) {
    return `.${String(nanos / 1_000_000).padStart(3, "0")}`;
  }
  if (nanos % 1_000 === 0) {
    return `.${String(nanos / 1_000).padStart(6, "0")}`;
  }
  return `.${String(nanos).padStart(9, "0")}`;
}
