/**
 * Argument helpers shared by the built-in namespaces (Rust
 * `quantflow::functions` helpers). Error texts match the live engine so a
 * program reports the same message in the browser and in a live bot.
 */
import { assertNever } from "../assertNever";
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import { typeName } from "../value/value";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

/** The single argument of a one-argument function. */
export function oneArgument(
  name: string,
  args: readonly Value[]
): ValueResult<Value> {
  const [first] = args;
  if (args.length !== 1 || first === undefined) {
    return fail(`${name} expects one argument`);
  }
  return ok(first);
}

/** Rust `functions::string_argument`: `<name> must be a string`. */
export function stringArgument(
  value: Value,
  name: string
): ValueResult<string> {
  return value.type === "string"
    ? ok(value.value)
    : fail(`${name} must be a string`);
}

/** Rust `str::to_ascii_lowercase`: only `A`-`Z` change. */
export function asciiLowercase(text: string): string {
  return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** Operands of one numeric type (Rust `require_same_numeric_type`). */
export type NumericOperands =
  | { readonly type: "number"; readonly values: readonly number[] }
  | { readonly type: "decimal"; readonly values: readonly Decimal[] };

function numericTypeError(value: Value): string {
  return `expected a number or decimal, got ${typeName(value)}`;
}

const MIXED_NUMERIC_TYPES =
  "number and decimal values cannot be used together; cast explicitly";

/**
 * All values as numbers or all as decimals. Errors in live order: the first
 * value's type, then each later value's type, then a mixed-type error.
 */
export function sameNumericType(
  values: readonly Value[]
): ValueResult<NumericOperands> {
  const [first] = values;
  if (first === undefined) {
    return fail("at least one numeric value is required");
  }
  switch (first.type) {
    case "number": {
      const numbers: number[] = [];
      for (const value of values) {
        if (value.type === "number") {
          numbers.push(value.value);
        } else if (value.type === "decimal") {
          return fail(MIXED_NUMERIC_TYPES);
        } else {
          return fail(numericTypeError(value));
        }
      }
      return ok({ type: "number", values: numbers });
    }
    case "decimal": {
      const decimals: Decimal[] = [];
      for (const value of values) {
        if (value.type === "decimal") {
          decimals.push(value.value);
        } else if (value.type === "number") {
          return fail(MIXED_NUMERIC_TYPES);
        } else {
          return fail(numericTypeError(value));
        }
      }
      return ok({ type: "decimal", values: decimals });
    }
    default:
      return fail(numericTypeError(first));
  }
}

/** Rust `functions::number`: a finite f64 result. */
export function numberResult(value: number): ValueResult<Value> {
  return Number.isFinite(value)
    ? ok({ type: "number", value })
    : fail("numeric result is outside the supported range");
}

/** Rust `functions::scalar_text`: the text of a scalar value. */
export function scalarText(value: Value): ValueResult<string> {
  switch (value.type) {
    case "string":
      return ok(value.value);
    case "number":
      return ok(formatF64(value.value));
    case "bigint":
      return ok(value.value.toString());
    case "decimal":
      return ok(value.value.toString());
    case "boolean":
      return ok(value.value ? "true" : "false");
    case "null":
    case "array":
    case "object":
      return fail("value must be scalar text");
    default:
      return assertNever(value);
  }
}

/**
 * Rust `{:?}` of a string, used where live messages quote user text. Quotes
 * and backslashes are escaped, `\0 \t \r \n` use short escapes and other
 * control characters print as `\u{..}`.
 */
export function rustDebugString(text: string): string {
  let result = '"';
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    switch (char) {
      case '"':
        result += '\\"';
        break;
      case "\\":
        result += "\\\\";
        break;
      case "\0":
        result += "\\0";
        break;
      case "\t":
        result += "\\t";
        break;
      case "\r":
        result += "\\r";
        break;
      case "\n":
        result += "\\n";
        break;
      default:
        result +=
          codePoint < 0x20 ||
          (codePoint >= 0x7f && codePoint <= 0x9f) ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
            ? `\\u{${codePoint.toString(16)}}`
            : char;
    }
  }
  return `${result}"`;
}

const RUST_FLOAT_SYNTAX =
  /^[+-]?(?:inf|infinity|nan|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)$/i;

/**
 * Rust `str::parse::<f64>`: optional sign, digits with an optional point,
 * optional exponent, or `inf`/`infinity`/`nan` in any case. No surrounding
 * whitespace. Overflow gives an infinity, as in Rust.
 */
export function parseRustF64(text: string): ValueResult<number> {
  if (text.length === 0) {
    return fail("cannot parse float from empty string");
  }
  if (!RUST_FLOAT_SYNTAX.test(text)) {
    return fail("invalid float literal");
  }
  const negative = text.startsWith("-");
  const unsigned = /^[+-]/.test(text) ? text.slice(1) : text;
  const lower = unsigned.toLowerCase();
  if (lower === "inf" || lower === "infinity") {
    return ok(negative ? -Infinity : Infinity);
  }
  if (lower === "nan") {
    return ok(NaN);
  }
  const magnitude = Number(unsigned);
  return ok(negative ? -magnitude : magnitude);
}

/**
 * A number as a decimal through its shortest round-trip text (Rust
 * `Decimal::from_str(&number.to_string())`), so `0.1` stays `0.1`. Digits
 * beyond 28 fractional places are rounded; null when the integer part does
 * not fit.
 */
export function decimalFromNumberText(value: number): Decimal | null {
  const parsed = Decimal.parse(formatF64(value));
  return parsed.ok ? parsed.value : null;
}

/**
 * Rust `Decimal::from_str_exact(text).or_else(|_| from_scientific(text))`:
 * the error is the one of the scientific parse.
 */
export function parseDecimalText(text: string): ValueResult<Decimal> {
  const exact = Decimal.parseExact(text);
  return exact.ok ? exact : Decimal.parseScientific(text);
}
