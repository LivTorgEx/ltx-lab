import test from "node:test";
import assert from "node:assert/strict";

import { createBuiltinRegistry } from "../functions";
import { ValueProgramContext } from "../runtime/context";
import { formatEngineError } from "../runtime/errors";
import { compileEffects } from "../runtime/execution";
import { FunctionRegistry } from "../runtime/registry";
import { formatParseError, lineColumn } from "../syntax/errors";
import { parseEffectProgram } from "../syntax/programParser";
import { toJson } from "../value/json";
import { arrayValue, objectValue } from "../value/value";
import { returnStruct } from "./declarations";
import { analyzeProgram, checkProgram } from "./program";
import type { ProgramVariables } from "../runtime/scopes";
import type { Program } from "../syntax/ast";
import type { Value } from "../value/value";
import type { CheckedProgram } from "./program";
import type { CheckError, CheckResult } from "./result";

function parse(source: string): Program {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

function check(source: string): CheckResult<CheckedProgram> {
  return checkProgram(parse(source), source);
}

function passes(source: string): CheckedProgram {
  const result = check(source);
  if (!result.ok) {
    throw new Error(`unexpected check error: ${result.error.message}`);
  }
  return result.value;
}

function problem(source: string): CheckError {
  const result = check(source);
  if (result.ok) {
    throw new Error("expected a check error");
  }
  return result.error;
}

function message(source: string): string {
  return problem(source).message;
}

function number(value: number): Value {
  return { type: "number", value };
}

// Rust libs/quantflow/src/tests/execution.rs

test("module const assignment is rejected at compile time", () => {
  const source = "const level = 1\nfn main():\n    level = 2\n    return level";
  assert.deepEqual(problem(source), {
    message: "const variable `level` is immutable and cannot be assigned",
    offset: 31,
  });
});

test("module scope programs with let and const pass", () => {
  passes(
    "let count = 0\nconst start = 10\nfn main():\n    let step = 1\n    count = count + step\n    return count + start"
  );
});

// Rust libs/quantflow/src/tests/functions/math.rs

test("float functions reject decimal arguments at compile time", () => {
  assert.equal(
    message('fn main():\n    return math.sqrt(decimal.from("4"))'),
    "math.sqrt accepts number values only; cast decimals with number.from"
  );
  for (const source of [
    "fn main():\n    return math.sqrt(16)",
    "fn main():\n    return math.pow(2, 10)",
    "fn main():\n    return math.log(math.exp(2))",
    "fn main():\n    return math.atan2(1, 1)",
    'fn main():\n    return math.sign(decimal.from("2.5"))',
  ]) {
    passes(source);
  }
});

// Rust libs/quantflow/src/tests/declarations.rs

const INDICATOR = [
  'let length = input.number("length", 5, title="Length", description="Candles per side", min=1, max=50, step=1)',
  'let risk = input.decimal("risk", "0.5", min="0.1")',
  'let wicks = input.bool("wicks", true)',
  'let mode = input.string("mode", "close", options=["close", "wick"])',
  'let period = input("period", 14)',
  "",
  "struct Structure:",
  '    @description("1 bullish, -1 bearish")',
  "    trend: number",
  '    @title("Swing high")',
  "    swing_high: number?",
  "",
  "fn main() -> Structure:",
  "    return Structure{trend: length, swing_high: null}",
  "",
].join("\n");

test("typed inputs and struct returns pass the checks", () => {
  const checked = passes(INDICATOR);
  assert.deepEqual(
    checked.structs.map((declared) => declared.name),
    ["Structure"]
  );
  assert.deepEqual([...checked.returnChecks.keys()], ["main"]);
});

test("declared structs keep field order and annotations", () => {
  const program = parse(INDICATOR);
  const checked = passes(INDICATOR);
  const declared = returnStruct(program, checked.structs, "main");
  assert.ok(declared !== null);
  assert.deepEqual(
    declared.fields.map((field) => field.name),
    ["trend", "swing_high"]
  );
  assert.deepEqual(declared.fields[0]?.schema, {
    type: "number",
    nullable: false,
    title: null,
    description: "1 bullish, -1 bearish",
  });
  assert.deepEqual(declared.fields[1]?.schema, {
    type: "number",
    nullable: true,
    title: "Swing high",
    description: null,
  });
});

test("return types are checked when compiling", () => {
  const cases: readonly (readonly [string, CheckError])[] = [
    [
      "fn main() -> Missing:\n    return 1",
      {
        message: "function `main` returns unknown struct `Missing`",
        offset: 0,
      },
    ],
    [
      "struct A:\n    x: number\nstruct B:\n    x: number\nfn main() -> A:\n    return B{x: 1}",
      {
        message: "struct `B` does not match the declared output type",
        offset: 68,
      },
    ],
    [
      "struct A:\n    x: number\n    y: number\nfn main() -> A:\n    return A{x: 1}",
      { message: "required field `y` is missing from `A`", offset: 58 },
    ],
    [
      "struct A:\n    x: number\nfn main() -> A:\n    return A{x: 1, z: 2}",
      { message: "struct `A` has no field `z`", offset: 44 },
    ],
    [
      "struct A:\n    x: number\nfn main() -> A:\n    return 1",
      {
        message: "literal type does not match its declared schema",
        offset: 44,
      },
    ],
    [
      'struct A:\n    x: number\nfn main() -> A:\n    return A{x: "one"}',
      {
        message: "literal type does not match its declared schema",
        offset: 44,
      },
    ],
    [
      "struct A:\n    x: number\nfn main() -> A:\n    let other = Other{x: 1}\n    return A{x: 1}",
      {
        message:
          "unknown struct type `Other`; type names come from titled object schemas",
        offset: 44,
      },
    ],
    [
      'struct A:\n    @color("red")\n    x: number\nfn main() -> A:\n    return A{x: 1}',
      {
        message:
          "struct `A` field `x` has unsupported annotation @color; use @title or @description",
        offset: 14,
      },
    ],
    [
      "struct A:\n    next: A?\nfn main() -> A:\n    return A{next: null}",
      {
        message: "struct `A` field `next`: struct `A` cannot contain itself",
        offset: 14,
      },
    ],
  ];
  for (const [source, expected] of cases) {
    assert.deepEqual(problem(source), expected, source);
  }
});

test("return types are checked at runtime", () => {
  const source =
    "struct A:\n    x: number\nfn main() -> A:\n    let value = $.value\n    return value\n";
  const compiled = compileEffects(source, { analyze: analyzeProgram });
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const run = (value: Value): string => {
    const result = compiled.value.execute(
      new ValueProgramContext(objectValue([["value", value]])),
      new FunctionRegistry()
    );
    return result.ok
      ? JSON.stringify(toJson(result.value))
      : formatEngineError(result.error);
  };
  assert.equal(run(objectValue([["x", number(1)]])), '{"x":1}');
  assert.equal(
    run(number(1)),
    "function `main` must return its declared struct: $ has the wrong type: expected object, got number"
  );
});

test("nested structs resolve to titled object schemas", () => {
  const source = [
    "struct Swing:",
    "    price: number",
    "struct Waves:",
    "    swings: [Swing]",
    "    last: Swing?",
    "fn main() -> Waves:",
    "    return Waves{swings: [Swing{price: 1}], last: null}",
    "",
  ].join("\n");
  const compiled = compileEffects(source, { analyze: analyzeProgram });
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const result = compiled.value.execute(
    new ValueProgramContext(objectValue([])),
    new FunctionRegistry()
  );
  assert.ok(result.ok);
  assert.deepEqual(toJson(result.value), {
    swings: [{ price: 1 }],
    last: null,
  });

  const checked = passes(source);
  const declared = returnStruct(parse(source), checked.structs, "main");
  const last = declared?.fields[1]?.schema;
  assert.ok(last !== undefined && last.type === "object");
  assert.equal(last.title, "Swing");
  assert.equal(last.nullable, true);
  assert.deepEqual([...last.properties.keys()], ["price"]);
});

test("programs without declarations are unchanged", () => {
  const source = "fn main():\n    return Point{x: 1}";
  const checked = passes(source);
  assert.deepEqual(checked.structs, []);
  assert.equal(checked.returnChecks.size, 0);
  assert.equal(returnStruct(parse(source), checked.structs, "main"), null);
});

// Rust libs/strategy_program/src/tests/metadata.rs

test("bot programs with plain and typed inputs pass", () => {
  passes(
    [
      'let tp_pct = input("tp_pct", 0.17)',
      'let direction = input("direction", "both")',
      'let cycles = input.number("max_cycles", 3, min=1, max=10, step=1)',
      'let amount = input.decimal("amount", "1.2", description="Order amount")',
      "fn main():",
      '    alert.info("tick")',
      "",
    ].join("\n")
  );
});

// Function-form rules (Rust validation/program.rs)

test("only declarations and module.start may appear outside functions", () => {
  const only =
    "function-form programs only allow module-level declarations and module.start outside functions";
  assert.deepEqual(problem('alert.info("x")\nfn main():\n    return 1'), {
    message: only,
    offset: 0,
  });
  assert.equal(message("let a = 1\na = 2\nfn main():\n    return a"), only);
  assert.equal(
    message("let a = 1\nif true:\n    let b = 2\nfn main():\n    return a"),
    only
  );
  assert.equal(
    message('let alias = "x"\nmodule.start(alias)\nfn main():\n    return 1'),
    only
  );
  assert.equal(
    message('module.start("x", "y")\nfn main():\n    return 1'),
    only
  );
  passes('module.start("signals")\nfn main():\n    return 1');
});

test("current_price cannot be declared", () => {
  const readOnly =
    "`current_price` is a read-only runtime variable and cannot be declared";
  assert.equal(
    message("let current_price = 1\nfn main():\n    return 1"),
    readOnly
  );
  assert.equal(
    message("fn main():\n    const current_price = 1\n    return 1"),
    readOnly
  );
});

test("module variables are unique and initialisers see earlier ones only", () => {
  assert.deepEqual(problem("let a = 1\nlet a = 2\nfn main():\n    return a"), {
    message: "module variable `a` is already declared",
    offset: 10,
  });
  assert.equal(
    message("let a = b\nlet b = 1\nfn main():\n    return a"),
    "function-form expression references undeclared variable `b`"
  );
  passes("let b = 1\nlet a = b + 1\nfn main():\n    return a");
});

test("paths must start at a declared variable, $ or a host root", () => {
  assert.equal(
    message("fn main():\n    return foo.bar + 1"),
    "function-form expression references undeclared variable `foo`"
  );
  assert.equal(
    message("fn main():\n    let x = 1\n    return x-1"),
    "function-form expression references undeclared variable `x-1`"
  );
  assert.equal(
    message("fn main():\n    return [1, missing][0]"),
    "function-form expression references undeclared variable `missing`"
  );
  assert.equal(
    message("fn main():\n    return math.abs(-value)"),
    "function-form expression references undeclared variable `value`"
  );
  assert.equal(
    message("fn main():\n    return Point{x: other}.x"),
    "function-form expression references undeclared variable `other`"
  );
  assert.equal(
    message("fn main():\n    return 1 if flag else 2"),
    "function-form expression references undeclared variable `flag`"
  );
  passes(
    [
      "fn main(signal):",
      "    let margin = bot.config.margin",
      "    let price = market_decision.price",
      "    let now = current_price",
      "    let raw = $.bot.symbol_key",
      "    let whole = $",
      "    return signal",
    ].join("\n")
  );
});

test("parameters and locals cannot shadow", () => {
  assert.deepEqual(
    problem(
      'let a = 1\nfn main():\n    return a\n@on_action("x")\nfn f(a):\n    return a'
    ),
    {
      message: "function parameter `a` shadows a module variable",
      offset: 50,
    }
  );
  const shadow =
    "local variable `a` is already declared or shadows a module variable";
  assert.equal(message("let a = 1\nfn main():\n    let a = 2"), shadow);
  assert.equal(message("fn main():\n    let a = 1\n    let a = 2"), shadow);
  assert.equal(message("fn main(a):\n    let a = 1"), shadow);
  assert.equal(
    message("fn main():\n    let x = 1\n    for x in [1]:\n        return x"),
    "for loop variable `x` shadows an existing variable"
  );
  assert.equal(
    message("let x = 1\nfn main():\n    for x in [1]:\n        return x"),
    "for loop variable `x` shadows an existing variable"
  );
  assert.equal(
    message("fn main(x):\n    for x in [1]:\n        return x"),
    "for loop variable `x` shadows an existing variable"
  );
});

test("duplicate parameters are rejected", () => {
  // The parser already rejects them; a hand-built tree reaches the check.
  const program: Program = {
    metadata: [],
    structs: [],
    statements: [],
    functions: [
      {
        name: "main",
        parameters: ["a", "a"],
        returnType: null,
        annotations: [],
        body: [{ kind: "return", value: { kind: "path", path: "a" } }],
      },
    ],
  };
  assert.deepEqual(checkProgram(program), {
    ok: false,
    error: {
      message: "function parameter `a` is declared more than once",
      offset: null,
    },
  });
});

test("only let variables can be assigned", () => {
  const immutable = (name: string): string =>
    `const variable \`${name}\` is immutable and cannot be assigned`;
  assert.equal(
    message("fn main():\n    const a = 1\n    a = 2"),
    immutable("a")
  );
  assert.equal(
    message("fn main(signal):\n    signal = 1"),
    immutable("signal")
  );
  assert.equal(
    message("fn main():\n    for x in [1]:\n        x = 2"),
    immutable("x")
  );
  assert.equal(
    message("const state = object.create()\nfn main():\n    state.count = 1"),
    immutable("state")
  );
  assert.equal(
    message("fn main():\n    total = 1"),
    "assignment target `total` is not a declared `let` variable"
  );
  assert.equal(
    message("fn main():\n    a.b = 1"),
    "assignment target `a.b` is not a declared `let` variable"
  );
  passes(
    [
      "let count = 0",
      "let state = object.create()",
      "fn main():",
      "    let step = 1",
      "    step = 2",
      "    count = count + step",
      "    state.count = count",
    ].join("\n")
  );
});

test("if branches and loop bodies are block scopes", () => {
  assert.equal(
    message("fn main():\n    if true:\n        let a = 1\n    return a"),
    "function-form expression references undeclared variable `a`"
  );
  assert.equal(
    message("fn main():\n    for x in [1]:\n        let a = x\n    return a"),
    "function-form expression references undeclared variable `a`"
  );
  assert.equal(
    message("fn main():\n    for x in [1]:\n        let a = x\n    return x"),
    "function-form expression references undeclared variable `x`"
  );
  passes(
    [
      "fn main(signal):",
      "    if signal == null:",
      "        let a = 1",
      "        return a",
      "    else:",
      "        let a = 2",
      "        return a",
    ].join("\n")
  );
});

test("variable types are merged after if", () => {
  // Without else, a branch that changes the type makes it unknown.
  passes(
    'let a = 1\nfn main():\n    if true:\n        a = "s"\n    return str.len(a)'
  );
  // Both branches agree: the type stays known after the if.
  assert.equal(
    message(
      'let a = 1\nfn main():\n    if true:\n        a = "s"\n    else:\n        a = "t"\n    return a + 1'
    ),
    "arithmetic requires numbers of one type, got string"
  );
  // A type the loop body changes is unknown after the loop.
  passes(
    'let a = 1\nfn main():\n    for x in [1]:\n        a = "s"\n    return a + 1'
  );
});

test("each function starts from the module types", () => {
  assert.equal(
    message(
      'let label = "x"\nfn main():\n    return 1\n@on_indicator(60)\nfn tick():\n    return label + 1'
    ),
    "arithmetic requires numbers of one type, got string"
  );
  passes(
    'let label = "x"\nfn main(label2):\n    return 1\nfn other(label3):\n    return str.len(label)'
  );
});

test("for loops need an array when the type is known", () => {
  assert.equal(
    message("fn main():\n    for x in 5:\n        return x"),
    "for loop iterable must be an array"
  );
  passes("fn main():\n    for x in $.items:\n        return x");
  passes("fn main():\n    for x in array.range(0, 3):\n        return x");
});

test("errors carry the byte offset of the failing line", () => {
  const source = [
    "// @program(timeframe=60)",
    "# a comment",
    'let label = "€uro"',
    "",
    "fn main():",
    "    // note",
    "    if true:",
    "        for x in [1]:",
    "            return foo",
  ].join("\n");
  const error = problem(source);
  assert.equal(
    error.message,
    "function-form expression references undeclared variable `foo`"
  );
  assert.ok(error.offset !== null);
  assert.deepEqual(lineColumn(source, error.offset), {
    line: 9,
    column: 13,
    index: source.indexOf("return foo"),
  });
});

test("errors have no offset without source", () => {
  const result = checkProgram(parse("fn main():\n    return foo"));
  assert.deepEqual(result, {
    ok: false,
    error: {
      message: "function-form expression references undeclared variable `foo`",
      offset: null,
    },
  });
});

test("the analyzer plugs into compilation after the built-in checks", () => {
  const compile = (source: string): string => {
    const result = compileEffects(source, { analyze: analyzeProgram });
    return result.ok
      ? "ok"
      : `${result.error.kind}: ${formatEngineError(result.error)}`;
  };
  assert.equal(
    compile("let total = 1\nfn helper():\n    return foo"),
    "compile: function-form programs must define an fn main() entry point"
  );
  assert.equal(
    compile("fn main():\n    return helper(1)\nfn helper():\n    return foo"),
    "compile: function `helper` expects 0 arguments, received 1"
  );
  assert.equal(
    compile("fn main():\n    return foo"),
    "compile: function-form expression references undeclared variable `foo`"
  );
  assert.equal(compile("fn main():\n    return 1"), "ok");
});

// Intentional differences from the live checker: live rejects
// these valid programs; the browser accepts them and still rejects the
// programs that fail at runtime.

function lines(...source: string[]): string {
  return source.join("\n");
}

test("a field assignment needs an object root and keeps it one", () => {
  passes(
    'let state = object.create()\nfn main():\n    state.count = 1\n    return object.get(state, "count")'
  );
  const local = [
    "fn main():",
    "    let state = object.create()",
    "    state.count = 1",
    "    state.last.price = 2",
    '    return object.get(state, "count")',
  ].join("\n");
  passes(local);
  const compiled = compileEffects(local, { analyze: analyzeProgram });
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const result = compiled.value.execute(
    new ValueProgramContext(objectValue([])),
    createBuiltinRegistry({ now: () => 0, symbols: null })
  );
  assert.deepEqual(result.ok ? toJson(result.value) : null, 1);
  assert.equal(
    message(
      "let state = object.create()\nfn main():\n    state.count = 1\n    return state + 1"
    ),
    "arithmetic requires numbers of one type, got object"
  );
  // Unknown roots: the assignment makes them objects.
  passes(
    "fn main():\n    let state = $.state\n    state.count = 1\n    return object.values(state)"
  );
  passes(
    lines(
      "let state = null",
      "fn main():",
      "    if state == null:",
      "        state = object.create()",
      "    state.count = 1"
    )
  );
  // Known non-object roots always fail at runtime.
  assert.equal(
    message(
      'fn main():\n    let n = 5\n    n.x = 1\n    return object.get(n, "x")'
    ),
    "cannot assign through non-object `n` (number)"
  );
  assert.equal(
    message('fn main():\n    let n = "s"\n    n.x = 1\n    return 1'),
    "cannot assign through non-object `n` (string)"
  );
  assert.equal(
    message("fn main():\n    let n = null\n    n.x = 1\n    return n"),
    "cannot assign through non-object `n` (null)"
  );
  // A field assignment stores no new type, so the module variable stays null.
  assert.equal(
    message(
      'let state = null\nfn main():\n    state.x = 1\n    return object.get(state, "x")'
    ),
    "cannot assign through non-object `state` (null)"
  );
});

test("a null module variable some function replaces is unknown", () => {
  const tracker = lines(
    "let last_price = null",
    "fn main():",
    "    return None",
    "@on_indicator(60)",
    "fn tick():",
    "    let change = null",
    "    if last_price != null:",
    "        change = current_price - last_price",
    "    last_price = current_price",
    "    return change"
  );
  passes(tracker);
  const compiled = compileEffects(tracker, { analyze: analyzeProgram });
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const variables: ProgramVariables = new Map();
  const changes = [10, 12, 9].map((price) => {
    const result = compiled.value.executeFunctionWithState(
      "tick",
      [],
      new ValueProgramContext(objectValue([["current_price", number(price)]])),
      new FunctionRegistry(),
      variables
    );
    return result.ok ? toJson(result.value) : formatEngineError(result.error);
  });
  assert.deepEqual(changes, [null, 2, -3]);
  // A type reaches other variables: `previous` stores `last`.
  passes(
    lines(
      "let last = null",
      "let previous = null",
      "fn main():",
      "    if previous != null:",
      "        let move = last - previous",
      "    previous = last",
      "    last = current_price"
    )
  );
  // A value stored behind a line with a problem still counts.
  passes(
    lines(
      "let level = null",
      "fn main():",
      "    if level == null or level + 1 > 2:",
      "        level = 5"
    )
  );
  // Never stored, or only null stored: the variable is always null.
  const alwaysNull = "arithmetic requires numbers of one type, got null";
  assert.equal(
    message("let last = null\nfn main():\n    return current_price - last"),
    alwaysNull
  );
  assert.equal(
    message(
      "let last = null\nfn main():\n    return current_price - last\nfn reset():\n    last = null"
    ),
    alwaysNull
  );
});

test("other module variables start with their initializer type", () => {
  // `main` always starts with the initializer values; a handler's first run
  // may too.
  const usedAsNumber = "arithmetic requires numbers of one type, got string";
  assert.equal(
    message(
      lines(
        'let label = "x"',
        "fn main():",
        "    let next = label + 1",
        "    label = 5"
      )
    ),
    usedAsNumber
  );
  assert.equal(
    message(
      lines(
        'let label = "x"',
        "fn main():",
        "    return None",
        "@on_indicator(60)",
        "fn tick():",
        "    let next = label + 1",
        "    label = 5"
      )
    ),
    usedAsNumber
  );
  // Every stored value is a number: the variable stays a number.
  const notString = "str.len argument 1 has type number; expected string";
  assert.equal(
    message(
      lines(
        "let count = 0",
        "fn main():",
        "    return str.len(count)",
        "@on_indicator(60)",
        "fn tick():",
        "    count = count + 1"
      )
    ),
    notString
  );
  assert.equal(
    message(
      lines(
        "let total = 0",
        "fn main():",
        "    return str.len(total)",
        "@on_indicator(60)",
        "fn tick():",
        "    total = total + current_price"
      )
    ),
    notString
  );
});

test("a null sentinel used before its first store is accepted", () => {
  // Known gap: without null narrowing the checker cannot tell a use before
  // the first store from a guarded one, so these fail on the first run.
  passes(
    lines(
      "let last = null",
      "fn main():",
      "    return None",
      "@on_indicator(60)",
      "fn tick():",
      "    let change = current_price - last",
      "    last = current_price"
    )
  );
  passes(
    lines(
      "fn main():",
      "    let last = null",
      "    for price in $.prices:",
      "        let change = price - last",
      "        last = price"
    )
  );
});

test("a call resets the module variables the callee may store", () => {
  passes(
    lines(
      "let last = null",
      "fn remember(price):",
      "    last = price",
      "fn main():",
      "    last = null",
      "    remember(1)",
      "    return last + 1"
    )
  );
  // Through a nested call.
  passes(
    lines(
      "let last = null",
      "fn store(price):",
      "    last = price",
      "fn remember(price):",
      "    store(price)",
      "fn main():",
      "    last = null",
      "    remember(1)",
      "    return last + 1"
    )
  );
  const usedAsNumber = "arithmetic requires numbers of one type, got string";
  assert.equal(
    message(
      lines(
        'let label = "x"',
        "fn rename():",
        '    label = "y"',
        "fn main():",
        "    rename()",
        "    return label + 1"
      )
    ),
    usedAsNumber
  );
  // `helper` does not store `label`, so `main` still sees the initializer.
  assert.equal(
    message(
      lines(
        'let label = "x"',
        "fn helper():",
        "    return 1",
        "fn main():",
        "    helper()",
        "    return label + 1",
        "@on_indicator(60)",
        "fn tick():",
        "    label = 5"
      )
    ),
    usedAsNumber
  );
});

test("loop bodies are checked for the first and every later iteration", () => {
  passes(
    lines(
      "fn main():",
      "    let previous = null",
      "    let moves = 0",
      "    for price in $.prices:",
      "        if previous != null:",
      "            moves = moves + math.abs(price - previous)",
      "        previous = price",
      "    return moves"
    )
  );
  passes(
    lines(
      "fn main():",
      "    let previous = null",
      "    let index = 0",
      "    for price in $.prices:",
      "        if index > 0:",
      "            let move = price - previous",
      "        previous = price",
      "        index = index + 1"
    )
  );
  // A loop may run zero times: a type its body changes is unknown after it.
  passes(
    'fn main():\n    let a = 1\n    for x in $.items:\n        a = "s"\n    return str.len(a)'
  );
  const usedAsNumber = "arithmetic requires numbers of one type, got string";
  // The first iteration sees the types from before the loop.
  assert.equal(
    message(
      lines(
        "fn main():",
        '    let a = "s"',
        "    for x in $.items:",
        "        let b = a + 1",
        "        a = 1"
      )
    ),
    usedAsNumber
  );
  // Types every iteration keeps stay known, in the body and after the loop.
  assert.equal(
    message(
      lines(
        "fn main():",
        '    let label = "a"',
        "    for price in $.prices:",
        '        label = str.concat(label, "b")',
        "        let next = label + 1"
      )
    ),
    usedAsNumber
  );
  const notString = "str.len argument 1 has type number; expected string";
  assert.equal(
    message(
      lines(
        "fn main():",
        "    let count = 0",
        "    for price in $.prices:",
        "        for step in $.steps:",
        "            count = count + 1",
        "    return str.len(count)"
      )
    ),
    notString
  );
  // An accumulator stays a number with an unknown addend.
  assert.equal(
    message(
      lines(
        "fn main():",
        "    let total = 0",
        "    for price in $.prices:",
        "        total = total + price",
        "    return str.len(total)"
      )
    ),
    notString
  );
  assert.equal(
    message(
      lines(
        "fn main():",
        "    let total = 0",
        "    for candle in $.candles:",
        "        total = total + candle.close",
        '    return str.concat(total, "x")'
      )
    ),
    "str.concat argument 1 has type number; expected string"
  );
});

test("types passed along a chain in nested loops are unknown after them", () => {
  const chain = (use: string): string =>
    lines(
      "fn main():",
      "    let a = 1",
      "    let b = 1",
      "    let c = 1",
      "    let d = 1",
      "    for x in $.items:",
      "        for y in $.items:",
      "            d = c",
      "            c = b",
      "            b = a",
      '            a = "s"',
      `    return ${use}`
    );
  // `d` is still a number after one item and a string after two (four
  // iterations), so both uses are valid for some input.
  const cases: readonly (readonly [string, number])[] = [
    ["d + 1", 1],
    ["str.len(d)", 2],
  ];
  for (const [use, items] of cases) {
    const source = chain(use);
    passes(source);
    const compiled = compileEffects(source, { analyze: analyzeProgram });
    if (!compiled.ok) {
      throw new Error(formatEngineError(compiled.error));
    }
    const result = compiled.value.execute(
      new ValueProgramContext(
        objectValue([
          ["items", arrayValue(Array.from({ length: items }, () => number(0)))],
        ])
      ),
      createBuiltinRegistry({ now: () => 0, symbols: null })
    );
    assert.equal(result.ok ? "ok" : formatEngineError(result.error), "ok");
  }
});

// Script form (programs without functions)

test("script-form programs only get the type and Err rules", () => {
  const checkScript = (source: string): string => {
    const result = checkProgram(parse(source), source);
    return result.ok ? "ok" : result.error.message;
  };
  assert.equal(
    checkScript('return Err("a", "b")'),
    "Err expects exactly one string message"
  );
  assert.equal(checkScript("return Err(1)"), "Err message must be a string");
  assert.equal(checkScript('return Err("bad")'), "ok");
  assert.equal(checkScript("let a = 1\na = 2\nreturn a"), "ok");
  assert.equal(
    checkScript("const a = 1\na = 2"),
    "const variable `a` is immutable and cannot be assigned"
  );
  assert.equal(
    checkScript("value = 1\nreturn value"),
    "const variable `value` is immutable and cannot be assigned"
  );
  assert.equal(
    checkScript("let a = 1\nlet a = 2"),
    "local variable `a` is already declared"
  );
  assert.equal(checkScript("let a = $.x\nlet a = 2"), "ok");
  assert.equal(
    checkScript(
      'let a = 1\nif true:\n    a = "s"\nelse:\n    a = "t"\nreturn a + 1'
    ),
    "arithmetic requires numbers of one type, got string"
  );
  assert.equal(
    checkScript("for x in 1:\n    return x"),
    "for loop iterable must be an array"
  );
  // A type the loop body changes is unknown after the loop (live keeps the
  // number, and `a + $.d` would then be a number too).
  assert.equal(
    checkScript(
      "let a = 0\nfor x in $.xs:\n    a = decimal.from(x)\nlet b = a + $.d\nreturn b * decimal.from(2)"
    ),
    "ok"
  );
  assert.equal(
    checkScript("let a = 0\nfor x in $.xs:\n    let b = str.len(a)"),
    "str.len argument 1 has type number; expected string"
  );
});
