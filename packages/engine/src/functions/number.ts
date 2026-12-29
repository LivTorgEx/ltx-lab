/**
 * `number.from` (Rust `quantflow/src/functions/number.rs`).
 *
 * - A number or bigint is returned unchanged; a decimal converts with
 *   rust_decimal `to_f64`.
 * - Text is a JSON number token: text with `.`, `e` or `E` parses as a finite
 *   f64; integer text stays exact (a `bigint` beyond ±(2^53 - 1)).
 *
 * Intentional difference from live: text that is not a number at all
 * (`"abc"`) reports the float parse error, and `"inf"` reports that the
 * number must be finite. Live reports "JSON integer abc exceeds the 128-bit
 * range" for any text without `.`/`e`/`E`, which is misleading.
 */
import { fail, ok } from "../value/result";
import { integerValue, numberFromDecimal, typeName } from "../value/value";
import { oneArgument, parseRustF64 } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

const INTEGER_TEXT = /^[+-]?[0-9]+$/;

export function registerNumberFunctions(registry: FunctionRegistry): void {
  registry.register("number.from", (args) => {
    const argument = oneArgument("number.from", args);
    if (!argument.ok) {
      return argument;
    }
    const value = argument.value;
    switch (value.type) {
      case "number":
      case "bigint":
        return ok(value);
      case "decimal":
        return ok(numberFromDecimal(value.value));
      case "string": {
        const parsed = parseJsonNumber(value.value);
        return parsed.ok ? parsed : fail(`invalid number: ${parsed.message}`);
      }
      default:
        return fail(`cannot convert ${typeName(value)} to a number`);
    }
  });
}

/** Rust `ApiValue::parse_json_number` (see the module comment). */
export function parseJsonNumber(token: string): ValueResult<Value> {
  if (/[.eE]/.test(token) || !INTEGER_TEXT.test(token)) {
    const parsed = parseRustF64(token);
    if (!parsed.ok) {
      return fail(`invalid JSON number: ${parsed.message}`);
    }
    return Number.isFinite(parsed.value)
      ? ok({ type: "number", value: parsed.value })
      : fail("JSON number must be finite");
  }
  const digits = token.startsWith("+") ? token.slice(1) : token;
  const integer = integerValue(BigInt(digits));
  return integer === null
    ? fail(`JSON integer ${token} exceeds the 128-bit range`)
    : ok(integer);
}
