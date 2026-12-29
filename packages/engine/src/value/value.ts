/**
 * Runtime values of QuantFlow programs (Rust `ApiValue`).
 *
 * - `number` is always a finite f64 (Rust `ApiNumber`).
 * - `bigint` is an exact integer beyond ±(2^53 - 1), within the i128 range.
 * - `decimal` is a 96-bit `Decimal`.
 * - `object` keeps insertion order (Rust uses a HashMap with undefined order).
 *
 * Values have value semantics: arrays and maps are read-only, so an update
 * builds a new value instead of changing one that another variable shares.
 */
import { assertNever } from "../assertNever";
import { Decimal } from "./decimal";

export type NullValue = { readonly type: "null" };
export type BooleanValue = {
  readonly type: "boolean";
  readonly value: boolean;
};
export type NumberValue = { readonly type: "number"; readonly value: number };
export type BigIntValue = { readonly type: "bigint"; readonly value: bigint };
export type DecimalValue = {
  readonly type: "decimal";
  readonly value: Decimal;
};
export type StringValue = { readonly type: "string"; readonly value: string };
export type ArrayValue = {
  readonly type: "array";
  readonly items: readonly Value[];
};
export type ObjectValue = {
  readonly type: "object";
  readonly entries: ReadonlyMap<string, Value>;
};

export type Value =
  | NullValue
  | BooleanValue
  | NumberValue
  | BigIntValue
  | DecimalValue
  | StringValue
  | ArrayValue
  | ObjectValue;

export type ValueType = Value["type"];

/** Rust `ApiValue::type_name`, used in error messages. */
export type ValueTypeName =
  | "null"
  | "boolean"
  | "number"
  | "bigint"
  | "Decimal"
  | "string"
  | "array"
  | "object";

/** Largest integer magnitude a `number` holds exactly (2^53 - 1). */
export const MAX_EXACT_INTEGER = Number.MAX_SAFE_INTEGER;

const I128_MAX = BigInt("170141183460469231730687303715884105727");
const I128_MIN = -I128_MAX - BigInt(1);
const MAX_EXACT_INTEGER_N = BigInt(MAX_EXACT_INTEGER);
const TWO_POW_127 = 2 ** 127;

export const NULL_VALUE: NullValue = { type: "null" };
export const TRUE_VALUE: BooleanValue = { type: "boolean", value: true };
export const FALSE_VALUE: BooleanValue = { type: "boolean", value: false };

export function booleanValue(value: boolean): BooleanValue {
  return value ? TRUE_VALUE : FALSE_VALUE;
}

/** A `number` value, or null for NaN and infinities (Rust `from_f64`). */
export function finiteNumber(value: number): NumberValue | null {
  return Number.isFinite(value) ? { type: "number", value } : null;
}

export function stringValue(value: string): StringValue {
  return { type: "string", value };
}

export function decimalValue(value: Decimal): DecimalValue {
  return { type: "decimal", value };
}

export function arrayValue(items: readonly Value[]): ArrayValue {
  return { type: "array", items };
}

export function objectValue(
  entries: Iterable<readonly [string, Value]>
): ObjectValue {
  return { type: "object", entries: new Map(entries) };
}

export function emptyObject(): ObjectValue {
  return { type: "object", entries: new Map() };
}

/**
 * Rust `ApiValue::integer`: a `number` inside ±(2^53 - 1), a `bigint`
 * beyond it, null outside the i128 range.
 */
export function integerValue(value: bigint): NumberValue | BigIntValue | null {
  if (value < I128_MIN || value > I128_MAX) {
    return null;
  }
  const magnitude = value < BigInt(0) ? -value : value;
  if (magnitude <= MAX_EXACT_INTEGER_N) {
    return { type: "number", value: Number(value) };
  }
  return { type: "bigint", value };
}

/**
 * Rust `ApiNumber::from_decimal`: the decimal as an f64 (rust_decimal
 * `to_f64`). Always finite, since every decimal is below 2^96.
 */
export function numberFromDecimal(value: Decimal): NumberValue {
  return { type: "number", value: value.toNumber() };
}

export function typeName(value: Value): ValueTypeName {
  return value.type === "decimal" ? "Decimal" : value.type;
}

/**
 * Rust `ApiValue::as_i128`: a whole `number` (in the i128 range) or a
 * `bigint`; null otherwise.
 */
export function valueAsInteger(value: Value): bigint | null {
  switch (value.type) {
    case "number":
      return Number.isInteger(value.value) &&
        value.value >= -TWO_POW_127 &&
        value.value < TWO_POW_127
        ? BigInt(value.value)
        : null;
    case "bigint":
      return value.value;
    case "null":
    case "boolean":
    case "decimal":
    case "string":
    case "array":
    case "object":
      return null;
    default:
      return assertNever(value);
  }
}

/**
 * Rust `ApiValue::as_decimal`: a decimal as is, a `number` through
 * `Decimal.fromNumber`, a `bigint` when it fits 96 bits; null otherwise.
 */
export function valueAsDecimal(value: Value): Decimal | null {
  switch (value.type) {
    case "decimal":
      return value.value;
    case "number":
      return Decimal.fromNumber(value.value);
    case "bigint":
      return Decimal.fromBigInt(value.value);
    case "null":
    case "boolean":
    case "string":
    case "array":
    case "object":
      return null;
    default:
      return assertNever(value);
  }
}
