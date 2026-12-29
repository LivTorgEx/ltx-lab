import test from "node:test";
import assert from "node:assert/strict";

import { FunctionRegistry } from "../runtime/registry";
import { NULL_VALUE, booleanValue, stringValue } from "../value/value";
import {
  MAX_TIMESTAMP_MILLIS,
  MIN_TIMESTAMP_MILLIS,
  dateTimeFromMillis,
  timestampMillis,
} from "./calendar";
import { registerDatetimeFunctions } from "./datetime";
import { formatRfc3339, parseRfc3339 } from "./rfc3339";
import { INVALID_FORMAT_MESSAGE, formatStrftime } from "./strftime";
import type { Value } from "../value/value";
import type { UtcDateTime } from "./calendar";

/** 2026-09-16T14:38:38.187Z, a Wednesday. */
const SAMPLE_MILLIS = 1789569518187;
/** 2021-01-03T00:00:00Z, a Sunday in ISO week 2020-W53. */
const SUNDAY_MILLIS = 1609632000000;

function registry(now: () => number = () => SAMPLE_MILLIS): FunctionRegistry {
  const functions = new FunctionRegistry();
  registerDatetimeFunctions(functions, now);
  return functions;
}

const functions = registry();

function num(value: number): Value {
  return { type: "number", value };
}

function text(value: string): Value {
  return stringValue(value);
}

function call(name: string, ...args: Value[]): string {
  const result = functions.call(name, args);
  if (!result.ok) {
    return `error: ${result.message}`;
  }
  const value = result.value;
  switch (value.type) {
    case "number":
      return `${value.value}`;
    case "string":
      return value.value;
    default:
      return value.type;
  }
}

function at(millis: number): UtcDateTime {
  const dateTime = dateTimeFromMillis(millis);
  if (dateTime === null) {
    throw new Error(`${millis} is out of range`);
  }
  return dateTime;
}

function format(millis: number, pattern: string): string {
  const result = formatStrftime(at(millis), pattern);
  return result.ok ? result.value : `error: ${result.message}`;
}

function parsed(textValue: string): UtcDateTime {
  const result = parseRfc3339(textValue);
  if (!result.ok) {
    throw new Error(result.message);
  }
  return result.value;
}

test("converts datetime and timestamp in both directions", () => {
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38.187Z")),
    `${SAMPLE_MILLIS}`
  );
  assert.equal(
    call("datetime.to_timestamp", num(SAMPLE_MILLIS)),
    "2026-09-16T14:38:38.187Z"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38.187+00:00")),
    `${SAMPLE_MILLIS}`
  );
  assert.equal(
    call(
      "datetime.to_timestamp",
      num(SAMPLE_MILLIS),
      text("%Y-%m-%d %H:%M:%S")
    ),
    "2026-09-16 14:38:38"
  );
});

test("to_millis reads RFC3339 offsets, separators and fractions", () => {
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38.187+05:30")),
    "1789549718187"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38.187\u221205:30")),
    `${SAMPLE_MILLIS + 19800000}`
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16t14:38:38.187z")),
    `${SAMPLE_MILLIS}`
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16 14:38:38.187Z")),
    `${SAMPLE_MILLIS}`
  );
  assert.equal(
    call("datetime.to_millis", text("  2026-09-16T14:38:38.187999999999Z \n")),
    `${SAMPLE_MILLIS}`
  );
  assert.equal(
    call("datetime.to_millis", text("1969-12-31T23:59:59.999Z")),
    "-1"
  );
});

test("a leap second counts one extra second, as in chrono", () => {
  assert.equal(
    call("datetime.to_millis", text("2016-12-31T23:59:60Z")),
    "1483228800000"
  );
  assert.equal(
    call("datetime.to_timestamp", text("2016-12-31T23:59:60.5Z")),
    "2016-12-31T23:59:60.500Z"
  );
  assert.equal(
    call(
      "datetime.to_timestamp",
      text("2016-12-31T23:59:60.5Z"),
      text("%S%.f")
    ),
    "60.500"
  );
});

test("to_millis reports chrono's RFC3339 errors", () => {
  assert.equal(
    call("datetime.to_millis", text("2026-09-16")),
    "error: invalid RFC3339 datetime: premature end of input"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-13-16T00:00:00Z")),
    "error: invalid RFC3339 datetime: input is out of range"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-02-29T00:00:00Z")),
    "error: invalid RFC3339 datetime: input is out of range"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16X14:38:38Z")),
    "error: invalid RFC3339 datetime: input contains invalid characters"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38Zjunk")),
    "error: invalid RFC3339 datetime: trailing input"
  );
  assert.equal(
    call("datetime.to_millis", text("2026-09-16T14:38:38+05:60")),
    "error: invalid RFC3339 datetime: input is out of range"
  );
  assert.equal(
    call("datetime.to_millis", num(1)),
    "error: datetime must be RFC3339 text"
  );
});

test("to_timestamp formats", () => {
  const formats: ReadonlyArray<readonly [Value, string]> = [
    [NULL_VALUE, "2026-09-16T14:38:38.187Z"],
    [text(""), "2026-09-16T14:38:38.187Z"],
    [text("rfc3339_millis"), "2026-09-16T14:38:38.187Z"],
    [text("rfc3339"), "2026-09-16T14:38:38.187Z"],
  ];
  for (const [pattern, expected] of formats) {
    assert.equal(
      call("datetime.to_timestamp", num(SAMPLE_MILLIS), pattern),
      expected
    );
  }
  assert.equal(
    call("datetime.to_timestamp", num(SUNDAY_MILLIS), text("rfc3339")),
    "2021-01-03T00:00:00Z"
  );
  assert.equal(
    call("datetime.to_timestamp", num(SUNDAY_MILLIS)),
    "2021-01-03T00:00:00.000Z"
  );
  assert.equal(
    call("datetime.to_timestamp", num(-1)),
    "1969-12-31T23:59:59.999Z"
  );
  assert.equal(
    call("datetime.to_timestamp", num(SAMPLE_MILLIS), num(1)),
    "error: datetime format must be text or null"
  );
});

test("to_timestamp reads RFC3339 or millisecond text", () => {
  assert.equal(
    call("datetime.to_timestamp", text("2026-09-16T19:38:38.187+05:00")),
    "2026-09-16T14:38:38.187Z"
  );
  assert.equal(
    call("datetime.to_timestamp", text(` ${SAMPLE_MILLIS} `)),
    "2026-09-16T14:38:38.187Z"
  );
  assert.equal(
    call("datetime.to_timestamp", text("1.5")),
    "error: datetime.to_timestamp expects a datetime or millisecond timestamp"
  );
  assert.equal(
    call("datetime.to_timestamp", text("inf")),
    "error: invalid RFC3339 datetime: timestamp is outside the supported range"
  );
  assert.equal(
    call("datetime.to_timestamp", text("9000000000000000")),
    "error: timestamp is outside the supported range"
  );
});

test("to_timestamp reports the RFC3339 error for other text (intentional difference from live)", () => {
  // Live reports the fallback float error: "invalid RFC3339 datetime: invalid float literal".
  assert.equal(
    call("datetime.to_timestamp", text("abc")),
    "error: invalid RFC3339 datetime: premature end of input"
  );
  assert.equal(
    call("datetime.to_timestamp", text("2026-13-16T00:00:00Z")),
    "error: invalid RFC3339 datetime: input is out of range"
  );
});

test("to_timestamp rejects invalid timestamps", () => {
  assert.equal(
    call("datetime.to_timestamp", num(1.5)),
    "error: timestamp must be a whole millisecond value"
  );
  assert.equal(
    call("datetime.to_timestamp", num(MAX_TIMESTAMP_MILLIS + 1)),
    "error: timestamp is outside the supported range"
  );
  assert.equal(
    call("datetime.to_timestamp", booleanValue(true)),
    "error: datetime.to_timestamp expects a datetime or timestamp"
  );
  assert.equal(
    call("datetime.to_timestamp"),
    "error: datetime.to_timestamp expects one or two arguments"
  );
});

test("datetime.now returns the host clock (the bar time in a backtest)", () => {
  assert.equal(call("datetime.now"), `${SAMPLE_MILLIS}`);
  assert.equal(
    call("datetime.now", num(1)),
    "error: datetime.now expects no arguments"
  );
  const fractional = registry(() => 1.5).call("datetime.now", []);
  assert.deepEqual(fractional, {
    ok: false,
    message: "datetime.now clock must be whole milliseconds",
  });
  let bar = 1000;
  const moving = registry(() => bar);
  assert.deepEqual(moving.call("datetime.now", []), {
    ok: true,
    value: { type: "number", value: 1000 },
  });
  bar = 2000;
  assert.deepEqual(moving.call("datetime.now", []), {
    ok: true,
    value: { type: "number", value: 2000 },
  });
});

test("the representable range matches chrono", () => {
  assert.equal(MAX_TIMESTAMP_MILLIS, 8210266876799999);
  assert.equal(MIN_TIMESTAMP_MILLIS, -8334601228800000);
  assert.equal(dateTimeFromMillis(MAX_TIMESTAMP_MILLIS + 1), null);
  assert.equal(dateTimeFromMillis(MIN_TIMESTAMP_MILLIS - 1), null);
  assert.equal(dateTimeFromMillis(0.5), null);
  assert.equal(
    formatRfc3339(at(MAX_TIMESTAMP_MILLIS), "millis", true),
    "+262142-12-31T23:59:59.999Z"
  );
  assert.equal(
    formatRfc3339(at(MIN_TIMESTAMP_MILLIS), "millis", true),
    "-262143-01-01T00:00:00.000Z"
  );
  assert.equal(
    formatRfc3339(at(253402300800000), "millis", true),
    "+10000-01-01T00:00:00.000Z"
  );
  assert.equal(
    formatRfc3339(at(-62198755200000), "auto", false),
    "-0001-01-01T00:00:00+00:00"
  );
  assert.equal(
    timestampMillis(parsed("2026-09-16T14:38:38.187Z")),
    SAMPLE_MILLIS
  );
});

test("strftime: dates", () => {
  assert.equal(format(SAMPLE_MILLIS, "%Y-%m-%d"), "2026-09-16");
  assert.equal(
    format(SAMPLE_MILLIS, "%a %A %b %B %h"),
    "Wed Wednesday Sep September Sep"
  );
  assert.equal(format(SAMPLE_MILLIS, "%C %y %q %e %j"), "20 26 3 16 259");
  assert.equal(
    format(SAMPLE_MILLIS, "%U %W %G %g %V %u %w"),
    "37 37 2026 26 38 3 3"
  );
  assert.equal(
    format(SAMPLE_MILLIS, "%D|%x|%F|%v"),
    "09/16/26|09/16/26|2026-09-16|16-Sep-2026"
  );
  assert.equal(format(SUNDAY_MILLIS, "%G-W%V-%u"), "2020-W53-7");
  assert.equal(format(SUNDAY_MILLIS, "%U %W %j %w"), "01 00 003 0");
});

test("strftime: times, fractions and offsets", () => {
  assert.equal(
    format(SAMPLE_MILLIS, "%R|%T|%X|%r"),
    "14:38|14:38:38|14:38:38|02:38:38 PM"
  );
  assert.equal(format(SAMPLE_MILLIS, "%I|%l|%k|%p|%P"), "02| 2|14|PM|pm");
  assert.equal(
    format(SAMPLE_MILLIS, "%f|%.f|%.3f|%.6f|%.9f|%3f|%6f|%9f"),
    "187000000|.187|.187|.187000|.187000000|187|187000|187000000"
  );
  assert.equal(format(SAMPLE_MILLIS, "%s"), "1789569518");
  assert.equal(
    format(SAMPLE_MILLIS, "%Z %z %:z %::z %:::z"),
    "UTC +0000 +00:00 +00:00:00 +00"
  );
  assert.equal(format(SAMPLE_MILLIS, "%c"), "Wed Sep 16 14:38:38 2026");
  assert.equal(format(SAMPLE_MILLIS, "%+"), "2026-09-16T14:38:38.187+00:00");
  assert.equal(format(SAMPLE_MILLIS, "%t%n%%"), "\t\n%");
  assert.equal(format(SUNDAY_MILLIS, "%I %l %p %k|%.f|"), "12 12 AM  0||");
});

test("strftime: padding modifiers", () => {
  assert.equal(
    format(SUNDAY_MILLIS, "%d|%e|%-d|%_d|%0e|%-m|%_m|%-H"),
    "03| 3|3| 3|03|1| 1|0"
  );
});

test("strftime: years outside 0..=9999", () => {
  const year = -65291356800000;
  assert.equal(format(year, "%Y|%C|%y"), "-0099|-1|01");
  assert.equal(format(253402300800000, "%Y"), "+10000");
});

test("strftime: invalid formats fail instead of panicking (intentional difference from live)", () => {
  for (const pattern of ["%Q", "abc%", "%#z", "%-a", "%.x"]) {
    assert.equal(
      format(SAMPLE_MILLIS, pattern),
      `error: ${INVALID_FORMAT_MESSAGE}`,
      pattern
    );
  }
  assert.equal(
    call("datetime.to_timestamp", num(SAMPLE_MILLIS), text("%Q")),
    "error: invalid datetime format: bad or unsupported format string"
  );
});
