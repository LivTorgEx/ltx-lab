/**
 * Parsed JSON. `JSON.parse` results are typed as this union and narrowed with
 * `typeof` / `Array.isArray` checks, never with assertions.
 */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | JsonObject;

export type JsonObject = { [key: string]: JsonValue };

/** The JSON object of `value`, or `null` when it is not an object. */
export function jsonObject(value: JsonValue | undefined): JsonObject | null {
  if (
    value === undefined ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }
  return value;
}
