/**
 * Expression checks with struct literals (Rust
 * `quantflow::validation::expression`).
 *
 * - With declared structs, a literal `Name{...}` must use a declared name, may
 *   only set its fields, must set every field, and each field value must fit
 *   the field type. A literal checked against a declared type (a return type
 *   or a struct-typed field) must be that struct.
 * - Without declared structs, `Name{...}` is a plain object literal.
 * - Named call arguments (`f(a, k=v)`) are never struct literals.
 * - Every node is also checked by the operator rules, children first.
 */
import { assertNever } from "../assertNever";
import { NAMED_ARGUMENTS_TYPE } from "../syntax/ast";
import { schemaMatches, typeMatchesSchema, validateLiteral } from "./schema";
import { expressionType, validateOperatorTypes } from "./types";
import type { Expression, StructExpression } from "../syntax/ast";
import type { FieldSchema, NamedTypes } from "./schema";
import type { VariableTypes } from "./types";

/**
 * Rust `validate_expression`. `expected` is the declared type the value must
 * have; `types` are the declared structs (null when the program declares
 * none). Returns the error text, or null when the expression passes.
 */
export function validateExpression(
  expression: Expression,
  expected: FieldSchema | null,
  types: NamedTypes | null,
  variables: VariableTypes
): string | null {
  const nested = validateChildren(expression, expected, types, variables);
  if (nested !== null) {
    return nested;
  }
  const operator = validateOperatorTypes(expression, variables);
  if (operator !== null) {
    return operator;
  }
  if (expected !== null) {
    const actual = expressionType(expression, variables);
    if (actual !== null && !typeMatchesSchema(actual, expected)) {
      return `expression type ${actual} does not match its declared schema`;
    }
  }
  return null;
}

function validateChildren(
  expression: Expression,
  expected: FieldSchema | null,
  types: NamedTypes | null,
  variables: VariableTypes
): string | null {
  switch (expression.kind) {
    case "struct":
      return validateStructLiteral(expression, expected, types, variables);
    case "call":
      return firstError(expression.arguments, types, variables);
    case "array":
      return firstError(expression.items, types, variables);
    case "index":
      return firstError([expression.value, expression.index], types, variables);
    case "member":
      return validateExpression(expression.value, null, types, variables);
    case "unary":
      return validateExpression(expression.operand, null, types, variables);
    case "binary":
      return firstError([expression.left, expression.right], types, variables);
    case "conditional":
      return (
        validateExpression(expression.condition, null, types, variables) ??
        validateExpression(
          expression.valueIfTrue,
          expected,
          types,
          variables
        ) ??
        validateExpression(expression.valueIfFalse, expected, types, variables)
      );
    case "literal":
      return expected === null
        ? null
        : validateLiteral(expression.literal, expected);
    case "path":
      return null;
    default:
      return assertNever(expression);
  }
}

function firstError(
  expressions: readonly Expression[],
  types: NamedTypes | null,
  variables: VariableTypes
): string | null {
  for (const expression of expressions) {
    const problem = validateExpression(expression, null, types, variables);
    if (problem !== null) {
      return problem;
    }
  }
  return null;
}

function validateStructLiteral(
  literal: StructExpression,
  expected: FieldSchema | null,
  types: NamedTypes | null,
  variables: VariableTypes
): string | null {
  const values = literal.fields.map((field) => field.value);
  if (literal.typeName === NAMED_ARGUMENTS_TYPE) {
    return firstError(values, types, variables);
  }
  const schema = types === null ? undefined : types.get(literal.typeName);
  if (schema === undefined) {
    return types === null
      ? firstError(values, null, variables)
      : `unknown struct type \`${literal.typeName}\`; type names come from titled object schemas`;
  }
  if (expected !== null && !schemaMatches(schema, expected)) {
    return `struct \`${literal.typeName}\` does not match the declared output type`;
  }
  for (const field of literal.fields) {
    const fieldSchema = schema.properties.get(field.name);
    if (fieldSchema === undefined) {
      return `struct \`${literal.typeName}\` has no field \`${field.name}\``;
    }
    const problem = validateExpression(
      field.value,
      fieldSchema,
      types,
      variables
    );
    if (problem !== null) {
      return problem;
    }
  }
  for (const name of schema.properties.keys()) {
    if (!literal.fields.some((field) => field.name === name)) {
      return `required field \`${name}\` is missing from \`${literal.typeName}\``;
    }
  }
  return null;
}
