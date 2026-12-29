/**
 * JSON form of values, for fetched data and for `postMessage` payloads.
 *
 * `toJson` turns a decimal into its display string (scale kept, `"1.50"`) and
 * a bigint into its decimal digits, because a `Decimal` instance loses its
 * prototype in a structured clone and JSON has no bigint. `fromJson` reads
 * JSON numbers as `number` values and strings as strings; it never guesses
 * decimals.
 */
import { assertNever } from "../assertNever";
import { NULL_VALUE, booleanValue, stringValue } from "./value";
import type { Value } from "./value";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | JsonObject;

export type JsonObject = { [key: string]: JsonValue };

export function toJson(value: Value): JsonValue {
  switch (value.type) {
    case "null":
      return null;
    case "boolean":
      return value.value;
    case "number":
      return value.value;
    case "bigint":
      return value.value.toString();
    case "decimal":
      return value.value.toString();
    case "string":
      return value.value;
    case "array":
      return value.items.map(toJson);
    case "object":
      // `Object.fromEntries` defines own properties, so a key such as
      // "__proto__" stays an ordinary key.
      return Object.fromEntries(
        Array.from(value.entries, ([key, item]) => [key, toJson(item)])
      );
    default:
      return assertNever(value);
  }
}

/**
 * Converts parsed JSON into a value. A non-finite number (impossible from
 * `JSON.parse`) becomes null, as `JSON.stringify` would write it.
 */
export function fromJson(json: JsonValue): Value {
  if (json === null) {
    return NULL_VALUE;
  }
  switch (typeof json) {
    case "boolean":
      return booleanValue(json);
    case "number":
      return Number.isFinite(json)
        ? { type: "number", value: json }
        : NULL_VALUE;
    case "string":
      return stringValue(json);
    default:
      break;
  }
  if (Array.isArray(json)) {
    return { type: "array", items: json.map(fromJson) };
  }
  return {
    type: "object",
    entries: new Map(
      Object.entries(json).map(([key, item]): [string, Value] => [
        key,
        fromJson(item),
      ])
    ),
  };
}
