import test from "node:test";
import assert from "node:assert/strict";

import { FLOAT_FUNCTION_NAMES } from "../functions/math";
import { formatParseError } from "../syntax/errors";
import { parseExpression } from "../syntax/expressionParser";
import {
  expressionType,
  isFloatFunction,
  validateOperatorTypes,
} from "./types";
import type { Expression } from "../syntax/ast";
import type { ExpressionType, VariableTypes } from "./types";

function expression(source: string): Expression {
  const parsed = parseExpression(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

const VARIABLES: VariableTypes = new Map<string, ExpressionType>([
  ["n", "number"],
  ["d", "decimal"],
  ["s", "string"],
  ["b", "boolean"],
  ["a", "array"],
  ["o", "object"],
  ["z", "null"],
]);

function typeOf(source: string): ExpressionType | null {
  return expressionType(expression(source), VARIABLES);
}

function operatorError(source: string): string | null {
  return validateOperatorTypes(expression(source), VARIABLES);
}

test("literals, structs, arrays and known variables have types", () => {
  assert.equal(typeOf("null"), "null");
  assert.equal(typeOf("True"), "boolean");
  assert.equal(typeOf("1.5"), "number");
  assert.equal(typeOf('"x"'), "string");
  assert.equal(typeOf("[1, 2]"), "array");
  assert.equal(typeOf("Point{x: 1}"), "object");
  assert.equal(typeOf("d"), "decimal");
  assert.equal(typeOf("unknown"), null);
  assert.equal(typeOf("$.n"), null);
  assert.equal(typeOf("$"), null);
  assert.equal(typeOf("a[0]"), null);
  assert.equal(typeOf("o.field"), null);
});

test("operators derive types", () => {
  assert.equal(typeOf("not n"), "boolean");
  assert.equal(typeOf("-d"), "decimal");
  assert.equal(typeOf("n + 1"), "number");
  assert.equal(typeOf("d * d"), "decimal");
  assert.equal(typeOf("n + d"), null);
  // One known numeric side gives the type (live leaves it unknown).
  assert.equal(typeOf("$.x + 1"), "number");
  assert.equal(typeOf("d * $.x"), "decimal");
  assert.equal(typeOf("$.x - $.y"), null);
  assert.equal(typeOf("s + $.x"), null);
  assert.equal(typeOf("z + $.x"), null);
  assert.equal(typeOf("n > 1"), "boolean");
  assert.equal(typeOf("s == 1"), "boolean");
  assert.equal(typeOf("b and $.x"), "boolean");
  assert.equal(typeOf("1 if b else 2"), "number");
  assert.equal(typeOf("1 if b else null"), null);
  assert.equal(typeOf("$.x if b else 2"), null);
});

test("typed built-ins have result types", () => {
  assert.equal(typeOf('decimal.from("1")'), "decimal");
  assert.equal(typeOf('input.decimal("a", "1")'), "decimal");
  assert.equal(typeOf('input.bool("a", true)'), "boolean");
  assert.equal(typeOf('input.string("a", "x")'), "string");
  assert.equal(typeOf('input.number("a", 1)'), "number");
  assert.equal(typeOf('input("a", 1)'), null);
  assert.equal(typeOf("datetime.now()"), "number");
  assert.equal(typeOf("str.find(s, s)"), "number");
  assert.equal(typeOf("decimal.step_from_places(2)"), "string");
  assert.equal(typeOf('runtime.set("a", 1)'), "null");
  assert.equal(typeOf("str.contains(s, s)"), "boolean");
  assert.equal(typeOf("math.max(d, d)"), "decimal");
  assert.equal(typeOf("math.negate(n)"), "number");
  assert.equal(typeOf("math.abs()"), null);
  assert.equal(typeOf('symbol.round_qty(d, "k")'), "decimal");
  assert.equal(typeOf("str.to_text(n)"), "string");
  assert.equal(typeOf('symbol.key("p", "s", "t")'), "string");
  assert.equal(typeOf("array.range(0, 3)"), "array");
  assert.equal(typeOf("str.split(s)"), "array");
  assert.equal(typeOf("math.sqrt(n)"), "number");
  assert.equal(typeOf("math.atan2(n, n)"), "number");
  assert.equal(typeOf("object.set(o, s, 1)"), "object");
  assert.equal(typeOf("ta.ema(9).value"), null);
  assert.equal(typeOf('array.first_field(a, "x")'), null);
});

test("float functions are the f64-only math functions", () => {
  assert.equal(FLOAT_FUNCTION_NAMES.length, 13);
  for (const name of FLOAT_FUNCTION_NAMES) {
    assert.ok(isFloatFunction(name), name);
  }
  assert.ok(!isFloatFunction("math.abs"));
  assert.equal(
    operatorError("math.pow(n, d)"),
    "math.pow accepts number values only; cast decimals with number.from"
  );
  assert.equal(
    operatorError("math.log(s)"),
    "math.log accepts number values only; cast decimals with number.from"
  );
  assert.equal(operatorError("math.sqrt($.x)"), null);
});

test("unary operators need a matching operand", () => {
  assert.equal(
    operatorError("not n"),
    "operator requires a compatible operand, got number"
  );
  assert.equal(
    operatorError('-"a"'),
    "operator requires a compatible operand, got string"
  );
  assert.equal(operatorError("not b"), null);
  assert.equal(operatorError("-d"), null);
  assert.equal(operatorError("not $.x"), null);
});

test("logical and arithmetic operators need booleans and one numeric type", () => {
  assert.equal(
    operatorError("n and b"),
    "logical operators require booleans, got number"
  );
  assert.equal(
    operatorError("b or s"),
    "logical operators require booleans, got string"
  );
  assert.equal(
    operatorError('"a" + 1'),
    "arithmetic requires numbers of one type, got string"
  );
  assert.equal(
    operatorError("z * 2"),
    "arithmetic requires numbers of one type, got null"
  );
  assert.equal(
    operatorError("n + d"),
    "number and decimal values cannot be used together; cast explicitly"
  );
  assert.equal(operatorError("n + $.x"), null);
  assert.equal(operatorError("d / d"), null);
});

test("comparisons need one type, except null equality", () => {
  assert.equal(
    operatorError('n == "1"'),
    "cannot compare number and string; cast explicitly"
  );
  assert.equal(
    operatorError("z < n"),
    "cannot compare null and number; cast explicitly"
  );
  assert.equal(operatorError("n == null"), null);
  assert.equal(operatorError("null != s"), null);
  assert.equal(
    operatorError("b < b"),
    "ordering is not supported for boolean values"
  );
  assert.equal(
    operatorError("null >= null"),
    "ordering is not supported for null values"
  );
  assert.equal(operatorError("o == o"), null);
  assert.equal(operatorError("s < s"), null);
  assert.equal(operatorError("d >= d"), null);
  assert.equal(operatorError("n == $.x"), null);
});

test("conditionals need a boolean condition and matching branches", () => {
  assert.equal(
    operatorError("1 if n else 2"),
    "conditional expressions require a boolean condition, got number"
  );
  assert.equal(
    operatorError('1 if b else "a"'),
    "conditional branches have different types: number and string"
  );
  assert.equal(operatorError("1 if b else null"), null);
  assert.equal(operatorError("null if b else s"), null);
  assert.equal(operatorError("1 if b else $.x"), null);
  assert.equal(
    operatorError("1 if $.x else s"),
    "conditional branches have different types: number and string"
  );
});

test("type-preserving math functions need one numeric type", () => {
  assert.equal(
    operatorError('math.abs("x")'),
    "math.abs requires numeric arguments of one type"
  );
  assert.equal(
    operatorError("math.max(n, d)"),
    "number and decimal values cannot be used together; cast explicitly"
  );
  assert.equal(operatorError("math.clamp(d, d, d)"), null);
  assert.equal(operatorError("math.min(n, $.x, n)"), null);
});

test("typed built-ins check their argument types", () => {
  const cases: readonly (readonly [string, string])[] = [
    [
      "object.clone(n)",
      "object.clone argument 1 has type number; expected object",
    ],
    [
      "object.values(a)",
      "object.values argument 1 has type array; expected object",
    ],
    [
      "decimal.from(b)",
      "decimal.from argument 1 has type boolean; expected number or decimal or string",
    ],
    [
      "number.from(a)",
      "number.from argument 1 has type array; expected number or decimal or string",
    ],
    [
      "decimal.step_from_places(z)",
      "decimal.step_from_places argument 1 has type null; expected number or decimal or string",
    ],
    [
      "datetime.to_millis(n)",
      "datetime.to_millis argument 1 has type number; expected string",
    ],
    ["str.len(1)", "str.len argument 1 has type number; expected string"],
    [
      "str.capitalize(d)",
      "str.capitalize argument 1 has type decimal; expected string",
    ],
    [
      "str.split(s, 1)",
      "str.split argument 2 has type number; expected string or null",
    ],
    ["str.strip(n)", "str.strip argument 1 has type number; expected string"],
    [
      "str.contains(s, n)",
      "str.contains argument 2 has type number; expected string",
    ],
    [
      "str.to_text(a)",
      "str.to_text argument 1 has type array; expected boolean or number or decimal or string",
    ],
    [
      'str.concat("a", "b", n)',
      "str.concat argument 3 has type number; expected string",
    ],
    [
      "str.replace(s, s, b)",
      "str.replace argument 3 has type boolean; expected string",
    ],
    ["str.join(s, s)", "str.join argument 2 has type string; expected array"],
    [
      "datetime.to_timestamp(b)",
      "datetime.to_timestamp argument 1 has type boolean; expected number or string",
    ],
    [
      "datetime.to_timestamp(n, n)",
      "datetime.to_timestamp argument 2 has type number; expected string or null",
    ],
    [
      "boolean.to_boolean(n)",
      "boolean.to_boolean argument 1 has type number; expected boolean or string",
    ],
    [
      "array.first_field(o, s)",
      "array.first_field argument 1 has type object; expected array",
    ],
    [
      'array.filter(a, "x", 1, n, 2)',
      "array.filter argument 4 has type number; expected string",
    ],
    ["array.find(s)", "array.find argument 1 has type string; expected array"],
    [
      'object.get(n, "a")',
      "object.get argument 1 has type number; expected object",
    ],
    [
      "object.set(o, n, 1)",
      "object.set argument 2 has type number; expected string",
    ],
    [
      "runtime.set(n, 1)",
      "runtime.set argument 1 has type number; expected string",
    ],
    [
      "cursor.set(s, n, 1)",
      "cursor.set argument 2 has type number; expected string",
    ],
    [
      'symbol.key("p", n, "t")',
      "symbol.key argument 2 has type number; expected string",
    ],
    [
      'symbol.round_price(s, "k")',
      "symbol.round_price argument 1 has type string; expected number or decimal",
    ],
    [
      "symbol.contract_to_quantity(n, n)",
      "symbol.contract_to_quantity argument 2 has type number; expected string",
    ],
    [
      "symbols.get_from_base(s, s, n)",
      "symbols.get_from_base argument 3 has type number; expected string",
    ],
    [
      "symbol.get_target(b, s, s)",
      "symbol.get_target argument 1 has type boolean; expected string",
    ],
    [
      "symbol.provider(n)",
      "symbol.provider argument 1 has type number; expected string",
    ],
    ["a[s]", "array index argument 1 has type string; expected number"],
  ];
  for (const [source, expected] of cases) {
    assert.equal(operatorError(source), expected, source);
  }
  for (const source of [
    "str.split(s, null)",
    "cursor.set(s, n)",
    'array.filter(a, "x", n)',
    "datetime.to_timestamp(n, null)",
    "$.items[s]",
    "o[s]",
    "position.open(1, 2)",
    'str.concat("a", $.x)',
  ]) {
    assert.equal(operatorError(source), null, source);
  }
});
