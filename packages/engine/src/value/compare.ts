/**
 * Equality and ordering of values (Rust `PartialEq for ApiValue` and the
 * QuantFlow comparison operators).
 *
 * - Equality is deep; different variants are never equal (`number` 5 is not
 *   `bigint` 5); decimals compare numerically (`1.5 == 1.50`); objects compare
 *   by key set, not by key order.
 * - String ordering is by Unicode code point, which equals the UTF-8 byte
 *   order Rust uses. JavaScript `<` compares UTF-16 units and differs for
 *   characters above U+FFFF versus U+E000..U+FFFF.
 */
import { assertNever } from "../assertNever";
import { fail, ok } from "./result";
import { typeName } from "./value";
import type { Ordering } from "./ordering";
import type { ValueResult } from "./result";
import type { Value } from "./value";

/** Orders strings by code point (= UTF-8 byte order). */
export function compareCodePoints(left: string, right: string): Ordering {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftUnit = left.charCodeAt(index);
    const rightUnit = right.charCodeAt(index);
    if (leftUnit !== rightUnit) {
      return codePointOrderKey(leftUnit) < codePointOrderKey(rightUnit)
        ? -1
        : 1;
    }
  }
  return left.length < right.length ? -1 : left.length > right.length ? 1 : 0;
}

/**
 * Maps a UTF-16 unit so that surrogates (which encode code points above
 * U+FFFF) sort after every other BMP unit. At the first differing unit this
 * gives code point order.
 */
function codePointOrderKey(unit: number): number {
  if (unit >= 0xe000) {
    return unit - 0x800;
  }
  if (unit >= 0xd800) {
    return unit + 0x2000;
  }
  return unit;
}

export function compareNumbers(left: number, right: number): Ordering {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Deep structural equality (Rust `ApiValue == ApiValue`). */
export function valuesEqual(left: Value, right: Value): boolean {
  switch (left.type) {
    case "null":
      return right.type === "null";
    case "boolean":
      return right.type === "boolean" && left.value === right.value;
    case "number":
      return right.type === "number" && left.value === right.value;
    case "bigint":
      return right.type === "bigint" && left.value === right.value;
    case "decimal":
      return right.type === "decimal" && left.value.equals(right.value);
    case "string":
      return right.type === "string" && left.value === right.value;
    case "array":
      return (
        right.type === "array" &&
        left.items.length === right.items.length &&
        left.items.every((item, index) => {
          const other = right.items[index];
          return other !== undefined && valuesEqual(item, other);
        })
      );
    case "object": {
      if (right.type !== "object" || left.entries.size !== right.entries.size) {
        return false;
      }
      for (const [key, item] of left.entries) {
        const other = right.entries.get(key);
        if (other === undefined || !valuesEqual(item, other)) {
          return false;
        }
      }
      return true;
    }
    default:
      return assertNever(left);
  }
}

/**
 * The type check every binary operator applies first; null when both values
 * have the same type name.
 */
export function sameTypeError(left: Value, right: Value): string | null {
  const leftName = typeName(left);
  const rightName = typeName(right);
  return leftName === rightName
    ? null
    : `cannot use ${leftName} and ${rightName} together; cast explicitly`;
}

/**
 * The `==` operator: `null` compares with any type, otherwise both sides
 * must have the same type. `!=` is the negation of a successful result.
 */
export function checkedEquals(left: Value, right: Value): ValueResult<boolean> {
  if (left.type !== "null" && right.type !== "null") {
    const error = sameTypeError(left, right);
    if (error !== null) {
      return fail(error);
    }
  }
  return ok(valuesEqual(left, right));
}

/**
 * The `<`, `<=`, `>`, `>=` operators: same type required; strings order by
 * code point, decimals numerically, numbers as f64. Every other type is an
 * error.
 */
export function orderValues(left: Value, right: Value): ValueResult<Ordering> {
  const error = sameTypeError(left, right);
  if (error !== null) {
    return fail(error);
  }
  if (left.type === "string" && right.type === "string") {
    return ok(compareCodePoints(left.value, right.value));
  }
  if (left.type === "decimal" && right.type === "decimal") {
    return ok(left.value.cmp(right.value));
  }
  if (left.type === "number" && right.type === "number") {
    return ok(compareNumbers(left.value, right.value));
  }
  return fail("arithmetic and ordering require numbers");
}
