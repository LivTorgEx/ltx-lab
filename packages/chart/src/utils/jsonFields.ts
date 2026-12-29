import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";

/**
 * Field readers of the stored settings decoders. Each reads one field of a stored JSON object
 * (`null` when the stored value is not an object) and gives the fallback, or `null`, when the
 * field is missing or invalid.
 */
export type JsonFields = JsonObject | null;

/** A numeric field's valid values: `min` to `max`, whole numbers only when `integer`. */
export type JsonNumberRange = { min: number; max: number; integer: boolean };

/** The object stored in `key`. */
export function jsonChild(item: JsonFields, key: string): JsonFields {
  return jsonObject(item?.[key]);
}

export function jsonFlag(
  item: JsonFields,
  key: string,
  fallback: boolean
): boolean {
  const value = item?.[key];
  return typeof value === "boolean" ? value : fallback;
}

/** The stored value when it is one of `values`. */
export function jsonChoice<T extends string | number>(
  values: readonly T[],
  item: JsonFields,
  key: string,
  fallback: T
): T {
  const value = item?.[key];
  return values.find((entry) => entry === value) ?? fallback;
}

/** The stored finite number when it is in `range`, else `null`. */
export function jsonNumber(
  item: JsonFields,
  key: string,
  range: JsonNumberRange
): number | null {
  const value = item?.[key];
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= range.min &&
    value <= range.max &&
    (!range.integer || Number.isInteger(value))
    ? value
    : null;
}

export function jsonAmount(
  item: JsonFields,
  key: string,
  range: JsonNumberRange,
  fallback: number
): number {
  return jsonNumber(item, key, range) ?? fallback;
}

/** The stored array of finite numbers, or `null` when it is not one. */
export function jsonNumbers(value: JsonValue | undefined): number[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const numbers: number[] = [];
  for (const item of value) {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      return null;
    }
    numbers.push(item);
  }
  return numbers;
}
