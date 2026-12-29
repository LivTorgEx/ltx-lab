/**
 * Static expression types and operator rules (Rust
 * `quantflow::validation::types`).
 *
 * Types are inferred only from literals, typed built-in results, known
 * variables and arithmetic; everything else is unknown (null) and passes.
 * Known types must follow the runtime rules: booleans for logic, one numeric
 * type for arithmetic, same types for comparisons, number-only float
 * functions, and the argument types of the typed built-ins.
 */
import { assertNever } from "../assertNever";
import { FLOAT_FUNCTION_NAMES } from "../functions/math";
import type {
  BinaryOperator,
  CallExpression,
  Expression,
  Literal,
} from "../syntax/ast";

export type ExpressionType =
  | "null"
  | "boolean"
  | "number"
  | "decimal"
  | "string"
  | "array"
  | "object";

/** Known types of variables (and, in the script form, assigned paths). */
export type VariableTypes = ReadonlyMap<string, ExpressionType>;

const FLOAT_FUNCTIONS: ReadonlySet<string> = new Set(FLOAT_FUNCTION_NAMES);

/** Numeric `math.*` functions that keep the type of their arguments. */
const TYPE_PRESERVING_MATH_FUNCTIONS: ReadonlySet<string> = new Set([
  "math.abs",
  "math.min",
  "math.max",
  "math.negate",
  "math.round",
  "math.floor",
  "math.ceil",
  "math.modulo",
  "math.clamp",
  "math.sign",
]);

const STRING_ARGUMENT: readonly ExpressionType[] = ["string"];
const STRING_OR_NULL_ARGUMENT: readonly ExpressionType[] = ["string", "null"];
const SCALAR_ARGUMENT: readonly ExpressionType[] = [
  "boolean",
  "number",
  "decimal",
  "string",
];
const NUMERIC_CAST_ARGUMENT: readonly ExpressionType[] = [
  "number",
  "decimal",
  "string",
];
const TIMESTAMP_ARGUMENT: readonly ExpressionType[] = ["number", "string"];
const ARRAY_ARGUMENT: readonly ExpressionType[] = ["array"];
const OBJECT_ARGUMENT: readonly ExpressionType[] = ["object"];
const NUMERIC_ARGUMENT: readonly ExpressionType[] = ["number", "decimal"];
const INDEX_ARGUMENT: readonly ExpressionType[] = ["number"];

export function isNumericType(type: ExpressionType): boolean {
  return type === "number" || type === "decimal";
}

/** Rust `is_float_function`. */
export function isFloatFunction(name: string): boolean {
  return FLOAT_FUNCTIONS.has(name);
}

/** Rust `expression_type`; null means the type is not known statically. */
export function expressionType(
  expression: Expression,
  variables: VariableTypes
): ExpressionType | null {
  switch (expression.kind) {
    case "literal":
      return literalType(expression.literal);
    case "struct":
      return "object";
    case "array":
      return "array";
    case "path":
      return expression.path.startsWith("$.") || expression.path === "$"
        ? null
        : (variables.get(expression.path) ?? null);
    case "call":
      return callType(expression, variables);
    case "index":
    case "member":
      return null;
    case "unary": {
      const operator = expression.operator;
      switch (operator) {
        case "not":
          return "boolean";
        case "negate":
          return expressionType(expression.operand, variables);
        default:
          return assertNever(operator);
      }
    }
    case "binary": {
      if (!isArithmetic(expression.operator)) {
        return "boolean";
      }
      const left = expressionType(expression.left, variables);
      const right = expressionType(expression.right, variables);
      // Arithmetic only succeeds on two numbers or two decimals, so one known
      // numeric side gives the type (live leaves it unknown).
      if (left === null) {
        return right !== null && isNumericType(right) ? right : null;
      }
      if (right === null) {
        return isNumericType(left) ? left : null;
      }
      return right === left ? left : null;
    }
    case "conditional": {
      const valueType = expressionType(expression.valueIfTrue, variables);
      if (valueType === null) {
        return null;
      }
      return expressionType(expression.valueIfFalse, variables) === valueType
        ? valueType
        : null;
    }
    default:
      return assertNever(expression);
  }
}

function literalType(literal: Literal): ExpressionType {
  switch (literal.kind) {
    case "null":
      return "null";
    case "boolean":
      return "boolean";
    case "number":
      return "number";
    case "string":
      return "string";
    default:
      return assertNever(literal);
  }
}

function isArithmetic(operator: BinaryOperator): boolean {
  switch (operator) {
    case "add":
    case "subtract":
    case "multiply":
    case "divide":
      return true;
    case "or":
    case "and":
    case "equal":
    case "not_equal":
    case "greater":
    case "greater_equal":
    case "less":
    case "less_equal":
      return false;
    default:
      return assertNever(operator);
  }
}

function callType(
  call: CallExpression,
  variables: VariableTypes
): ExpressionType | null {
  switch (call.function) {
    case "decimal.from":
    case "input.decimal":
      return "decimal";
    case "input.bool":
      return "boolean";
    case "input.string":
      return "string";
    case "number.from":
    case "input.number":
    case "datetime.now":
    case "datetime.to_millis":
    case "str.len":
    case "str.find":
      return "number";
    case "datetime.to_timestamp":
    case "decimal.step_from_places":
      return "string";
    case "runtime.set":
    case "cursor.set":
      return "null";
    case "boolean.to_boolean":
    case "str.is_empty":
    case "str.startswith":
    case "str.endswith":
    case "str.contains":
      return "boolean";
    case "math.abs":
    case "math.min":
    case "math.max":
    case "math.negate":
    case "math.round":
    case "math.floor":
    case "math.ceil":
    case "math.modulo":
    case "math.clamp":
    case "math.sign":
    case "symbol.round_price":
    case "symbol.round_qty":
    case "symbol.contract_to_quantity": {
      const first = call.arguments[0];
      return first === undefined ? null : expressionType(first, variables);
    }
    case "str.to_text":
    case "str.lower_ascii":
    case "str.trim":
    case "str.concat":
    case "str.upper":
    case "str.lower":
    case "str.capitalize":
    case "str.strip":
    case "str.lstrip":
    case "str.rstrip":
    case "str.replace":
    case "str.join":
    case "symbols.get_from_base":
    case "symbol.get_target":
    case "symbol.key":
    case "symbol.provider":
    case "symbol.exchange_symbol":
    case "symbol.instrument_type":
      return "string";
    case "str.split":
    case "array.new":
    case "array.filter":
    case "array.range":
      return "array";
    case "object.create":
    case "object.clone":
    case "object.set":
      return "object";
    default:
      return isFloatFunction(call.function) ? "number" : null;
  }
}

/**
 * Rust `validate_operator_types` for one node (children are checked by the
 * caller). Returns the error text, or null when the known types fit.
 */
export function validateOperatorTypes(
  expression: Expression,
  variables: VariableTypes
): string | null {
  switch (expression.kind) {
    case "unary": {
      const actual = expressionType(expression.operand, variables);
      if (actual === null) {
        return null;
      }
      const valid =
        expression.operator === "not"
          ? actual === "boolean"
          : isNumericType(actual);
      return valid
        ? null
        : `operator requires a compatible operand, got ${actual}`;
    }
    case "binary":
      return binaryOperatorError(
        expression.operator,
        expressionType(expression.left, variables),
        expressionType(expression.right, variables)
      );
    case "conditional": {
      const condition = expressionType(expression.condition, variables);
      if (condition !== null && condition !== "boolean") {
        return `conditional expressions require a boolean condition, got ${condition}`;
      }
      const left = expressionType(expression.valueIfTrue, variables);
      const right = expressionType(expression.valueIfFalse, variables);
      if (
        left !== null &&
        right !== null &&
        left !== right &&
        left !== "null" &&
        right !== "null"
      ) {
        return `conditional branches have different types: ${left} and ${right}`;
      }
      return null;
    }
    case "call":
      return callArgumentError(expression, variables);
    case "index":
      return expressionType(expression.value, variables) === "array"
        ? argumentTypeError(
            "array index",
            [expression.index],
            0,
            INDEX_ARGUMENT,
            variables
          )
        : null;
    case "member":
    case "literal":
    case "path":
    case "struct":
    case "array":
      return null;
    default:
      return assertNever(expression);
  }
}

function binaryOperatorError(
  operator: BinaryOperator,
  left: ExpressionType | null,
  right: ExpressionType | null
): string | null {
  switch (operator) {
    case "and":
    case "or":
      for (const actual of [left, right]) {
        if (actual !== null && actual !== "boolean") {
          return `logical operators require booleans, got ${actual}`;
        }
      }
      return null;
    case "add":
    case "subtract":
    case "multiply":
    case "divide":
      for (const actual of [left, right]) {
        if (actual !== null && !isNumericType(actual)) {
          return `arithmetic requires numbers of one type, got ${actual}`;
        }
      }
      return left !== null && right !== null && left !== right
        ? "number and decimal values cannot be used together; cast explicitly"
        : null;
    case "equal":
    case "not_equal":
    case "greater":
    case "greater_equal":
    case "less":
    case "less_equal": {
      if (left === null || right === null) {
        return null;
      }
      const equality = operator === "equal" || operator === "not_equal";
      const nullComparison = equality && (left === "null" || right === "null");
      if (left !== right && !nullComparison) {
        return `cannot compare ${left} and ${right}; cast explicitly`;
      }
      if (
        !equality &&
        left !== "number" &&
        left !== "decimal" &&
        left !== "string"
      ) {
        return `ordering is not supported for ${left} values`;
      }
      return null;
    }
    default:
      return assertNever(operator);
  }
}

function callArgumentError(
  call: CallExpression,
  variables: VariableTypes
): string | null {
  const name = call.function;
  const args = call.arguments;
  if (
    isFloatFunction(name) &&
    args.some((argument) => {
      const actual = expressionType(argument, variables);
      return actual !== null && actual !== "number";
    })
  ) {
    return `${name} accepts number values only; cast decimals with number.from`;
  }
  if (TYPE_PRESERVING_MATH_FUNCTIONS.has(name)) {
    const types: ExpressionType[] = [];
    for (const argument of args) {
      const actual = expressionType(argument, variables);
      if (actual !== null) {
        types.push(actual);
      }
    }
    if (types.some((actual) => !isNumericType(actual))) {
      return `${name} requires numeric arguments of one type`;
    }
    const first = types[0];
    if (first !== undefined && types.some((actual) => actual !== first)) {
      return "number and decimal values cannot be used together; cast explicitly";
    }
  }
  const check = (
    index: number,
    expected: readonly ExpressionType[]
  ): string | null => argumentTypeError(name, args, index, expected, variables);
  const checkAll = (
    indexes: readonly number[],
    expected: readonly ExpressionType[]
  ): string | null => {
    for (const index of indexes) {
      const problem = check(index, expected);
      if (problem !== null) {
        return problem;
      }
    }
    return null;
  };
  switch (name) {
    case "object.clone":
    case "object.values":
      return check(0, OBJECT_ARGUMENT);
    case "decimal.from":
    case "number.from":
    case "decimal.step_from_places":
      return check(0, NUMERIC_CAST_ARGUMENT);
    case "datetime.to_millis":
    case "str.len":
    case "str.is_empty":
    case "str.lower_ascii":
    case "str.trim":
    case "str.upper":
    case "str.lower":
    case "str.capitalize":
    case "symbol.provider":
    case "symbol.exchange_symbol":
    case "symbol.instrument_type":
      return check(0, STRING_ARGUMENT);
    case "str.strip":
    case "str.lstrip":
    case "str.rstrip":
    case "str.split":
      return check(0, STRING_ARGUMENT) ?? check(1, STRING_OR_NULL_ARGUMENT);
    case "str.startswith":
    case "str.endswith":
    case "str.contains":
    case "str.find":
      return checkAll([0, 1], STRING_ARGUMENT);
    case "str.to_text":
      return check(0, SCALAR_ARGUMENT);
    case "str.concat":
      return checkAll(
        args.map((_, index) => index),
        STRING_ARGUMENT
      );
    case "str.replace":
    case "symbol.key":
    case "symbols.get_from_base":
    case "symbol.get_target":
      return checkAll([0, 1, 2], STRING_ARGUMENT);
    case "str.join":
      return check(0, STRING_ARGUMENT) ?? check(1, ARRAY_ARGUMENT);
    case "datetime.to_timestamp":
      return check(0, TIMESTAMP_ARGUMENT) ?? check(1, STRING_OR_NULL_ARGUMENT);
    case "boolean.to_boolean":
      return check(0, ["boolean", "string"]);
    case "array.first_field":
      return check(0, ARRAY_ARGUMENT) ?? check(1, STRING_ARGUMENT);
    case "array.find":
    case "array.filter": {
      const fields: number[] = [];
      for (let index = 1; index < args.length; index += 2) {
        fields.push(index);
      }
      return check(0, ARRAY_ARGUMENT) ?? checkAll(fields, STRING_ARGUMENT);
    }
    case "object.get":
    case "object.set":
      return check(0, OBJECT_ARGUMENT) ?? check(1, STRING_ARGUMENT);
    case "runtime.set":
    case "cursor.set":
      return (
        check(0, STRING_ARGUMENT) ??
        (args.length === 3 ? check(1, STRING_ARGUMENT) : null)
      );
    case "symbol.round_price":
    case "symbol.round_qty":
    case "symbol.contract_to_quantity":
      return check(0, NUMERIC_ARGUMENT) ?? check(1, STRING_ARGUMENT);
    default:
      return null;
  }
}

/** Rust `validate_call_argument_type`. */
function argumentTypeError(
  name: string,
  args: readonly Expression[],
  index: number,
  expected: readonly ExpressionType[],
  variables: VariableTypes
): string | null {
  const argument = args[index];
  if (argument === undefined) {
    return null;
  }
  const actual = expressionType(argument, variables);
  if (actual === null || expected.includes(actual)) {
    return null;
  }
  return `${name} argument ${index + 1} has type ${actual}; expected ${expected.join(" or ")}`;
}
