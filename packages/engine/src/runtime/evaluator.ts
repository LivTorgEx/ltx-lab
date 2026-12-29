/**
 * Expression evaluator (Rust `ast::evaluate`, the `evaluate_with_mut` path
 * that QuantFlow programs use).
 *
 * - No implicit coercion: binary operators require both sides to have the
 *   same type ("cannot use number and Decimal together; cast explicitly").
 * - `==`/`!=` compare `null` with any type; equality is deep.
 * - `<`, `<=`, `>`, `>=` order strings (by code point), decimals and numbers.
 * - Arithmetic works on number⊕number (finite f64) or decimal⊕decimal
 *   (checked: overflow and division by zero are errors).
 * - `and`/`or`, `not`, and conditional expressions require real booleans;
 *   `and`/`or` short-circuit.
 * - Member access on a missing key and out-of-range indexing are errors.
 */
import { assertNever } from "../assertNever";
import { checkedEquals, orderValues, sameTypeError } from "../value/compare";
import { Decimal } from "../value/decimal";
import { indexValue, memberValue, resolvePath } from "../value/path";
import {
  NULL_VALUE,
  arrayValue,
  booleanValue,
  decimalValue,
  finiteNumber,
  objectValue,
  stringValue,
} from "../value/value";
import { engineOk, fromValueResult, runtimeFailure } from "./errors";
import type {
  BinaryOperator,
  Expression,
  Literal,
  UnaryOperator,
} from "../syntax/ast";
import type { Ordering } from "../value/ordering";
import type { Value } from "../value/value";
import type { EngineResult } from "./errors";
import type { ExpressionEvaluator, NamespaceResolver } from "./registry";

/** What an expression needs from its surroundings (Rust `ast::Runtime`). */
export interface ExpressionRuntime {
  /** A variable or context path such as `price`, `$.bot.config.margin`. */
  resolvePath(path: string): EngineResult<Value>;
  /** Calls a function with evaluated arguments. */
  call(name: string, args: readonly Value[]): EngineResult<Value>;
  /** A host resolver that takes over evaluation of `expression`, if any. */
  expressionResolver(expression: Expression): NamespaceResolver | null;
}

type LogicalOperator = "and" | "or";
type ComparisonOperator = Exclude<BinaryOperator, LogicalOperator>;
type ArithmeticOperator = "add" | "subtract" | "multiply" | "divide";

const NUMERIC_OVERFLOW = "numeric result overflowed";
const DIVISION_BY_ZERO = "division by zero";

/** Evaluates `expression` through `runtime`. */
export function evaluateExpression(
  expression: Expression,
  runtime: ExpressionRuntime
): EngineResult<Value> {
  const resolver = runtime.expressionResolver(expression);
  if (resolver !== null) {
    return resolver(expression, evaluatorFor(runtime));
  }

  switch (expression.kind) {
    case "literal":
      return literalValue(expression.literal);
    case "path":
      return runtime.resolvePath(expression.path);
    case "call": {
      const args = evaluateAll(expression.arguments, runtime);
      return args.ok ? runtime.call(expression.function, args.value) : args;
    }
    case "index": {
      const container = evaluateExpression(expression.value, runtime);
      if (!container.ok) {
        return container;
      }
      const index = evaluateExpression(expression.index, runtime);
      if (!index.ok) {
        return index;
      }
      return fromValueResult(indexValue(container.value, index.value));
    }
    case "member": {
      const container = evaluateExpression(expression.value, runtime);
      if (!container.ok) {
        return container;
      }
      return fromValueResult(memberValue(container.value, expression.name));
    }
    case "struct": {
      const entries: [string, Value][] = [];
      for (const field of expression.fields) {
        const value = evaluateExpression(field.value, runtime);
        if (!value.ok) {
          return value;
        }
        entries.push([field.name, value.value]);
      }
      return engineOk(objectValue(entries));
    }
    case "array": {
      const items = evaluateAll(expression.items, runtime);
      return items.ok ? engineOk(arrayValue(items.value)) : items;
    }
    case "unary": {
      const operand = evaluateExpression(expression.operand, runtime);
      if (!operand.ok) {
        return operand;
      }
      return unaryValue(expression.operator, operand.value);
    }
    case "binary": {
      const operator = expression.operator;
      if (operator === "and" || operator === "or") {
        return logicalValue(
          operator,
          expression.left,
          expression.right,
          runtime
        );
      }
      const left = evaluateExpression(expression.left, runtime);
      if (!left.ok) {
        return left;
      }
      const right = evaluateExpression(expression.right, runtime);
      if (!right.ok) {
        return right;
      }
      return binaryValue(left.value, operator, right.value);
    }
    case "conditional": {
      const condition = evaluateExpression(expression.condition, runtime);
      if (!condition.ok) {
        return condition;
      }
      const chosen = requireBoolean(condition.value, "conditional expressions");
      if (!chosen.ok) {
        return chosen;
      }
      return evaluateExpression(
        chosen.value ? expression.valueIfTrue : expression.valueIfFalse,
        runtime
      );
    }
    default:
      return assertNever(expression);
  }
}

/**
 * Evaluates `expression` against a plain context value (Rust
 * `ast::evaluate::evaluate`): paths read the context, and no function is
 * available.
 */
export function evaluate(
  expression: Expression,
  context: Value
): EngineResult<Value> {
  return evaluateExpression(expression, {
    resolvePath: (path) => fromValueResult(resolvePath(context, path)),
    call: (name) => runtimeFailure(`function is not available: ${name}`),
    expressionResolver: () => null,
  });
}

/**
 * A binary operator other than `and`/`or` applied to two evaluated values.
 */
export function binaryValue(
  left: Value,
  operator: ComparisonOperator,
  right: Value
): EngineResult<Value> {
  switch (operator) {
    case "equal":
    case "not_equal": {
      const equal = checkedEquals(left, right);
      if (!equal.ok) {
        return runtimeFailure(equal.message);
      }
      return engineOk(
        booleanValue(operator === "equal" ? equal.value : !equal.value)
      );
    }
    case "greater":
    case "greater_equal":
    case "less":
    case "less_equal": {
      const ordering = orderValues(left, right);
      if (!ordering.ok) {
        return runtimeFailure(ordering.message);
      }
      return engineOk(booleanValue(orderingHolds(operator, ordering.value)));
    }
    case "add":
    case "subtract":
    case "multiply":
    case "divide":
      return arithmeticValue(left, operator, right);
    default:
      return assertNever(operator);
  }
}

function evaluatorFor(runtime: ExpressionRuntime): ExpressionEvaluator {
  return { evaluate: (inner) => evaluateExpression(inner, runtime) };
}

function evaluateAll(
  expressions: readonly Expression[],
  runtime: ExpressionRuntime
): EngineResult<Value[]> {
  const values: Value[] = [];
  for (const expression of expressions) {
    const value = evaluateExpression(expression, runtime);
    if (!value.ok) {
      return value;
    }
    values.push(value.value);
  }
  return engineOk(values);
}

function literalValue(literal: Literal): EngineResult<Value> {
  switch (literal.kind) {
    case "null":
      return engineOk(NULL_VALUE);
    case "boolean":
      return engineOk(booleanValue(literal.value));
    case "number": {
      const value = finiteNumber(literal.value);
      return value === null
        ? runtimeFailure(NUMERIC_OVERFLOW)
        : engineOk(value);
    }
    case "string":
      return engineOk(stringValue(literal.value));
    default:
      return assertNever(literal);
  }
}

function unaryValue(
  operator: UnaryOperator,
  operand: Value
): EngineResult<Value> {
  switch (operator) {
    case "not": {
      const value = requireBoolean(operand, "'!'");
      return value.ok ? engineOk(booleanValue(!value.value)) : value;
    }
    case "negate":
      if (operand.type === "decimal") {
        const negated = Decimal.ZERO.checkedSub(operand.value);
        return negated === null
          ? runtimeFailure(NUMERIC_OVERFLOW)
          : engineOk(decimalValue(negated));
      }
      if (operand.type === "number") {
        return numberResult(-operand.value);
      }
      return runtimeFailure("arithmetic requires a number");
    default:
      return assertNever(operator);
  }
}

function logicalValue(
  operator: LogicalOperator,
  leftExpression: Expression,
  rightExpression: Expression,
  runtime: ExpressionRuntime
): EngineResult<Value> {
  const left = evaluateExpression(leftExpression, runtime);
  if (!left.ok) {
    return left;
  }
  const leftValue = requireBoolean(left.value, "logical operators");
  if (!leftValue.ok) {
    return leftValue;
  }
  // `false and x` is false and `true or x` is true without evaluating x.
  if (leftValue.value === (operator === "or")) {
    return engineOk(booleanValue(leftValue.value));
  }
  const right = evaluateExpression(rightExpression, runtime);
  if (!right.ok) {
    return right;
  }
  const rightValue = requireBoolean(right.value, "logical operators");
  return rightValue.ok ? engineOk(booleanValue(rightValue.value)) : rightValue;
}

function arithmeticValue(
  left: Value,
  operator: ArithmeticOperator,
  right: Value
): EngineResult<Value> {
  const typeError = sameTypeError(left, right);
  if (typeError !== null) {
    return runtimeFailure(typeError);
  }
  if (left.type === "decimal" && right.type === "decimal") {
    if (operator === "divide" && right.value.isZero()) {
      return runtimeFailure(DIVISION_BY_ZERO);
    }
    const result = decimalArithmetic(left.value, operator, right.value);
    return result === null
      ? runtimeFailure(NUMERIC_OVERFLOW)
      : engineOk(decimalValue(result));
  }
  if (left.type !== "number" || right.type !== "number") {
    return runtimeFailure("arithmetic and ordering require numbers");
  }
  if (operator === "divide" && right.value === 0) {
    return runtimeFailure(DIVISION_BY_ZERO);
  }
  return numberResult(numberArithmetic(left.value, operator, right.value));
}

function decimalArithmetic(
  left: Decimal,
  operator: ArithmeticOperator,
  right: Decimal
): Decimal | null {
  switch (operator) {
    case "add":
      return left.checkedAdd(right);
    case "subtract":
      return left.checkedSub(right);
    case "multiply":
      return left.checkedMul(right);
    case "divide":
      return left.checkedDiv(right);
    default:
      return assertNever(operator);
  }
}

function numberArithmetic(
  left: number,
  operator: ArithmeticOperator,
  right: number
): number {
  switch (operator) {
    case "add":
      return left + right;
    case "subtract":
      return left - right;
    case "multiply":
      return left * right;
    case "divide":
      return left / right;
    default:
      return assertNever(operator);
  }
}

function orderingHolds(
  operator: "greater" | "greater_equal" | "less" | "less_equal",
  ordering: Ordering
): boolean {
  switch (operator) {
    case "greater":
      return ordering > 0;
    case "greater_equal":
      return ordering >= 0;
    case "less":
      return ordering < 0;
    case "less_equal":
      return ordering <= 0;
    default:
      return assertNever(operator);
  }
}

/** A finite f64 result; NaN and infinities overflow. */
function numberResult(value: number): EngineResult<Value> {
  const number = finiteNumber(value);
  return number === null ? runtimeFailure(NUMERIC_OVERFLOW) : engineOk(number);
}

/** Rust `as_boolean`: "<operation> require boolean values". */
function requireBoolean(
  value: Value,
  operation: string
): EngineResult<boolean> {
  return value.type === "boolean"
    ? engineOk(value.value)
    : runtimeFailure(`${operation} require boolean values`);
}
