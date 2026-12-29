import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError } from "./errors";
import { tokenize } from "./lexer";
import type { ParseError, ParseResult } from "./errors";
import type { Token } from "./token";

function tokens(source: string): readonly Token[] {
  const result = tokenize(source);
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

function pathToken(path: string, offset: number): Token {
  return { kind: "path", path, offset };
}

function numberToken(value: number, offset: number): Token {
  return { kind: "literal", literal: { kind: "number", value }, offset };
}

function stringValue(source: string): string {
  const [first] = tokens(source);
  if (first === undefined || first.kind !== "literal") {
    throw new Error("expected a literal token");
  }
  if (first.literal.kind !== "string") {
    throw new Error("expected a string literal");
  }
  return first.literal.value;
}

function numberValue(source: string): number {
  const [first] = tokens(source);
  if (first === undefined || first.kind !== "literal") {
    throw new Error("expected a literal token");
  }
  if (first.literal.kind !== "number") {
    throw new Error("expected a number literal");
  }
  return first.literal.value;
}

test("x-1 is one path token; subtraction needs spaces", () => {
  assert.deepEqual(tokens("x-1 + y"), [
    pathToken("x-1", 0),
    { kind: "operator", operator: "add", offset: 4 },
    pathToken("y", 6),
    { kind: "end", offset: 7 },
  ]);
  assert.deepEqual(tokens("x - 1"), [
    pathToken("x", 0),
    { kind: "operator", operator: "subtract", offset: 2 },
    numberToken(1, 4),
    { kind: "end", offset: 5 },
  ]);
});

test("dotted, $-rooted and numeric-segment paths are single tokens", () => {
  for (const path of [
    "ta.ema",
    "$.bot.config.margin",
    "arr.0",
    "$",
    "$a$b",
    "_private",
    "a.",
    "a..b",
  ]) {
    assert.deepEqual(tokens(path), [
      pathToken(path, 0),
      { kind: "end", offset: path.length },
    ]);
  }
});

test("word aliases become operators and literals", () => {
  assert.deepEqual(tokens("a and b or not c"), [
    pathToken("a", 0),
    { kind: "operator", operator: "and", offset: 2 },
    pathToken("b", 6),
    { kind: "operator", operator: "or", offset: 8 },
    { kind: "unary", operator: "not", offset: 11 },
    pathToken("c", 15),
    { kind: "end", offset: 16 },
  ]);
  assert.deepEqual(tokens("true True false False null None"), [
    { kind: "literal", literal: { kind: "boolean", value: true }, offset: 0 },
    { kind: "literal", literal: { kind: "boolean", value: true }, offset: 5 },
    {
      kind: "literal",
      literal: { kind: "boolean", value: false },
      offset: 10,
    },
    {
      kind: "literal",
      literal: { kind: "boolean", value: false },
      offset: 16,
    },
    { kind: "literal", literal: { kind: "null" }, offset: 22 },
    { kind: "literal", literal: { kind: "null" }, offset: 27 },
    { kind: "end", offset: 31 },
  ]);
  // Only whole words are aliases.
  assert.deepEqual(tokens("android notice TRUE"), [
    pathToken("android", 0),
    pathToken("notice", 8),
    pathToken("TRUE", 15),
    { kind: "end", offset: 19 },
  ]);
});

test("a dot outside a path is member access only before a letter or _", () => {
  assert.deepEqual(tokens("f(x).value"), [
    pathToken("f", 0),
    { kind: "open_paren", offset: 1 },
    pathToken("x", 2),
    { kind: "close_paren", offset: 3 },
    { kind: "dot", offset: 4 },
    pathToken("value", 5),
    { kind: "end", offset: 10 },
  ]);
  assert.deepEqual(tokens("a[0]._b"), [
    pathToken("a", 0),
    { kind: "open_bracket", offset: 1 },
    numberToken(0, 2),
    { kind: "close_bracket", offset: 3 },
    { kind: "dot", offset: 4 },
    pathToken("_b", 5),
    { kind: "end", offset: 7 },
  ]);
  assert.deepEqual(tokens(".5"), [
    numberToken(0.5, 0),
    { kind: "end", offset: 2 },
  ]);
  // `.` before `$` is not a member dot, and a lone `.` has no digit.
  assert.deepEqual(failure(tokenize("a[0].$b")), {
    message: "invalid numeric literal",
    offset: 4,
  });
});

test("numbers follow the f64 grammar and must be finite", () => {
  assert.equal(numberValue("5."), 5);
  assert.equal(numberValue(".5"), 0.5);
  assert.equal(numberValue("1e3"), 1000);
  assert.equal(numberValue("1E+3"), 1000);
  assert.equal(numberValue("2.5e-1"), 0.25);
  assert.equal(numberValue("1.e2"), 100);
  assert.equal(numberValue("007"), 7);
  assert.equal(numberValue("0.1"), 0.1);
  assert.equal(numberValue("1e-400"), 0);
  // An exponent ends the number: `1e5e` is the number 1e5 and the path `e`.
  assert.deepEqual(tokens("1e5e"), [
    numberToken(100000, 0),
    pathToken("e", 3),
    { kind: "end", offset: 4 },
  ]);
  // A letter ends the number: `0x10` is 0 followed by the path `x10`.
  assert.deepEqual(tokens("0x10"), [
    numberToken(0, 0),
    pathToken("x10", 1),
    { kind: "end", offset: 4 },
  ]);
  assert.deepEqual(failure(tokenize("1e")), {
    message: "invalid numeric literal",
    offset: 0,
  });
  assert.deepEqual(failure(tokenize("1e+")), {
    message: "invalid numeric literal",
    offset: 0,
  });
  assert.deepEqual(failure(tokenize("x + 1.2.3")), {
    message: "invalid numeric literal",
    offset: 4,
  });
  assert.deepEqual(failure(tokenize("x + ..5")), {
    message: "invalid numeric literal",
    offset: 4,
  });
  assert.deepEqual(failure(tokenize("1e400")), {
    message: "numeric literal is outside the supported range",
    offset: 0,
  });
});

test("strings support only the six escapes", () => {
  assert.equal(stringValue('"a\\"b"'), 'a"b');
  assert.equal(stringValue("'it\\'s'"), "it's");
  assert.equal(stringValue('"\\n\\r\\t\\\\"'), "\n\r\t\\");
  assert.equal(stringValue("'say \"hi\"'"), 'say "hi"');
  assert.equal(stringValue('"€ 😀"'), "€ 😀");
  // The error offset is the first byte after the opening quote.
  assert.deepEqual(failure(tokenize('x + "ab\\x"')), {
    message: "unsupported escape \\x",
    offset: 5,
  });
  assert.deepEqual(failure(tokenize('"\\u0041"')), {
    message: "unsupported escape \\u",
    offset: 1,
  });
  assert.deepEqual(failure(tokenize('x + "abc')), {
    message: "unterminated string literal",
    offset: 5,
  });
  assert.deepEqual(failure(tokenize("'abc\"")), {
    message: "unterminated string literal",
    offset: 1,
  });
});

test("operators and punctuation", () => {
  assert.deepEqual(
    tokens("== != > >= < <= && || ! = + - * / ( ) { } [ ] : ,").map((token) =>
      token.kind === "operator" || token.kind === "unary"
        ? token.operator
        : token.kind
    ),
    [
      "equal",
      "not_equal",
      "greater",
      "greater_equal",
      "less",
      "less_equal",
      "and",
      "or",
      "not",
      "assign",
      "add",
      "subtract",
      "multiply",
      "divide",
      "open_paren",
      "close_paren",
      "open_brace",
      "close_brace",
      "open_bracket",
      "close_bracket",
      "colon",
      "comma",
      "end",
    ]
  );
  assert.deepEqual(tokens("a!=b"), [
    pathToken("a", 0),
    { kind: "operator", operator: "not_equal", offset: 1 },
    pathToken("b", 3),
    { kind: "end", offset: 4 },
  ]);
  // A single `&` or `|` reports the byte after it.
  assert.deepEqual(failure(tokenize("a & b")), {
    message: "expected '&' after '&'",
    offset: 3,
  });
  assert.deepEqual(failure(tokenize("a | b")), {
    message: "expected '|' after '|'",
    offset: 3,
  });
});

test("unexpected characters", () => {
  for (const [source, offset] of [
    ["a % b", 2],
    ["a @ b", 2],
    ["# comment", 0],
    ["a ; b", 2],
    ["é", 0],
  ] as const) {
    assert.deepEqual(failure(tokenize(source)), {
      message: "unexpected character",
      offset,
    });
  }
});

test("Unicode whitespace separates tokens; U+FEFF does not", () => {
  // U+00A0 is 2 bytes and U+3000 is 3 bytes.
  assert.deepEqual(tokens("a\u00a0+\u3000b"), [
    pathToken("a", 0),
    { kind: "operator", operator: "add", offset: 3 },
    pathToken("b", 7),
    { kind: "end", offset: 8 },
  ]);
  // U+0085 is Rust whitespace (2 bytes).
  assert.deepEqual(tokens("a\u0085b"), [
    pathToken("a", 0),
    pathToken("b", 3),
    { kind: "end", offset: 4 },
  ]);
  assert.deepEqual(failure(tokenize("a\ufeffb")), {
    message: "unexpected character",
    offset: 1,
  });
});

test("offsets are UTF-8 byte offsets", () => {
  // "€" is 3 bytes: the closing quote is at 4, `%` at 8.
  assert.deepEqual(failure(tokenize('"€" + %')), {
    message: "unexpected character",
    offset: 8,
  });
  // "😀" is 4 bytes (2 UTF-16 units).
  assert.deepEqual(failure(tokenize('"😀" ^')), {
    message: "unexpected character",
    offset: 7,
  });
  assert.deepEqual(tokens("'é' x"), [
    { kind: "literal", literal: { kind: "string", value: "é" }, offset: 0 },
    pathToken("x", 5),
    { kind: "end", offset: 6 },
  ]);
});
