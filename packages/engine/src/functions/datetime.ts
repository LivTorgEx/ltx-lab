/**
 * `datetime.*` built-ins (Rust `quantflow/src/functions/datetime.rs`).
 *
 * - `datetime.now()`: milliseconds since the epoch from the host clock. The
 *   backtest host passes the simulated bar time (no wall clock).
 * - `datetime.to_millis(text)`: RFC 3339 text to milliseconds.
 * - `datetime.to_timestamp(value[, format])`: RFC 3339 text or whole
 *   milliseconds to text; no format (or null, "" or "rfc3339_millis") gives
 *   RFC 3339 with milliseconds and `Z`, "rfc3339" gives automatic fraction
 *   digits, anything else is a chrono strftime format (see `strftime.ts`).
 *
 * Intentional difference from live: text that is neither RFC 3339 nor a
 * number reports the RFC 3339 error (`invalid RFC3339 datetime: input is out
 * of range`). Live reports the float parse error of the fallback instead
 * (`invalid RFC3339 datetime: invalid float literal`).
 */
import { trimRust } from "../syntax/text";
import { fail, ok } from "../value/result";
import { stringValue } from "../value/value";
import { numberResult, oneArgument, parseRustF64 } from "./arguments";
import { dateTimeFromMillis, timestampMillis } from "./calendar";
import { formatRfc3339, parseRfc3339 } from "./rfc3339";
import { formatStrftime } from "./strftime";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { UtcDateTime } from "./calendar";

/** Host clock for `datetime.now()`, in whole milliseconds since the epoch. */
export type DatetimeClock = () => number;

const OUT_OF_RANGE = "timestamp is outside the supported range";
const NOT_WHOLE = "timestamp must be a whole millisecond value";

export function registerDatetimeFunctions(
  registry: FunctionRegistry,
  now: DatetimeClock
): void {
  registry.register("datetime.to_millis", (args) => {
    const argument = oneArgument("datetime.to_millis", args);
    if (!argument.ok) {
      return argument;
    }
    if (argument.value.type !== "string") {
      return fail("datetime must be RFC3339 text");
    }
    const parsed = parseRfc3339(trimRust(argument.value.value));
    return parsed.ok
      ? numberResult(timestampMillis(parsed.value))
      : fail(`invalid RFC3339 datetime: ${parsed.message}`);
  });
  registry.register("datetime.now", (args) => {
    if (args.length !== 0) {
      return fail("datetime.now expects no arguments");
    }
    const millis = now();
    return Number.isSafeInteger(millis)
      ? numberResult(millis)
      : fail("datetime.now clock must be whole milliseconds");
  });
  registry.register("datetime.to_timestamp", toTimestamp);
}

function toTimestamp(args: readonly Value[]): ValueResult<Value> {
  const [value, format] = args;
  if (args.length < 1 || args.length > 2 || value === undefined) {
    return fail("datetime.to_timestamp expects one or two arguments");
  }
  const dateTime = timestampArgument(value);
  if (!dateTime.ok) {
    return dateTime;
  }
  if (format === undefined || format.type === "null") {
    return ok(stringValue(formatRfc3339(dateTime.value, "millis", true)));
  }
  if (format.type !== "string") {
    return fail("datetime format must be text or null");
  }
  const text = formatDatetime(dateTime.value, format.value);
  return text.ok ? ok(stringValue(text.value)) : text;
}

function timestampArgument(value: Value): ValueResult<UtcDateTime> {
  switch (value.type) {
    case "string":
      return textTimestamp(value.value);
    case "number": {
      if (!Number.isInteger(value.value)) {
        return fail(NOT_WHOLE);
      }
      const dateTime = dateTimeFromMillis(value.value);
      return dateTime === null ? fail(OUT_OF_RANGE) : ok(dateTime);
    }
    default:
      return fail("datetime.to_timestamp expects a datetime or timestamp");
  }
}

/** RFC 3339 text, else whole milliseconds written as a Rust f64. */
function textTimestamp(text: string): ValueResult<UtcDateTime> {
  const trimmed = trimRust(text);
  const parsed = parseRfc3339(trimmed);
  if (parsed.ok) {
    return parsed;
  }
  const number = parseRustF64(trimmed);
  if (!number.ok) {
    return fail(`invalid RFC3339 datetime: ${parsed.message}`);
  }
  if (!Number.isFinite(number.value)) {
    return fail(`invalid RFC3339 datetime: ${OUT_OF_RANGE}`);
  }
  if (
    !Number.isInteger(number.value) ||
    number.value < -(2 ** 63) ||
    number.value >= 2 ** 63
  ) {
    return fail(
      "datetime.to_timestamp expects a datetime or millisecond timestamp"
    );
  }
  const dateTime = dateTimeFromMillis(number.value);
  return dateTime === null ? fail(OUT_OF_RANGE) : ok(dateTime);
}

function formatDatetime(
  dateTime: UtcDateTime,
  format: string
): ValueResult<string> {
  if (format.length === 0 || format === "rfc3339_millis") {
    return ok(formatRfc3339(dateTime, "millis", true));
  }
  if (format === "rfc3339") {
    return ok(formatRfc3339(dateTime, "auto", true));
  }
  return formatStrftime(dateTime, format);
}
