import test from "node:test";
import assert from "node:assert/strict";

import { NAMED_ARGUMENTS_TYPE } from "./ast";
import { formatParseError, lineColumn } from "./errors";
import { parseEffectProgram, parseProgram } from "./programParser";
import type {
  Annotation,
  Expression,
  FunctionDefinition,
  Program,
  Statement,
} from "./ast";
import type { ParseError, ParseResult } from "./errors";

function value<T>(result: ParseResult<T>): T {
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

function program(source: string): Program {
  return value(parseProgram(source));
}

function effectProgram(source: string): Program {
  return value(parseEffectProgram(source));
}

function rejects(source: string, message: string, offset: number): void {
  assert.deepEqual(
    failure(parseEffectProgram(source)),
    { message, offset },
    source
  );
  assert.deepEqual(failure(parseProgram(source)), { message, offset }, source);
}

function onlyFunction(parsed: Program): FunctionDefinition {
  const [first] = parsed.functions;
  if (first === undefined || parsed.functions.length !== 1) {
    throw new Error("expected exactly one function");
  }
  return first;
}

function kinds(statements: readonly Statement[]): string[] {
  return statements.map((statement) => statement.kind);
}

const nil: Expression = { kind: "literal", literal: { kind: "null" } };

function num(number: number): Expression {
  return { kind: "literal", literal: { kind: "number", value: number } };
}

function str(text: string): Expression {
  return { kind: "literal", literal: { kind: "string", value: text } };
}

function path(text: string): Expression {
  return { kind: "path", path: text };
}

// --- libs/ast src/tests/parser/program.rs vectors ---

const STRUCT_SOURCE =
  'let swing_length = input.number("swing_length", 5, min=1)\n' +
  "\n" +
  "struct Swing:\n" +
  "    price: number\n" +
  "    index: number\n" +
  "\n" +
  "struct SmcStructure:\n" +
  '    @description("1 bullish, -1 bearish")\n' +
  "    trend: number\n" +
  '    @title("Swing high")\n' +
  '    @description("Last confirmed swing high")\n' +
  "    swing_high: number?\n" +
  "    swings: [Swing]\n" +
  "    ratio: decimal?\n" +
  "\n" +
  "fn main() -> SmcStructure:\n" +
  "    return SmcStructure{trend: 0, swing_high: null, swings: [], ratio: null}\n";

test("parses_struct_declarations_with_field_annotations", () => {
  const parsed = program(STRUCT_SOURCE);
  assert.deepEqual(
    parsed.structs.map((definition) => definition.name),
    ["Swing", "SmcStructure"]
  );
  const fields = parsed.structs[1]?.fields ?? [];
  assert.equal(fields.length, 4);
  assert.equal(fields[0]?.name, "trend");
  assert.deepEqual(fields[0]?.annotations, [
    {
      name: "description",
      arguments: [{ name: null, value: str("1 bullish, -1 bearish") }],
    },
  ]);
  assert.deepEqual(fields[1]?.fieldType, { kind: "number", nullable: true });
  assert.deepEqual(
    fields[1]?.annotations.map((annotation) => annotation.name),
    ["title", "description"]
  );
  assert.deepEqual(fields[2]?.fieldType, {
    kind: "array",
    items: { kind: "struct", name: "Swing", nullable: false },
    nullable: false,
  });
  assert.deepEqual(fields[2]?.annotations, []);
  assert.deepEqual(fields[3]?.fieldType, { kind: "decimal", nullable: true });
  assert.equal(parsed.statements.length, 1);
  assert.deepEqual(parsed.statements[0], {
    kind: "declare",
    declaration: "let",
    name: "swing_length",
    value: {
      kind: "call",
      function: "input.number",
      arguments: [
        str("swing_length"),
        num(5),
        {
          kind: "struct",
          typeName: NAMED_ARGUMENTS_TYPE,
          fields: [{ name: "min", value: num(1) }],
        },
      ],
    },
  });
});

test("parses_function_return_types", () => {
  const main = onlyFunction(program(STRUCT_SOURCE));
  assert.equal(main.name, "main");
  assert.deepEqual(main.parameters, []);
  assert.equal(main.returnType, "SmcStructure");
  assert.deepEqual(main.body, [
    {
      kind: "return",
      value: {
        kind: "struct",
        typeName: "SmcStructure",
        fields: [
          { name: "trend", value: num(0) },
          { name: "swing_high", value: nil },
          { name: "swings", value: { kind: "array", items: [] } },
          { name: "ratio", value: nil },
        ],
      },
    },
  ]);

  const untyped = onlyFunction(program("fn main(value):\n    return value"));
  assert.equal(untyped.returnType, null);
  assert.deepEqual(untyped.parameters, ["value"]);
});

test("rejects_invalid_struct_declarations", () => {
  rejects(
    "struct Empty:\nfn main():\n    return 1",
    "expected an indented block",
    14
  );
  rejects(
    "struct Bad:\n    value number\nfn main():\n    return 1",
    "struct fields must use `<name>: <type>`",
    16
  );
  rejects(
    "struct Bad:\n    value: integer?!\nfn main():\n    return 1",
    "field type must be number, decimal, boolean, string, [type], or a struct name",
    16
  );
  rejects(
    "struct Twice:\n    value: number\n    value: string\nfn main():\n    return 1",
    "struct `Twice` declares field `value` more than once",
    36
  );
  rejects(
    'struct Dangling:\n    value: number\n    @description("orphan")\nfn main():\n    return 1',
    "struct field annotations must be followed by a field",
    0
  );
  rejects(
    "struct Same:\n    value: number\nstruct Same:\n    other: number\nfn main():\n    return 1",
    "struct `Same` is declared more than once",
    31
  );
  rejects(
    "fn main() -> :\n    return 1",
    "function return type must be a struct name",
    0
  );
});

// --- libs/ast src/parser/program.rs vectors ---

test("parses_python_assignments_and_indented_blocks", () => {
  const parsed = program(
    "price = $.price\n" +
      "risk = math.abs(price - $.reference)\n" +
      "if risk > $.max_risk:\n" +
      "    return None\n" +
      "return risk"
  );
  assert.deepEqual(kinds(parsed.statements), [
    "assign",
    "assign",
    "if",
    "return",
  ]);
  assert.deepEqual(parsed.statements[2], {
    kind: "if",
    condition: {
      kind: "binary",
      left: path("risk"),
      operator: "greater",
      right: path("$.max_risk"),
    },
    thenBranch: [{ kind: "return", value: nil }],
    elseBranch: null,
  });
});

test("parses_context_mutations_as_statements_before_return", () => {
  const parsed = program(
    'runtime.set("orders", $.order_id, $.mapping)\n' +
      "return $.run_context.orders"
  );
  assert.deepEqual(kinds(parsed.statements), ["expression", "return"]);
  const [first] = parsed.statements;
  assert.equal(
    first?.kind === "expression" && first.expression.kind === "call"
      ? first.expression.function
      : null,
    "runtime.set"
  );
  assert.deepEqual(kinds(program("cursor.set(1)\nreturn 2").statements), [
    "expression",
    "return",
  ]);
});

test("rejects_brace_blocks", () => {
  rejects("if True {\n    return 1\n}", "expected ':' after if condition", 0);
});

// --- libs/ast tests/foreach.rs vectors ---

test("parses_for_each_loop_with_nested_block", () => {
  const parsed = program(
    "for position in $.positions:\n" +
      "    if position.active:\n" +
      "        total = total + position.notional\n" +
      "return total"
  );
  assert.deepEqual(kinds(parsed.statements), ["for_each", "return"]);
  const [loop] = parsed.statements;
  assert.deepEqual(loop, {
    kind: "for_each",
    variable: "position",
    iterable: path("$.positions"),
    body: [
      {
        kind: "if",
        condition: path("position.active"),
        thenBranch: [
          {
            kind: "assign",
            path: "total",
            value: {
              kind: "binary",
              left: path("total"),
              operator: "add",
              right: path("position.notional"),
            },
          },
        ],
        elseBranch: null,
      },
    ],
  });
});

test("rejects_invalid_for_each_headers", () => {
  rejects(
    "for position $.positions:\n    return position",
    "expected `for <identifier> in <array>:`",
    0
  );
  rejects(
    "for 1position in $.positions:\n    return 1",
    "for loop variable must be an identifier",
    4
  );
  rejects(
    "for position in :\n    return position",
    "for loop iterable cannot be empty",
    17
  );
  rejects(
    "for position in $.positions\n    return position",
    "expected ':' after for loop header",
    0
  );
});

// --- Statement forms ---

test("effect programs keep trailing expressions as statements", () => {
  const source = "x = 1\nmath.abs(x)";
  assert.deepEqual(kinds(program(source).statements), ["assign", "return"]);
  assert.deepEqual(kinds(effectProgram(source).statements), [
    "assign",
    "expression",
  ]);
});

test("declarations, returns and assignments", () => {
  const main = onlyFunction(
    effectProgram(
      "fn main():\n" +
        "    let a = 1\n" +
        "    const b = 2\n" +
        "    state.levels.count = a\n" +
        "    x=a==b\n" +
        '    label = "a=b"\n' +
        "    return"
    )
  );
  assert.deepEqual(main.body, [
    { kind: "declare", declaration: "let", name: "a", value: num(1) },
    { kind: "declare", declaration: "const", name: "b", value: num(2) },
    { kind: "assign", path: "state.levels.count", value: path("a") },
    {
      kind: "assign",
      path: "x",
      value: {
        kind: "binary",
        left: path("a"),
        operator: "equal",
        right: path("b"),
      },
    },
    { kind: "assign", path: "label", value: str("a=b") },
    { kind: "return", value: nil },
  ]);
  rejects("let 1x = 2", "declaration name must be an identifier", 0);
  rejects("let x", "declaration must use `<name> = <expression>`", 0);
  rejects("let x == 1", "declaration must use `<name> = <expression>`", 0);
  rejects("var x = 1", "`var` is not a declaration; use `let` or `const`", 0);
});

test("assignment targets are dotted identifier paths", () => {
  for (const source of [
    "a[0] = 1",
    "$.x = 1",
    "a..b = 1",
    "a. b = 1",
    "x-1 = 2",
  ]) {
    rejects(source, "assignment target must be a dotted identifier path", 0);
  }
});

test("assignment quirk: a bare statement with != <= >= or a named argument fails", () => {
  for (const statement of [
    "a != b",
    "a <= b",
    "a >= b",
    'order.place("long", 1, mark="grid")',
    "f(x=1)",
  ]) {
    rejects(
      `fn main():\n    ${statement}`,
      "assignment target must be a dotted identifier path",
      15
    );
  }
  // Keyword lines and `==` are not affected.
  const main = onlyFunction(
    effectProgram(
      "fn main():\n" +
        "    if a != b:\n" +
        "        return a <= b\n" +
        "    let ok = a >= b\n" +
        '    let r = f(x=1, y="=")\n' +
        "    a == b\n" +
        '    f("=")\n' +
        "    f('a\\'=')\n" +
        "    x = a <= b"
    )
  );
  assert.deepEqual(kinds(main.body), [
    "if",
    "declare",
    "declare",
    "expression",
    "expression",
    "expression",
    "assign",
  ]);
});

test("if/else blocks", () => {
  const parsed = effectProgram(
    "if a:\n    x = 1\nelse:\n    x = 2\n    y = 3\nz = 4"
  );
  assert.deepEqual(parsed.statements, [
    {
      kind: "if",
      condition: path("a"),
      thenBranch: [{ kind: "assign", path: "x", value: num(1) }],
      elseBranch: [
        { kind: "assign", path: "x", value: num(2) },
        { kind: "assign", path: "y", value: num(3) },
      ],
    },
    { kind: "assign", path: "z", value: num(4) },
  ]);
  const nested = onlyFunction(
    effectProgram(
      "fn main():\n" +
        "    if a:\n" +
        "        if b:\n" +
        "            return 1\n" +
        "        else:\n" +
        "            return 2\n" +
        "    else:\n" +
        "        return 3"
    )
  );
  assert.deepEqual(nested.body, [
    {
      kind: "if",
      condition: path("a"),
      thenBranch: [
        {
          kind: "if",
          condition: path("b"),
          thenBranch: [{ kind: "return", value: num(1) }],
          elseBranch: [{ kind: "return", value: num(2) }],
        },
      ],
      elseBranch: [{ kind: "return", value: num(3) }],
    },
  ]);
  rejects("if a:\n    x = 1\nelse:\nx = 2", "expected an indented block", 22);
  // `else :` is not an else line.
  rejects(
    "if a:\n    x = 1\nelse :\n    x = 2",
    "unsupported Python statement",
    16
  );
});

test("unsupported statements", () => {
  for (const source of ["while x:", "elif x:", "else:", "try:"]) {
    rejects(`${source}\n    x = 1`, "unsupported Python statement", 0);
  }
  // Any expression statement that starts with `else` is rejected.
  rejects("elsewhere", "unsupported Python statement", 0);
  assert.deepEqual(kinds(effectProgram("elsewhere = 1").statements), [
    "assign",
  ]);
});

// --- Indentation and comments ---

test("tabs in indentation are rejected", () => {
  rejects(
    "fn main():\n\treturn 1",
    "tabs are not supported for indentation",
    11
  );
  rejects(
    "fn main():\n  \treturn 1",
    "tabs are not supported for indentation",
    13
  );
  // The tab check runs before blank and comment lines are skipped.
  rejects("x = 1\n\t\ny = 2", "tabs are not supported for indentation", 6);
  rejects(
    "x = 1\n  \t# note\ny = 2",
    "tabs are not supported for indentation",
    8
  );
  // Tabs after the indentation are whitespace.
  assert.deepEqual(effectProgram("x =\t1\t").statements, [
    { kind: "assign", path: "x", value: num(1) },
  ]);
});

test("indentation errors", () => {
  rejects("    x = 1", "unexpected indentation", 4);
  rejects("x = 1\n    y = 2", "unexpected indentation", 10);
  rejects("fn main():\nreturn 1", "expected an indented block", 11);
  rejects("fn main():", "expected an indented block", 0);
  rejects("fn main():\n    x = 1\n      y = 2", "unexpected indentation", 27);
  rejects(
    "fn main():\n    if a:\n        x = 1\n  y = 2",
    "unexpected indentation",
    37
  );
});

test("comments and blank lines", () => {
  const parsed = effectProgram(
    "# heading\n" +
      "// not metadata\n" +
      "\n" +
      "fn main():\n" +
      "    # inside\n" +
      "    // also a comment\n" +
      "\n" +
      "    return 1\n"
  );
  assert.deepEqual(parsed.metadata, []);
  assert.deepEqual(onlyFunction(parsed).body, [
    { kind: "return", value: num(1) },
  ]);
  // There are no inline comments.
  rejects("x = 1 # note", "unexpected character", 4);
});

test("empty programs", () => {
  for (const source of [
    "",
    "   \n\n",
    "# only a comment\n// and another",
    "// @program(timeframe=60)\n",
    "struct A:\n    x: number",
  ]) {
    rejects(source, "program cannot be empty", 0);
  }
});

test("CRLF line endings", () => {
  const main = onlyFunction(
    effectProgram("fn main():\r\n    x = 1\r\n    return x\r\n")
  );
  assert.deepEqual(kinds(main.body), ["assign", "return"]);
  // The `\r` bytes count in offsets: line 2 starts at byte 11.
  rejects("let a = 1\r\nlet b = *", "expected expression", 19);
});

// --- Metadata ---

test("program metadata comes from // @ lines before code", () => {
  const parsed = effectProgram(
    "// @program(timeframe=60)\n" +
      "//@secure_timeframes(60, 300)\n" +
      "// @note(text = 'a, b')\n" +
      "fn main(signal):\n" +
      "    return None"
  );
  const expected: Annotation[] = [
    { name: "program", arguments: [{ name: "timeframe", value: num(60) }] },
    {
      name: "secure_timeframes",
      arguments: [
        { name: null, value: num(60) },
        { name: null, value: num(300) },
      ],
    },
    { name: "note", arguments: [{ name: "text", value: str("a, b") }] },
  ];
  assert.deepEqual(parsed.metadata, expected);
});

test("metadata after code or indented metadata is rejected", () => {
  rejects(
    "fn main():\n    return None\n// @program(timeframe=60)",
    "program metadata must appear before program code",
    30
  );
  rejects(
    "fn main():\n    // @program()\n    return 1",
    "program metadata must appear before program code",
    18
  );
  rejects(
    "  // @program(timeframe=60)\nfn main():\n    return 1",
    "program metadata must be unindented",
    2
  );
});

// --- Functions and annotations ---

test("annotated functions", () => {
  const parsed = effectProgram(
    "fn main(signal):\n" +
      "    return None\n" +
      "\n" +
      "@on_indicator(60)\n" +
      "fn on_minute():\n" +
      "    return 1\n" +
      "\n" +
      '@on_action("grid")\n' +
      '@title("Grid")\n' +
      "fn on_grid(values):\n" +
      "    return values\n" +
      "@on_market_decision()\n" +
      "fn on_decision():\n" +
      "    return 2\n" +
      "@ spaced ()\n" +
      "fn spaced():\n" +
      "    return 3"
  );
  assert.deepEqual(
    parsed.functions.map((definition) => ({
      name: definition.name,
      parameters: definition.parameters,
      annotations: definition.annotations,
    })),
    [
      { name: "main", parameters: ["signal"], annotations: [] },
      {
        name: "on_minute",
        parameters: [],
        annotations: [
          { name: "on_indicator", arguments: [{ name: null, value: num(60) }] },
        ],
      },
      {
        name: "on_grid",
        parameters: ["values"],
        annotations: [
          {
            name: "on_action",
            arguments: [{ name: null, value: str("grid") }],
          },
          { name: "title", arguments: [{ name: null, value: str("Grid") }] },
        ],
      },
      {
        name: "on_decision",
        parameters: [],
        annotations: [{ name: "on_market_decision", arguments: [] }],
      },
      {
        name: "spaced",
        parameters: [],
        annotations: [{ name: "spaced", arguments: [] }],
      },
    ]
  );
});

test("annotations need parentheses", () => {
  rejects(
    "@on_market_decision\nfn on_md():\n    return None",
    "annotations must use @name(...)",
    0
  );
  rejects(
    "x = 1\n@on_indicator 60\nfn f():\n    return 1",
    "annotations must use @name(...)",
    6
  );
});

test("annotation errors", () => {
  rejects(
    "@1foo()\nfn f():\n    return 1",
    "annotation name must be an identifier",
    0
  );
  rejects(
    "@foo() extra\nfn f():\n    return 1",
    "expected ')' after annotation arguments",
    0
  );
  // A split error always reports byte 0.
  rejects(
    "fn main():\n    return 1\n@foo((1)\nfn g():\n    return 2",
    "invalid annotation arguments",
    0
  );
  rejects(
    '@foo("open)\nfn g():\n    return 2',
    "invalid annotation arguments",
    0
  );
  // `a <= b` reads as the named argument `a <`.
  rejects(
    "@foo(a <= b)\nfn g():\n    return 2",
    "annotation argument name must be an identifier",
    0
  );
  // Argument expression errors add the line offset to the argument offset.
  rejects("x = 1\n@foo(1 +)\nfn f():\n    return 1", "expected expression", 9);
  rejects("@on_indicator(60)\nx = 1", "expected function declaration", 18);
  rejects(
    "fn main():\n    return 1\n@on_indicator(60)",
    "annotation must be followed by a top-level function declaration",
    24
  );
  rejects(
    "@on_indicator(60)\n    fn f():\n        return 1",
    "function declarations must be top-level",
    22
  );
});

test("annotation arguments split at top-level commas", () => {
  const parsed = effectProgram(
    '@foo("a,b", [1, 2], k=f(1, 2), ,)\nfn g():\n    return 1'
  );
  assert.deepEqual(onlyFunction(parsed).annotations, [
    {
      name: "foo",
      arguments: [
        { name: null, value: str("a,b") },
        { name: null, value: { kind: "array", items: [num(1), num(2)] } },
        {
          name: "k",
          value: { kind: "call", function: "f", arguments: [num(1), num(2)] },
        },
      ],
    },
  ]);
});

test("function headers", () => {
  const header = (line: string): FunctionDefinition =>
    onlyFunction(effectProgram(`${line}\n    return 1`));
  assert.deepEqual(header("fn f( a , b ):").parameters, ["a", "b"]);
  assert.equal(header("fn f(x) ->Result:").returnType, "Result");
  assert.equal(header("fn f()->R :").returnType, "R");
  const errors: readonly (readonly [string, string])[] = [
    ["fn main:", "expected fn name(...): function signature"],
    ["fn main()", "expected ':' after function signature"],
    ["fn 1main():", "function name must be an identifier"],
    ["fn main(a, a):", "function parameters must be unique"],
    ["fn main(a, 1b):", "function parameters must be identifiers"],
    ["fn main(a,):", "function parameters must be identifiers"],
    ["fn main(a b):", "function parameters must be identifiers"],
    // Without `->` the signature is not trimmed before the `)` check.
    ["fn main(a) :", "expected ')' after function parameters"],
    ["fn main() -> [Swing]:", "function return type must be a struct name"],
  ];
  for (const [line, message] of errors) {
    rejects(`${line}\n    return 1`, message, 0);
  }
});

// --- Structs ---

test("struct field types", () => {
  const parsed = effectProgram(
    "struct T:\n" +
      "    a: [number?]?\n" +
      "    b: [[string]]\n" +
      "    c: [ boolean ]\n" +
      "    d: number ?\n" +
      "    e: Other\n" +
      "fn main():\n" +
      "    return 1"
  );
  assert.deepEqual(
    parsed.structs[0]?.fields.map((field) => field.fieldType),
    [
      {
        kind: "array",
        items: { kind: "number", nullable: true },
        nullable: true,
      },
      {
        kind: "array",
        items: {
          kind: "array",
          items: { kind: "string", nullable: false },
          nullable: false,
        },
        nullable: false,
      },
      {
        kind: "array",
        items: { kind: "boolean", nullable: false },
        nullable: false,
      },
      { kind: "number", nullable: true },
      { kind: "struct", name: "Other", nullable: false },
    ]
  );
  rejects(
    "struct A:\n    x: []\nfn main():\n    return 1",
    "field type must be number, decimal, boolean, string, [type], or a struct name",
    14
  );
  rejects(
    "struct A:\n    1x: number\nfn main():\n    return 1",
    "struct field name must be an identifier",
    14
  );
  rejects(
    "struct A:\n    x: number\n      y: number\nfn main():\n    return 1",
    "unexpected indentation",
    30
  );
  // Without the colon the line is an expression statement.
  rejects(
    "struct Foo\nfn main():\n    return 1",
    "unexpected token after expression",
    7
  );
});

// --- Named arguments ---

test("named arguments are packed in declarations and returns", () => {
  const parsed = effectProgram(
    'let n = input.number("n", 5, min=1, max=10)\n' +
      "fn main():\n" +
      '    return position.open("long", amount=1)'
  );
  assert.deepEqual(parsed.statements[0], {
    kind: "declare",
    declaration: "let",
    name: "n",
    value: {
      kind: "call",
      function: "input.number",
      arguments: [
        str("n"),
        num(5),
        {
          kind: "struct",
          typeName: NAMED_ARGUMENTS_TYPE,
          fields: [
            { name: "min", value: num(1) },
            { name: "max", value: num(10) },
          ],
        },
      ],
    },
  });
  assert.deepEqual(onlyFunction(parsed).body, [
    {
      kind: "return",
      value: {
        kind: "call",
        function: "position.open",
        arguments: [
          str("long"),
          {
            kind: "struct",
            typeName: NAMED_ARGUMENTS_TYPE,
            fields: [{ name: "amount", value: num(1) }],
          },
        ],
      },
    },
  ]);
});

// --- Offsets ---

test("expression errors report program byte offsets", () => {
  rejects("if a +:\n    x = 1", "expected expression", 6);
  rejects("fn main():\n    return 1 +", "expected expression", 25);
  rejects("for item in $.items +:\n    x = item", "expected expression", 21);
  // The variable offset skips the spaces after `for`.
  rejects(
    "for  1x in a:\n    x = 1",
    "for loop variable must be an identifier",
    5
  );
  // Assignment values start one byte after the target, as in the live parser.
  rejects("x = 1\ny = 1 +", "expected expression", 11);
});

test("byte offsets with non-ASCII text", () => {
  // "# 価格\n" is 9 bytes; `*` is 16 bytes into the second line.
  const source = '# 価格\nlet s = "€" + *';
  const error = failure(parseEffectProgram(source));
  assert.deepEqual(error, { message: "expected expression", offset: 25 });
  assert.deepEqual(lineColumn(source, error.offset), {
    line: 2,
    column: 15,
    index: 19,
  });
  rejects("é = 1", "assignment target must be a dotted identifier path", 0);
  rejects('x = "😀"\n\tx = 1', "tabs are not supported for indentation", 11);
});

// --- A complete bot program ---

test("a complete bot program", () => {
  const parsed = effectProgram(
    "// @program(timeframe=60)\n" +
      "// @secure_timeframes(60, 300)\n" +
      "# Mean reversion entry\n" +
      'let fast = input.number("fast", 9, min=1, max=200)\n' +
      "const slow_period = 21\n" +
      "\n" +
      "struct Signal:\n" +
      '    @title("Direction")\n' +
      "    direction: string\n" +
      "    strength: number?\n" +
      "\n" +
      "fn signal_strength(value) -> Signal:\n" +
      '    return Signal{direction: "long" if value > 0 else "short", strength: math.abs(value)}\n' +
      "\n" +
      "fn main(signal):\n" +
      "    if signal == None:\n" +
      "        return None\n" +
      "    state.count = 0\n" +
      '    position.open("long", decimal.from(10))\n' +
      "\n" +
      "@on_indicator(60)\n" +
      "fn on_minute():\n" +
      "    let gap = ta.ema(9)[1].value - ta.ema(21).value\n" +
      "    if not gap > 0 and state.count < 3:\n" +
      "        state.count = state.count + 1\n" +
      "    else:\n" +
      '        alert.info("skip")\n' +
      "    for level in [1, 2, 3]:\n" +
      '        order.place("long", level, "grid")\n' +
      "\n" +
      '@on_action("set_amount")\n' +
      "fn on_set_amount(values):\n" +
      "    state.amount = values.amount\n"
  );
  assert.deepEqual(
    parsed.metadata.map((annotation) => annotation.name),
    ["program", "secure_timeframes"]
  );
  assert.deepEqual(kinds(parsed.statements), ["declare", "declare"]);
  assert.deepEqual(
    parsed.structs.map((definition) => definition.name),
    ["Signal"]
  );
  assert.deepEqual(
    parsed.functions.map((definition) => [
      definition.name,
      definition.annotations.map((annotation) => annotation.name),
    ]),
    [
      ["signal_strength", []],
      ["main", []],
      ["on_minute", ["on_indicator"]],
      ["on_set_amount", ["on_action"]],
    ]
  );
  const onMinute = parsed.functions[2];
  assert.deepEqual(kinds(onMinute?.body ?? []), ["declare", "if", "for_each"]);
  const condition = onMinute?.body[1];
  assert.deepEqual(condition?.kind === "if" ? condition.condition : null, {
    kind: "binary",
    left: {
      kind: "binary",
      left: { kind: "unary", operator: "not", operand: path("gap") },
      operator: "greater",
      right: num(0),
    },
    operator: "and",
    right: {
      kind: "binary",
      left: path("state.count"),
      operator: "less",
      right: num(3),
    },
  });
});
