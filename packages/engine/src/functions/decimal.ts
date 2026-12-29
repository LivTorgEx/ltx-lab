/**
 * `decimal.*` built-ins (Rust `quantflow/src/functions/decimal.rs`).
 *
 * - `decimal.from(value)` accepts a decimal, a number or decimal text
 *   (`from_str_exact`, then `from_scientific`).
 * - `decimal.step_from_places(places)` turns 0..=28 places into the step text
 *   (`3` → `"0.001"`).
 *
 * Intentional differences from live:
 * - `decimal.from(number)` converts through the number's shortest text, so
 *   `decimal.from(0.1)` is `0.1`. Live keeps every binary digit
 *   (`from_f64_retain`, `0.1000000000000000055511151231`), which makes
 *   `decimal.from(0.1) == decimal.from("0.1")` false. Input defaults, schema
 *   bounds and the symbol functions already convert through text in live.
 * - `decimal.from(bigint)` converts the integer; live rejects it with
 *   "value is not a decimal".
 */
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import { decimalValue, stringValue, typeName } from "../value/value";
import {
  decimalFromNumberText,
  oneArgument,
  parseDecimalText,
} from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

const MAX_PLACES = 28;
const PLACES_ERROR = "decimal places must be an integer between 0 and 28";

export function registerDecimalFunctions(registry: FunctionRegistry): void {
  registry.register("decimal.from", (args) => {
    const value = oneArgument("decimal.from", args);
    if (!value.ok) {
      return value;
    }
    const decimal = decimalFromValue(value.value);
    return decimal.ok ? ok(decimalValue(decimal.value)) : decimal;
  });
  registry.register("decimal.step_from_places", (args) => {
    const value = oneArgument("decimal.step_from_places", args);
    if (!value.ok) {
      return value;
    }
    const places = placesValue(value.value);
    if (!places.ok) {
      return places;
    }
    const count = places.value;
    if (
      !count.isInteger() ||
      count.isNegative() ||
      count.cmp(new Decimal(BigInt(MAX_PLACES), 0)) > 0
    ) {
      return fail(PLACES_ERROR);
    }
    const digits = Number(count.truncToBigInt());
    return ok(stringValue(digits === 0 ? "1" : `0.${"0".repeat(digits - 1)}1`));
  });
}

function decimalFromValue(value: Value): ValueResult<Decimal> {
  switch (value.type) {
    case "decimal":
      return ok(value.value);
    case "number": {
      const decimal = decimalFromNumberText(value.value);
      return decimal === null
        ? fail("number is outside the supported Decimal range")
        : ok(decimal);
    }
    case "bigint": {
      const decimal = Decimal.fromBigInt(value.value);
      return decimal === null
        ? fail("number is outside the supported Decimal range")
        : ok(decimal);
    }
    case "string": {
      const parsed = parseDecimalText(value.value);
      return parsed.ok ? parsed : fail(`invalid decimal: ${parsed.message}`);
    }
    default:
      return fail("value is not a decimal");
  }
}

function placesValue(value: Value): ValueResult<Decimal> {
  switch (value.type) {
    case "number": {
      const parsed = parseDecimalText(formatF64(value.value));
      return parsed.ok
        ? parsed
        : fail(`invalid decimal places: ${parsed.message}`);
    }
    case "decimal":
      return ok(value.value);
    case "string": {
      const parsed = parseDecimalText(value.value);
      return parsed.ok
        ? parsed
        : fail(`invalid decimal places: ${parsed.message}`);
    }
    default:
      return fail(
        `decimal places must be numeric text or a number, got ${typeName(value)}`
      );
  }
}
