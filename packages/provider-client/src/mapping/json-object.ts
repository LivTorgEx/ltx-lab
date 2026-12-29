import type { JsonObject, JsonValue } from "../types/json";

/** Returns the value as a JSON object, or null for arrays and scalars. */
export function jsonObject(value: JsonValue | undefined): JsonObject | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}
