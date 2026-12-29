/**
 * `array.*` built-ins (Rust `quantflow/src/functions/array.rs`).
 *
 * - `array.range(start, end[, step])`: integers from `start` up to, not
 *   including, `end`; at most `MAX_PROGRAM_LOOP_ITERATIONS` items.
 * - `array.new(...)`: its arguments as an array.
 * - `array.find` / `array.filter(items, "dotted.path", expected, ...)`: exact
 *   equality per field; comparing different non-null types is an error.
 * - `array.first_field(items, field)`: the field of the first item, or null.
 */
import { MAX_PROGRAM_LOOP_ITERATIONS } from "../runtime/execution";
import { valuesEqual } from "../value/compare";
import { getMember, resolvePath } from "../value/path";
import { fail, ok } from "../value/result";
import { NULL_VALUE, arrayValue, integerValue, typeName } from "../value/value";
import { stringArgument } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

type Criterion = { readonly path: string; readonly expected: Value };

const MAX_EXACT_RANGE_BOUND = 2 ** 53;

export function registerArrayFunctions(registry: FunctionRegistry): void {
  registry.register("array.range", range);
  registry.register("array.new", (args) => ok(arrayValue([...args])));
  registry.register("array.find", (args) => {
    const matching = matchingArguments("array.find", args);
    if (!matching.ok) {
      return matching;
    }
    for (const item of matching.value.items) {
      const matched = matchesCriteria(item, matching.value.criteria);
      if (!matched.ok) {
        return matched;
      }
      if (matched.value) {
        return ok(item);
      }
    }
    return ok(NULL_VALUE);
  });
  registry.register("array.filter", (args) => {
    const matching = matchingArguments("array.filter", args);
    if (!matching.ok) {
      return matching;
    }
    const filtered: Value[] = [];
    for (const item of matching.value.items) {
      const matched = matchesCriteria(item, matching.value.criteria);
      if (!matched.ok) {
        return matched;
      }
      if (matched.value) {
        filtered.push(item);
      }
    }
    return ok(arrayValue(filtered));
  });
  registry.register("array.first_field", (args) => {
    const [items, field] = args;
    if (args.length !== 2 || items === undefined || field === undefined) {
      return fail("array.first_field expects two arguments");
    }
    if (items.type !== "array") {
      return fail("array.first_field expects an array");
    }
    const name = stringArgument(field, "array.first_field field");
    if (!name.ok) {
      return name;
    }
    const [first] = items.items;
    return ok(
      (first === undefined ? undefined : getMember(first, name.value)) ??
        NULL_VALUE
    );
  });
}

function range(args: readonly Value[]): ValueResult<Value> {
  const [startValue, endValue, stepValue] = args;
  if (
    (args.length !== 2 && args.length !== 3) ||
    startValue === undefined ||
    endValue === undefined
  ) {
    return fail("array.range expects start, end, and an optional step");
  }
  const start = integerArgument(startValue, "array.range start");
  if (!start.ok) {
    return start;
  }
  const end = integerArgument(endValue, "array.range end");
  if (!end.ok) {
    return end;
  }
  let step = BigInt(1);
  if (stepValue !== undefined) {
    const parsed = integerArgument(stepValue, "array.range step");
    if (!parsed.ok) {
      return parsed;
    }
    step = parsed.value;
  }
  const zero = BigInt(0);
  if (step === zero) {
    return fail("array.range step cannot be zero");
  }
  const span = step > zero ? end.value - start.value : start.value - end.value;
  const stride = step > zero ? step : -step;
  const length = span <= zero ? zero : (span - BigInt(1)) / stride + BigInt(1);
  if (length > BigInt(MAX_PROGRAM_LOOP_ITERATIONS)) {
    return fail(
      `array.range produces ${length} items; maximum is ${MAX_PROGRAM_LOOP_ITERATIONS}`
    );
  }
  const items: Value[] = [];
  for (let position = zero; position < length; position += BigInt(1)) {
    const item = integerValue(start.value + position * step);
    if (item === null) {
      return fail("array.range item is outside the supported range");
    }
    items.push(item);
  }
  return ok(arrayValue(items));
}

/** A whole number within ±2^53 (Rust `array.rs` `integer_argument`). */
function integerArgument(value: Value, name: string): ValueResult<bigint> {
  if (value.type !== "number") {
    return fail(`${name}: expected a number, got ${typeName(value)}`);
  }
  if (
    !Number.isInteger(value.value) ||
    Math.abs(value.value) > MAX_EXACT_RANGE_BOUND
  ) {
    return fail(`${name} must be an integer`);
  }
  return ok(BigInt(value.value));
}

function matchingArguments(
  name: string,
  args: readonly Value[]
): ValueResult<{ items: readonly Value[]; criteria: readonly Criterion[] }> {
  const [items, ...pairs] = args;
  if (items === undefined || args.length < 3 || pairs.length % 2 !== 0) {
    return fail(
      `${name} expects an array followed by one or more field/value pairs`
    );
  }
  if (items.type !== "array") {
    return fail(`${name} expects an array as its first argument`);
  }
  const criteria: Criterion[] = [];
  for (let index = 0; index + 1 < pairs.length; index += 2) {
    const field = pairs[index];
    const expected = pairs[index + 1];
    if (field === undefined || expected === undefined) {
      break;
    }
    const path = stringArgument(field, "array match field");
    if (!path.ok) {
      return path;
    }
    if (!validFieldPath(path.value)) {
      return fail(`${name} field path is invalid: ${path.value}`);
    }
    criteria.push({ path: path.value, expected });
  }
  return ok({ items: items.items, criteria });
}

function matchesCriteria(
  item: Value,
  criteria: readonly Criterion[]
): ValueResult<boolean> {
  for (const { path, expected } of criteria) {
    const actual = resolvePath(item, path);
    if (!actual.ok) {
      return ok(false);
    }
    const actualType = typeName(actual.value);
    const expectedType = typeName(expected);
    if (
      actualType !== expectedType &&
      actual.value.type !== "null" &&
      expected.type !== "null"
    ) {
      return fail(
        `cannot compare ${actualType} and ${expectedType}; cast explicitly`
      );
    }
    if (!valuesEqual(actual.value, expected)) {
      return ok(false);
    }
  }
  return ok(true);
}

/** Dot-separated, non-empty parts of ASCII letters, digits, `_` and `-`. */
function validFieldPath(path: string): boolean {
  return path
    .split(".")
    .every((part) => part.length > 0 && /^[A-Za-z0-9_-]+$/.test(part));
}
