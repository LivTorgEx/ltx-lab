import test from "node:test";
import assert from "node:assert/strict";

import { NAMED_ARGUMENTS_TYPE } from "./ast";
import { formatParseError } from "./errors";
import { parseExpression } from "./expressionParser";
import type { BinaryOperator, Expression, UnaryOperator } from "./ast";
import type { ParseError, ParseResult } from "./errors";

function parse(source: string): Expression {
  const result = parseExpression(source);
  if (!result.ok) {
    throw new Error(formatParseError(result.error));
  }
  return result.value;
}

function failure<T>(result: ParseResult<T>): ParseError {
  if (result.ok) {
    throw new Error("expected a parse error");
  }
  return result.error;
}

function rejects(source: string, message: string, offset: number): void {
  assert.deepEqual(
    failure(parseExpression(source)),
    { message, offset },
    source
  );
}

const nil: Expression = { kind: "literal", literal: { kind: "null" } };

function num(value: number): Expression {
  return { kind: "literal", literal: { kind: "number", value } };
}

function bool(value: boolean): Expression {
  return { kind: "literal", literal: { kind: "boolean", value } };
}

function str(value: string): Expression {
  return { kind: "literal", literal: { kind: "string", value } };
}

function path(value: string): Expression {
  return { kind: "path", path: value };
}

function call(name: string, ...args: Expression[]): Expression {
  return { kind: "call", function: name, arguments: args };
}

function struct(
  typeName: string,
  fields: readonly (readonly [string, Expression])[]
): Expression {
  return {
    kind: "struct",
    typeName,
    fields: fields.map(([name, value]) => ({ name, value })),
  };
}

function binary(
  left: Expression,
  operator: BinaryOperator,
  right: Expression
): Expression {
  return { kind: "binary", left, operator, right };
}

function unary(operator: UnaryOperator, operand: Expression): Expression {
  return { kind: "unary", operator, operand };
}

function conditional(
  valueIfTrue: Expression,
  condition: Expression,
  valueIfFalse: Expression
): Expression {
  return { kind: "conditional", valueIfTrue, condition, valueIfFalse };
}

// --- libs/ast parser/expression.rs vectors ---

test("parses_precedence", () => {
  assert.deepEqual(
    parse("$.left - $.right > 0 && $.ready"),
    binary(
      binary(
        binary(path("$.left"), "subtract", path("$.right")),
        "greater",
        num(0)
      ),
      "and",
      path("$.ready")
    )
  );
});

test("parses_literals_and_paths", () => {
  assert.deepEqual(
    parse("$.ready == true"),
    binary(path("$.ready"), "equal", bool(true))
  );
});

test("parses_function_calls", () => {
  assert.deepEqual(
    parse("math.max($.left, 10)"),
    call("math.max", path("$.left"), num(10))
  );
});

test("rejects_trailing_tokens", () => {
  rejects("$.ready $.other", "unexpected token after expression", 8);
});

// --- libs/ast tests/named_arguments.rs vectors ---

test("preserves_mixed_positional_and_named_arguments_in_the_ast", () => {
  const source =
    "submit(Order { price: $.price, maker: true }, " +
    '"market", $.ready, [1, false], ' +
    "attempts = 2, " +
    'config = Config { mode: "safe", flags: [true, false] }, ' +
    "symbol_key = $.symbol_key)";
  assert.deepEqual(
    parse(source),
    call(
      "submit",
      struct("Order", [
        ["price", path("$.price")],
        ["maker", bool(true)],
      ]),
      str("market"),
      path("$.ready"),
      { kind: "array", items: [num(1), bool(false)] },
      struct(NAMED_ARGUMENTS_TYPE, [
        ["attempts", num(2)],
        [
          "config",
          struct("Config", [
            ["mode", str("safe")],
            ["flags", { kind: "array", items: [bool(true), bool(false)] }],
          ]),
        ],
        ["symbol_key", path("$.symbol_key")],
      ])
    )
  );
});

test("rejects_duplicate_named_arguments", () => {
  rejects(
    "submit(retry = 1, retry = 2)",
    "duplicate named argument `retry`",
    27
  );
});

test("rejects_positional_arguments_after_named_arguments", () => {
  rejects(
    "submit(retry = 1, 2)",
    "positional arguments must precede named arguments",
    18
  );
});

// --- Paths and subtraction ---

test("x-1 is a path; subtraction needs a space before the minus", () => {
  assert.deepEqual(parse("x-1"), path("x-1"));
  assert.deepEqual(parse("x - 1"), binary(path("x"), "subtract", num(1)));
  assert.deepEqual(parse("x -1"), binary(path("x"), "subtract", num(1)));
  rejects("x- 1", "unexpected token after expression", 3);
  assert.deepEqual(parse("ta.ema-cross(9)"), call("ta.ema-cross", num(9)));
});

test("keywords are only special where the grammar expects them", () => {
  assert.deepEqual(parse("if"), path("if"));
  assert.deepEqual(parse("else"), path("else"));
  assert.deepEqual(parse("None"), nil);
});

// --- Operators ---

test("binary operators are left-associative by precedence level", () => {
  assert.deepEqual(
    parse("a - b - c"),
    binary(binary(path("a"), "subtract", path("b")), "subtract", path("c"))
  );
  assert.deepEqual(
    parse("a / b * c"),
    binary(binary(path("a"), "divide", path("b")), "multiply", path("c"))
  );
  assert.deepEqual(
    parse("a + b * c"),
    binary(path("a"), "add", binary(path("b"), "multiply", path("c")))
  );
  assert.deepEqual(
    parse("a < b == c > d"),
    binary(
      binary(path("a"), "less", path("b")),
      "equal",
      binary(path("c"), "greater", path("d"))
    )
  );
  assert.deepEqual(
    parse("a or b and c"),
    binary(path("a"), "or", binary(path("b"), "and", path("c")))
  );
  assert.deepEqual(
    parse("a || b && c != d"),
    binary(
      path("a"),
      "or",
      binary(path("b"), "and", binary(path("c"), "not_equal", path("d")))
    )
  );
  assert.deepEqual(
    parse("(1 + 2) * 3"),
    binary(binary(num(1), "add", num(2)), "multiply", num(3))
  );
});

test("unary operators bind tighter than every binary operator", () => {
  assert.deepEqual(
    parse("not a == b"),
    binary(unary("not", path("a")), "equal", path("b"))
  );
  assert.deepEqual(
    parse("!a && b"),
    binary(unary("not", path("a")), "and", path("b"))
  );
  assert.deepEqual(
    parse("-a * b"),
    binary(unary("negate", path("a")), "multiply", path("b"))
  );
  assert.deepEqual(parse("- -1"), unary("negate", unary("negate", num(1))));
  assert.deepEqual(parse("not not x"), unary("not", unary("not", path("x"))));
  // Postfix operators belong to the operand.
  assert.deepEqual(
    parse("-f(x)[0]"),
    unary("negate", {
      kind: "index",
      value: call("f", path("x")),
      index: num(0),
    })
  );
  assert.deepEqual(
    parse("not (a == b)"),
    unary("not", binary(path("a"), "equal", path("b")))
  );
});

// --- Conditional ---

test("the conditional is Python-style, lowest precedence, right-nested", () => {
  assert.deepEqual(
    parse("a if c else b"),
    conditional(path("a"), path("c"), path("b"))
  );
  assert.deepEqual(
    parse("a if c else b if d else e"),
    conditional(
      path("a"),
      path("c"),
      conditional(path("b"), path("d"), path("e"))
    )
  );
  assert.deepEqual(
    parse("a if b if c else d else e"),
    conditional(
      path("a"),
      conditional(path("b"), path("c"), path("d")),
      path("e")
    )
  );
  assert.deepEqual(
    parse("1 + x if c else 2"),
    conditional(binary(num(1), "add", path("x")), path("c"), num(2))
  );
  assert.deepEqual(
    parse("x == a if b else c"),
    conditional(binary(path("x"), "equal", path("a")), path("b"), path("c"))
  );
  assert.deepEqual(
    parse("not a if b else c"),
    conditional(unary("not", path("a")), path("b"), path("c"))
  );
  assert.deepEqual(
    parse("(a if c else b) + 1"),
    binary(conditional(path("a"), path("c"), path("b")), "add", num(1))
  );
  assert.deepEqual(
    parse("f(a if b else c)"),
    call("f", conditional(path("a"), path("b"), path("c")))
  );
  rejects("a if c", "expected 'else' in conditional expression", 6);
  rejects("a if c otherwise b", "expected 'else' in conditional expression", 7);
  rejects("a if b else c if", "expected expression", 16);
});

// --- Postfix ---

test("postfix index and member access repeat", () => {
  assert.deepEqual(parse("ta.ema(9)[1].value"), {
    kind: "member",
    value: { kind: "index", value: call("ta.ema", num(9)), index: num(1) },
    name: "value",
  });
  assert.deepEqual(parse("a[0][i + 1]"), {
    kind: "index",
    value: { kind: "index", value: path("a"), index: num(0) },
    index: binary(path("i"), "add", num(1)),
  });
  assert.deepEqual(parse("f(x).value"), {
    kind: "member",
    value: call("f", path("x")),
    name: "value",
  });
  // After a dot, the lexer reads `b.c` as one path, which is not a name.
  rejects("a[0].b.c", "expected property name after '.'", 5);
  rejects("a[0", "expected ']' after index", 3);
  // `.` before the end is not a member dot; it starts an invalid number.
  rejects("f().", "invalid numeric literal", 3);
});

// --- Struct literals ---

test("struct literals", () => {
  assert.deepEqual(
    parse("Order{price: 1, maker: true,}"),
    struct("Order", [
      ["price", num(1)],
      ["maker", bool(true)],
    ])
  );
  assert.deepEqual(parse("Empty{}"), struct("Empty", []));
  assert.deepEqual(parse("a.b{c: 1}"), struct("a.b", [["c", num(1)]]));
  assert.deepEqual(
    parse("Outer{inner: Inner{x: [1]}}"),
    struct("Outer", [
      ["inner", struct("Inner", [["x", { kind: "array", items: [num(1)] }]])],
    ])
  );
  // The error points at the token after the duplicate field's value.
  rejects("P{a: 1, a: 2}", "duplicate struct field `a`", 12);
  rejects("P{1: 2}", "expected a struct field name", 2);
  rejects("P{a.b: 1}", "expected a struct field name", 2);
  rejects("P{a 1}", "expected ':' after struct field name", 4);
  rejects("P{a: 1", "expected '}' after struct fields", 6);
  // There is no bare object literal.
  rejects("{a: 1}", "expected expression", 0);
});

// --- Arrays ---

test("array literals allow one trailing comma", () => {
  assert.deepEqual(parse("[1, 2,]"), {
    kind: "array",
    items: [num(1), num(2)],
  });
  assert.deepEqual(parse("[]"), { kind: "array", items: [] });
  assert.deepEqual(parse("[[1], []]"), {
    kind: "array",
    items: [
      { kind: "array", items: [num(1)] },
      { kind: "array", items: [] },
    ],
  });
  rejects("[,]", "expected expression", 1);
  rejects("[1 2]", "expected ']' after array values", 3);
  rejects("[1,,]", "expected expression", 3);
});

// --- Calls ---

test("calls pack named arguments into a trailing struct", () => {
  assert.deepEqual(parse("f()"), call("f"));
  assert.deepEqual(parse("f(1,)"), call("f", num(1)));
  assert.deepEqual(
    parse('input.number("n", 5, min=1, max = 10,)'),
    call(
      "input.number",
      str("n"),
      num(5),
      struct(NAMED_ARGUMENTS_TYPE, [
        ["min", num(1)],
        ["max", num(10)],
      ])
    )
  );
  assert.deepEqual(
    parse("f(k=v == 1)"),
    call(
      "f",
      struct(NAMED_ARGUMENTS_TYPE, [["k", binary(path("v"), "equal", num(1))]])
    )
  );
  // A dotted name is not an argument name: `x.y` is a positional path and
  // the `=` that follows it is unexpected.
  rejects("f(x.y = 1)", "expected ')' after function arguments", 6);
  rejects("f(1", "expected ')' after function arguments", 3);
  rejects("f(a=1, b)", "positional arguments must precede named arguments", 7);
  rejects("(1", "expected ')'", 2);
});

// --- Errors ---

test("empty and incomplete expressions", () => {
  rejects("", "expression cannot be empty", 0);
  rejects("   ", "expression cannot be empty", 0);
  rejects("\u3000\n", "expression cannot be empty", 0);
  rejects("1 +", "expected expression", 3);
  rejects("* 2", "expected expression", 0);
  rejects(")", "expected expression", 0);
  rejects("a = 1", "unexpected token after expression", 2);
  rejects("a : 1", "unexpected token after expression", 2);
});

test("error offsets are UTF-8 byte offsets", () => {
  // "é" is 2 bytes: `*` is at byte 7.
  rejects('"é" + * 1', "expected expression", 7);
  // "😀" is 4 bytes.
  rejects('f("😀",', "expected expression", 9);
  rejects('f("😀"', "expected ')' after function arguments", 8);
});

test("number literals are f64 values", () => {
  assert.deepEqual(parse("0.1 + 0.2"), binary(num(0.1), "add", num(0.2)));
  assert.deepEqual(parse("1e3"), num(1000));
});
