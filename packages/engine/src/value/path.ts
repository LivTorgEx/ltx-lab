/**
 * Path lookup, member and index access, and nested assignment on values,
 * with the live engine's error texts (Rust `ApiValue::get`,
 * `ApiValue::resolve_path`, QuantFlow member/index evaluation and
 * `set_nested`).
 */
import { fail, ok } from "./result";
import { emptyObject } from "./value";
import type { ValueResult } from "./result";
import type { ObjectValue, Value } from "./value";

/** Rust converts an index with `as_u64`, so 2^64 and above is not an index. */
const U64_LIMIT = 2 ** 64;

/**
 * One path segment (Rust `ApiValue::get`): an object key, or an array index
 * written as an unsigned integer (`items.0`). Undefined when missing.
 */
export function getMember(value: Value, segment: string): Value | undefined {
  switch (value.type) {
    case "object":
      return value.entries.get(segment);
    case "array": {
      const index = parseArrayIndex(segment);
      return index === null ? undefined : value.items[index];
    }
    default:
      return undefined;
  }
}

/**
 * Rust `ApiValue::resolve_path`: `$` is the root; leading `$.` prefixes are
 * stripped; empty segments are skipped.
 */
export function resolvePath(root: Value, path: string): ValueResult<Value> {
  if (path === "$") {
    return ok(root);
  }
  let rest = path;
  while (rest.startsWith("$.")) {
    rest = rest.slice(2);
  }
  return followSegments(root, path, rest.split("."), "$");
}

/**
 * Walks `segments` from `start`. `path` is the full path for the error text
 * and `resolvedBase` the name of `start` (`$` for the context, the variable
 * name for a variable path such as `state.levels.0`).
 */
export function followSegments(
  start: Value,
  path: string,
  segments: readonly string[],
  resolvedBase: string
): ValueResult<Value> {
  let current = start;
  let resolved = resolvedBase;
  for (const segment of segments) {
    if (segment === "") {
      continue;
    }
    const next = getMember(current, segment);
    if (next === undefined) {
      return fail(
        `context path is missing: ${path} (missing segment \`${segment}\` after \`${resolved}\`)`
      );
    }
    current = next;
    resolved = `${resolved}.${segment}`;
  }
  return ok(current);
}

/** The `value.name` operator: objects only; a missing key is an error. */
export function memberValue(
  container: Value,
  name: string
): ValueResult<Value> {
  if (container.type !== "object") {
    return fail("property access requires an object");
  }
  const member = container.entries.get(name);
  return member === undefined
    ? fail(`object has no property ${name}`)
    : ok(member);
}

/**
 * The `value[index]` operator: the index must be a non-negative whole
 * number, the container an array, and the index in range.
 */
export function indexValue(container: Value, index: Value): ValueResult<Value> {
  if (
    index.type !== "number" ||
    !Number.isInteger(index.value) ||
    index.value < 0 ||
    index.value >= U64_LIMIT
  ) {
    return fail("array index must be a non-negative integer");
  }
  if (container.type !== "array") {
    return fail("indexing requires an array");
  }
  const item = container.items[index.value];
  return item === undefined
    ? fail("array index is outside the available values")
    : ok(item);
}

/**
 * Rust `set_nested`: sets `keys` inside `target`, creating missing objects on
 * the way. Returns the updated copy; `target` itself is not changed.
 */
export function assignNested(
  target: Value,
  keys: readonly string[],
  replacement: Value
): ValueResult<Value> {
  const key = keys[0];
  if (key === undefined) {
    return fail("assignment target cannot be empty");
  }
  if (target.type !== "object") {
    return fail(`cannot assign through non-object field '${key}'`);
  }
  const entries = new Map(target.entries);
  const rest = keys.slice(1);
  if (rest.length === 0) {
    entries.set(key, replacement);
    return ok(withEntries(entries));
  }
  const child = target.entries.get(key) ?? emptyObject();
  const updated = assignNested(child, rest, replacement);
  if (!updated.ok) {
    return updated;
  }
  entries.set(key, updated.value);
  return ok(withEntries(entries));
}

function withEntries(entries: ReadonlyMap<string, Value>): ObjectValue {
  return { type: "object", entries };
}

/** Rust `usize::from_str`: an optional `+` followed by ASCII digits. */
function parseArrayIndex(segment: string): number | null {
  if (!/^\+?[0-9]+$/.test(segment)) {
    return null;
  }
  const index = Number(segment.startsWith("+") ? segment.slice(1) : segment);
  return Number.isSafeInteger(index) ? index : null;
}
