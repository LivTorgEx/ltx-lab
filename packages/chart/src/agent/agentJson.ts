import { jsonObject, type JsonValue } from "../types/client/json";

/**
 * `value` merged over `current`: objects key by key (deeply), anything else replaced. An
 * assistant that sets a part of a value (a line's colour) keeps its other parts.
 */
export function mergedJson(
  current: JsonValue | undefined,
  value: JsonValue
): JsonValue {
  const base = jsonObject(current);
  const patch = jsonObject(value);
  if (base === null || patch === null) {
    return value;
  }
  const merged = { ...base };
  Object.entries(patch).forEach(([key, item]) => {
    merged[key] = mergedJson(base[key], item);
  });
  return merged;
}

/**
 * Whether `stored` holds `value`: equal numbers, strings, flags and nulls; an object whose
 * keys all hold their values (in any key order, other keys allowed); an array of the same
 * length whose items hold theirs. A value a decoder refused (dropped or set back to its
 * default) is not held.
 */
export function jsonHolds(
  stored: JsonValue | undefined,
  value: JsonValue
): boolean {
  if (stored === undefined) {
    return false;
  }
  if (Array.isArray(value)) {
    return (
      Array.isArray(stored) &&
      stored.length === value.length &&
      value.every((item, index) => jsonHolds(stored[index], item))
    );
  }
  const object = jsonObject(value);
  if (object !== null) {
    const holder = jsonObject(stored);
    return (
      holder !== null &&
      Object.entries(object).every(([key, item]) =>
        jsonHolds(holder[key], item)
      )
    );
  }
  return stored === value;
}

/** Parsed JSON of `value` (a stored value that is plain JSON already). */
export function toJson(value: object): JsonValue {
  const parsed: JsonValue = JSON.parse(JSON.stringify(value));
  return parsed;
}
