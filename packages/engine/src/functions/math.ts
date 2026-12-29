/**
 * `math.*` built-ins (Rust `quantflow/src/functions/math.rs`).
 *
 * - `abs`, `min`, `max`, `negate`, `round`, `floor`, `ceil`, `modulo`,
 *   `clamp` and `sign` accept numbers or decimals of one type and keep it.
 *   Number `round` rounds halves away from zero (Rust `f64::round`); decimal
 *   `round` is banker's rounding (rust_decimal `round`).
 * - The float functions accept `number` values only and fail on a non-finite
 *   result.
 *
 * Intentional difference from live: `math.negate` on a decimal negates it.
 * Live returns the value unchanged (`checked_sub(ZERO)`), which is a bug.
 */
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { roundHalfAwayFromZero } from "../value/rustFloat";
import { decimalValue, typeName } from "../value/value";
import { numberResult, oneArgument, sameNumericType } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

type NumberOperation = (value: number) => number;
type DecimalOperation = (value: Decimal) => Decimal;

/** Unary float functions: `number` in, finite `number` out. */
const UNARY_FLOAT_FUNCTIONS: ReadonlyArray<readonly [string, NumberOperation]> =
  [
    ["math.sqrt", Math.sqrt],
    ["math.log", Math.log],
    ["math.log10", Math.log10],
    ["math.exp", Math.exp],
    ["math.sin", Math.sin],
    ["math.cos", Math.cos],
    ["math.tan", Math.tan],
    ["math.asin", Math.asin],
    ["math.acos", Math.acos],
    ["math.atan", Math.atan],
    ["math.trunc", Math.trunc],
  ];

/** Binary float functions: two `number` values in, a finite `number` out. */
const BINARY_FLOAT_FUNCTIONS: ReadonlyArray<
  readonly [string, (left: number, right: number) => number]
> = [
  ["math.pow", Math.pow],
  ["math.atan2", Math.atan2],
];

/**
 * Names of the float-only functions; the static checker rejects decimal
 * arguments for them (Rust `is_float_function`).
 */
export const FLOAT_FUNCTION_NAMES: readonly string[] = [
  ...UNARY_FLOAT_FUNCTIONS.map(([name]) => name),
  ...BINARY_FLOAT_FUNCTIONS.map(([name]) => name),
];

export function registerMathFunctions(registry: FunctionRegistry): void {
  registry.register("math.abs", (args) =>
    unaryNumeric("math.abs", args, Math.abs, (value) => value.abs())
  );
  registry.register("math.min", (args) => extreme("math.min", args, true));
  registry.register("math.max", (args) => extreme("math.max", args, false));
  registry.register("math.negate", (args) =>
    unaryNumeric(
      "math.negate",
      args,
      (value) => -value,
      (value) => value.neg()
    )
  );
  registry.register("math.round", (args) =>
    unaryNumeric("math.round", args, roundHalfAwayFromZero, (value) =>
      value.round()
    )
  );
  registry.register("math.floor", (args) =>
    unaryNumeric("math.floor", args, Math.floor, (value) => value.floor())
  );
  registry.register("math.ceil", (args) =>
    unaryNumeric("math.ceil", args, Math.ceil, (value) => value.ceil())
  );
  registry.register("math.modulo", modulo);
  registry.register("math.clamp", clamp);
  registry.register("math.sign", sign);
  for (const [name, operation] of UNARY_FLOAT_FUNCTIONS) {
    registry.register(name, (args) => {
      const value = oneArgument(name, args);
      if (!value.ok) {
        return value;
      }
      const argument = floatArgument(name, value.value);
      return argument.ok
        ? floatResult(name, operation(argument.value))
        : argument;
    });
  }
  for (const [name, operation] of BINARY_FLOAT_FUNCTIONS) {
    registry.register(name, (args) => {
      const [left, right] = args;
      if (args.length !== 2 || left === undefined || right === undefined) {
        return fail(`${name} expects two arguments`);
      }
      const first = floatArgument(name, left);
      if (!first.ok) {
        return first;
      }
      const second = floatArgument(name, right);
      if (!second.ok) {
        return second;
      }
      return floatResult(name, operation(first.value, second.value));
    });
  }
}

function unaryNumeric(
  name: string,
  args: readonly Value[],
  numberOperation: NumberOperation,
  decimalOperation: DecimalOperation
): ValueResult<Value> {
  const value = oneArgument(name, args);
  if (!value.ok) {
    return value;
  }
  const operands = sameNumericType([value.value]);
  if (!operands.ok) {
    return operands;
  }
  if (operands.value.type === "number") {
    const [number] = operands.value.values;
    return number === undefined
      ? fail(`${name} expects one argument`)
      : numberResult(numberOperation(number));
  }
  const [decimal] = operands.value.values;
  return decimal === undefined
    ? fail(`${name} expects one argument`)
    : ok(decimalValue(decimalOperation(decimal)));
}

function floatArgument(name: string, value: Value): ValueResult<number> {
  switch (value.type) {
    case "number":
      return ok(value.value);
    case "decimal":
      return fail(
        `${name} accepts number values only; cast the decimal with number.from`
      );
    default:
      return fail(`${name} expects a number, got ${typeName(value)}`);
  }
}

function floatResult(name: string, value: number): ValueResult<Value> {
  return Number.isFinite(value)
    ? numberResult(value)
    : fail(`${name} is undefined for its input`);
}

function extreme(
  name: string,
  args: readonly Value[],
  minimum: boolean
): ValueResult<Value> {
  if (args.length === 0) {
    return fail(`${name} requires at least one argument`);
  }
  const operands = sameNumericType(args);
  if (!operands.ok) {
    return operands;
  }
  if (operands.value.type === "number") {
    const [first, ...rest] = operands.value.values;
    let result = first ?? 0;
    for (const value of rest) {
      result = minimum ? Math.min(result, value) : Math.max(result, value);
    }
    return numberResult(result);
  }
  const [first, ...rest] = operands.value.values;
  let result = first ?? Decimal.ZERO;
  for (const value of rest) {
    result = minimum ? Decimal.min(result, value) : Decimal.max(result, value);
  }
  return ok(decimalValue(result));
}

function modulo(args: readonly Value[]): ValueResult<Value> {
  if (args.length !== 2) {
    return fail("math.modulo expects two arguments");
  }
  const operands = sameNumericType(args);
  if (!operands.ok) {
    return operands;
  }
  if (operands.value.type === "number") {
    const [dividend, divisor] = operands.value.values;
    if (dividend === undefined || divisor === undefined) {
      return fail("math.modulo expects two arguments");
    }
    if (divisor === 0) {
      return fail("modulo by zero");
    }
    return numberResult(dividend % divisor);
  }
  const [dividend, divisor] = operands.value.values;
  if (dividend === undefined || divisor === undefined) {
    return fail("math.modulo expects two arguments");
  }
  const remainder = dividend.checkedRem(divisor);
  return remainder === null
    ? fail("modulo by zero")
    : ok(decimalValue(remainder));
}

const CLAMP_ORDER_ERROR = "math.clamp minimum cannot be greater than maximum";

function clamp(args: readonly Value[]): ValueResult<Value> {
  if (args.length !== 3) {
    return fail("math.clamp expects three arguments");
  }
  const operands = sameNumericType(args);
  if (!operands.ok) {
    return operands;
  }
  if (operands.value.type === "number") {
    const [value, low, high] = operands.value.values;
    if (value === undefined || low === undefined || high === undefined) {
      return fail("math.clamp expects three arguments");
    }
    if (low > high) {
      return fail(CLAMP_ORDER_ERROR);
    }
    return numberResult(value < low ? low : value > high ? high : value);
  }
  const [value, low, high] = operands.value.values;
  if (value === undefined || low === undefined || high === undefined) {
    return fail("math.clamp expects three arguments");
  }
  if (low.cmp(high) > 0) {
    return fail(CLAMP_ORDER_ERROR);
  }
  return ok(decimalValue(value.clamp(low, high)));
}

function sign(args: readonly Value[]): ValueResult<Value> {
  const value = oneArgument("math.sign", args);
  if (!value.ok) {
    return value;
  }
  const operands = sameNumericType([value.value]);
  if (!operands.ok) {
    return operands;
  }
  if (operands.value.type === "number") {
    const [number] = operands.value.values;
    if (number === undefined) {
      return fail("math.sign expects one argument");
    }
    return numberResult(number > 0 ? 1 : number < 0 ? -1 : 0);
  }
  const [decimal] = operands.value.values;
  if (decimal === undefined) {
    return fail("math.sign expects one argument");
  }
  return ok(
    decimalValue(
      decimal.isPositive()
        ? Decimal.ONE
        : decimal.isNegative()
          ? Decimal.NEGATIVE_ONE
          : Decimal.ZERO
    )
  );
}
