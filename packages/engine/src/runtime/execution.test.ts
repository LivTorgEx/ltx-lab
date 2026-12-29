import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import { fail, ok } from "../value/result";
import {
  NULL_VALUE,
  arrayValue,
  objectValue,
  stringValue,
} from "../value/value";
import { ValueProgramContext } from "./context";
import { formatEngineError } from "./errors";
import { CompiledProgram, compileEffects } from "./execution";
import { FunctionRegistry } from "./registry";
import type { JsonValue } from "../value/json";
import type { Value } from "../value/value";
import type { EngineError, EngineResult } from "./errors";
import type { CompileOptions } from "./execution";
import type { ProgramVariables } from "./scopes";

function number(value: number): Value {
  return { type: "number", value };
}

function decimal(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return { type: "decimal", value: parsed.value };
}

function compiled(source: string, options?: CompileOptions): CompiledProgram {
  const result = compileEffects(source, options);
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.value;
}

function compileFailure(source: string, options?: CompileOptions): EngineError {
  const result = compileEffects(source, options);
  if (result.ok) {
    throw new Error("expected a compile error");
  }
  return result.error;
}

function outcome(result: EngineResult<Value>): JsonValue {
  return result.ok
    ? toJson(result.value)
    : `${result.error.kind}: ${formatEngineError(result.error)}`;
}

function run(
  source: string,
  context: Value = objectValue([]),
  functions: FunctionRegistry = new FunctionRegistry()
): JsonValue {
  return outcome(
    compiled(source).execute(new ValueProgramContext(context), functions)
  );
}

function lines(...source: string[]): string {
  return source.join("\n");
}

function variablesJson(variables: ProgramVariables): JsonValue {
  return toJson(objectValue(variables));
}

/** Test-only host functions. */
function testFunctions(): FunctionRegistry {
  const functions = new FunctionRegistry();
  functions.register("test.capture", (args) => ok(arrayValue(args)));
  functions.register("test.get", ([object, key]) => {
    if (object?.type !== "object" || key?.type !== "string") {
      return fail("test.get expects an object and a key");
    }
    return ok(object.entries.get(key.value) ?? NULL_VALUE);
  });
  functions.register("test.join", ([left, right]) =>
    left?.type === "string" && right?.type === "string"
      ? ok(stringValue(`${left.value}-${right.value}`))
      : fail("test.join expects two strings")
  );
  return functions;
}

// libs/quantflow/src/tests/execution.rs
test("module scope persists between calls and locals reset", () => {
  const program = compiled(
    lines(
      "let count = 0",
      "const start = 10",
      "fn main():",
      "    let step = 1",
      "    count = count + step",
      "    return count + start"
    )
  );
  const variables: ProgramVariables = new Map();
  const context = new ValueProgramContext(objectValue([]));
  const functions = new FunctionRegistry();
  const results = [0, 1, 2].map(() =>
    outcome(
      program.executeFunctionWithState(
        "main",
        [],
        context,
        functions,
        variables
      )
    )
  );
  assert.deepEqual(results, [11, 12, 13]);
  assert.deepEqual(variablesJson(variables), { count: 3, start: 10 });
});

test("assigning a module const fails at runtime too", () => {
  assert.equal(
    run(
      lines(
        "const level = 1",
        "fn main():",
        "    level = 2",
        "    return level"
      )
    ),
    "runtime: const variable `level` is immutable"
  );
});

// libs/quantflow/tests/quantflow.rs
test("executes an action program without a return value", () => {
  let calls = 0;
  const functions = new FunctionRegistry();
  functions.register("test.run", (args) => {
    if (args.length !== 1) {
      return fail("test.run expects one argument");
    }
    calls += 1;
    return ok(NULL_VALUE);
  });
  const program = compiled(
    lines("fn main():", '    test.run("grid")', '    test.run("positions")')
  );
  const result = program.executeFunctionWithState(
    "main",
    [],
    new ValueProgramContext(NULL_VALUE),
    functions,
    new Map()
  );
  assert.equal(outcome(result), null);
  assert.equal(calls, 2);
});

// libs/quantflow/tests/named_arguments.rs
test("evaluates mixed struct, scalar, positional and named arguments", () => {
  const context = objectValue([
    ["price", number(42)],
    ["ready", { type: "boolean", value: true }],
    ["symbol_key", stringValue("exchange#base-quote#swap")],
  ]);
  const output = run(
    lines(
      "fn main():",
      "    return test.capture(Order { price: $.price, maker: true }, " +
        '"market", $.ready, [1, false], attempts = 2, ' +
        'config = Config { mode: "safe", flags: [true, false] }, ' +
        "symbol_key = $.symbol_key)"
    ),
    context,
    testFunctions()
  );
  assert.deepEqual(output, [
    { price: 42, maker: true },
    "market",
    true,
    [1, false],
    {
      attempts: 2,
      config: { mode: "safe", flags: [true, false] },
      symbol_key: "exchange#base-quote#swap",
    },
  ]);
});

test("a dynamic comparison of different types requires an explicit cast", () => {
  const source = lines("fn main():", '    return $.target == "auto"');
  assert.equal(
    run(source, objectValue([["target", number(20)]])),
    "runtime: cannot use number and string together; cast explicitly"
  );
  assert.equal(
    run(source, objectValue([["target", stringValue("auto")]])),
    true
  );
});

test("root context paths are not shadowed by local variables", () => {
  assert.equal(
    run(
      lines("fn main():", "    let value = 20", "    return $.value"),
      objectValue([["value", stringValue("context value")]])
    ),
    "context value"
  );
});

const responseContext = objectValue([
  [
    "arguments",
    objectValue([
      ["code", stringValue("0")],
      [
        "data",
        arrayValue([
          objectValue([
            ["instrument", stringValue("BASE-QUOTE")],
            ["last", stringValue("175.03")],
          ]),
        ]),
      ],
      ["msg", stringValue("")],
    ]),
  ],
]);

test("resolves array items in context and variable paths", () => {
  for (const source of [
    lines("fn main():", "    return $.arguments.data.0.last"),
    lines(
      "fn main():",
      "    let response = $.arguments",
      "    return response.data.0.last"
    ),
    lines(
      "let response = $.arguments",
      "fn main():",
      "    return response.data.0.last"
    ),
  ]) {
    assert.equal(run(source, responseContext), "175.03");
  }
});

test("reports the missing context path segment", () => {
  const cases: [string, string][] = [
    [
      lines("fn main():", "    return $.data.0.last"),
      "runtime: context path is missing: $.data.0.last (missing segment `data` after `$`)",
    ],
    [
      lines("fn main():", "    return $.arguments.data.1.last"),
      "runtime: context path is missing: $.arguments.data.1.last (missing segment `1` after `$.arguments.data`)",
    ],
    [
      lines(
        "fn main():",
        "    let response = $.arguments",
        "    return response.data.1.last"
      ),
      "runtime: context path is missing: response.data.1.last (missing segment `1` after `response.data`)",
    ],
  ];
  for (const [source, expected] of cases) {
    assert.equal(run(source, responseContext), expected);
  }
});

test("executes a registered function with evaluated arguments", () => {
  assert.equal(
    run(
      lines("fn main():", '    return test.join($.provider, "swap")'),
      objectValue([["provider", stringValue("venue")]]),
      testFunctions()
    ),
    "venue-swap"
  );
});

test("Python conditionals and nested assignment build new objects", () => {
  const context = objectValue([
    ["signal", objectValue([["target", stringValue("auto")]])],
  ]);
  const output = run(
    lines(
      "fn main():",
      "    let value = $",
      "    value.deep.link = 20",
      '    value.plan.target = 20 if value.signal.target == "auto" else value.signal.target',
      "    return value"
    ),
    context
  );
  assert.deepEqual(output, {
    signal: { target: "auto" },
    deep: { link: 20 },
    plan: { target: 20 },
  });
  assert.deepEqual(toJson(context), { signal: { target: "auto" } });
});

test("runtime.set writes the context and keeps opaque object keys", () => {
  const context = new ValueProgramContext(
    objectValue([
      [
        "run_context",
        objectValue([
          [
            "copied_orders",
            objectValue([["existing.order/1", stringValue("kept")]]),
          ],
        ]),
      ],
      ["source_order_id", stringValue("source.order/2")],
      [
        "mapping",
        objectValue([
          ["destination_order_id", stringValue("9001")],
          ["destination_client_order_id", stringValue("copy-2")],
        ]),
      ],
    ])
  );
  const program = compiled(
    lines(
      "fn main():",
      '    runtime.set("copied_orders", $.source_order_id, $.mapping)',
      "    return test.get($.run_context.copied_orders, $.source_order_id)"
    )
  );
  const output = program.execute(context, testFunctions());
  assert.deepEqual(outcome(output), {
    destination_order_id: "9001",
    destination_client_order_id: "copy-2",
  });
  const runContext = context.resolvePath("$.run_context.copied_orders");
  assert.deepEqual(runContext.ok ? toJson(runContext.value) : null, {
    "existing.order/1": "kept",
    "source.order/2": {
      destination_order_id: "9001",
      destination_client_order_id: "copy-2",
    },
  });
});

test("cursor.set writes cursor_context; both setters only work as statements", () => {
  const context = new ValueProgramContext(objectValue([]));
  const program = compiled(
    lines(
      "fn main():",
      '    cursor.set("$.cursor_context.page", 2)',
      '    let written = runtime.set("run_context.flag", true)',
      "    return written"
    )
  );
  assert.equal(outcome(program.execute(context, new FunctionRegistry())), null);
  assert.deepEqual(toJson(context.value), {
    cursor_context: { page: 2 },
    run_context: { flag: true },
  });
  assert.equal(
    run(lines("fn main():", '    return [runtime.set("a", 1)]')),
    "runtime: runtime.set requires mutable Program execution"
  );
  assert.equal(
    run(lines("fn main():", '    cursor.set("a")')),
    "runtime: cursor.set expects a path and value, or a path, key, and value"
  );
  assert.equal(
    run(lines("fn main():", "    cursor.set(1, 2)")),
    "runtime: runtime.set path must be a string"
  );
  assert.equal(
    run(lines("fn main():", '    runtime.set("a b", 2)')),
    "runtime: runtime.set path must be a valid path inside run_context"
  );
  assert.equal(
    run(lines("fn main():", '    runtime.set("a", 1, 2)')),
    "runtime: runtime.set object key must be a string"
  );
});

// libs/quantflow/tests/foreach.rs, in function form
test("a loop restores a variable of the same name after the loop", () => {
  assert.equal(
    run(
      lines(
        "fn main():",
        '    let item = "outer value"',
        "    for item in $.items:",
        "        let last_item = item",
        "    return item"
      ),
      objectValue([
        ["items", arrayValue([stringValue("first"), stringValue("last")])],
      ])
    ),
    "outer value"
  );
});

test("the loop variable is not defined after the loop", () => {
  assert.equal(
    run(
      lines(
        "fn main():",
        "    for item in $.items:",
        "        let last_item = item",
        "    return item"
      ),
      objectValue([["items", arrayValue([decimal("1")])]])
    ),
    "runtime: context path is missing: item (missing segment `item` after `$`)"
  );
});

test("assignments inside a loop update the enclosing variable", () => {
  assert.equal(
    run(
      lines(
        "fn main():",
        "    let total = $.zero",
        "    for amount in $.amounts:",
        "        total = total + amount",
        "    return total"
      ),
      objectValue([
        ["zero", decimal("0")],
        [
          "amounts",
          arrayValue([decimal("1.25"), decimal("2.75"), decimal("3")]),
        ],
      ])
    ),
    "7.00"
  );
});

test("loops over an array assigned in an if branch", () => {
  assert.equal(
    run(
      lines(
        "fn main():",
        "    let records = None",
        "    if $.has_records:",
        "        records = $.data.records",
        "    let count = 0",
        "    for record in records:",
        "        count = count + 1",
        "    return count"
      ),
      objectValue([
        ["has_records", { type: "boolean", value: true }],
        [
          "data",
          objectValue([
            [
              "records",
              arrayValue([stringValue("first"), stringValue("second")]),
            ],
          ]),
        ],
      ])
    ),
    2
  );
});

// Runtime semantics
test("module declarations initialise once and their values persist", () => {
  let created = 0;
  const functions = new FunctionRegistry();
  functions.register("test.create", () => {
    created += 1;
    return ok(number(created * 100));
  });
  const program = compiled(
    lines(
      "let seed = test.create()",
      "let calls = 0",
      "fn main():",
      "    calls = calls + 1",
      "    return seed + calls"
    )
  );
  const variables: ProgramVariables = new Map();
  const context = new ValueProgramContext(objectValue([]));
  const results = [0, 1, 2].map(() =>
    outcome(
      program.executeFunctionWithState(
        "main",
        [],
        context,
        functions,
        variables
      )
    )
  );
  assert.deepEqual(results, [101, 102, 103]);
  assert.equal(created, 1);
});

test("a failed initialiser keeps earlier ones and is retried on the next call", () => {
  let attempts = 0;
  const functions = new FunctionRegistry();
  functions.register("test.flaky", () => {
    attempts += 1;
    return attempts === 1 ? fail("not ready") : ok(number(attempts));
  });
  const program = compiled(
    lines(
      "let first = 1",
      "let second = test.flaky()",
      "fn main():",
      "    return first + second"
    )
  );
  const variables: ProgramVariables = new Map();
  const context = new ValueProgramContext(objectValue([]));
  const call = () =>
    outcome(
      program.executeFunctionWithState(
        "main",
        [],
        context,
        functions,
        variables
      )
    );
  assert.equal(call(), "runtime: not ready");
  assert.deepEqual(variablesJson(variables), { first: 1 });
  assert.equal(call(), 3);
  assert.deepEqual(variablesJson(variables), { first: 1, second: 2 });
});

test("variables persist after a handler error", () => {
  const program = compiled(
    lines(
      "let count = 0",
      "fn main():",
      "    return 0",
      "@on_indicator(60)",
      "fn on_bar():",
      "    count = count + 1",
      '    return Err("stop")'
    )
  );
  const variables: ProgramVariables = new Map();
  const context = new ValueProgramContext(objectValue([]));
  const functions = new FunctionRegistry();
  const first = program.executeFunctionWithState(
    "on_bar",
    [],
    context,
    functions,
    variables
  );
  assert.equal(outcome(first), "raised: program returned an error: stop");
  assert.deepEqual(variablesJson(variables), { count: 1 });
  program.executeFunctionWithState("on_bar", [], context, functions, variables);
  assert.deepEqual(variablesJson(variables), { count: 2 });
});

test("execute starts with fresh module variables", () => {
  const program = compiled(
    lines(
      "let count = 0",
      "fn main():",
      "    count = count + 1",
      "    return count"
    )
  );
  const context = new ValueProgramContext(objectValue([]));
  const functions = new FunctionRegistry();
  assert.equal(outcome(program.execute(context, functions)), 1);
  assert.equal(outcome(program.execute(context, functions)), 1);
});

test("return Err raises the message; misuse is a runtime error", () => {
  const raised = compiled(
    lines("fn main():", '    return Err("limit reached")')
  ).execute(new ValueProgramContext(objectValue([])), new FunctionRegistry());
  assert.deepEqual(raised, {
    ok: false,
    error: { kind: "raised", message: "limit reached" },
  });
  assert.equal(
    run(lines("fn main():", '    return Err("a", "b")')),
    "runtime: Err expects exactly one string message"
  );
  assert.equal(
    run(lines("fn main():", "    return Err(1)")),
    "runtime: Err message must be a string"
  );
  assert.equal(
    run(lines("fn main():", '    Err("not a return")')),
    "runtime: function is not registered: Err"
  );
});

test("a raised error keeps its kind through nested calls (intentional difference)", () => {
  assert.equal(
    run(
      lines(
        "fn check(value):",
        "    if value > 1:",
        '        return Err("too large")',
        "    return value",
        "fn main():",
        "    return check(1) + check(2)"
      )
    ),
    "raised: program returned an error: too large"
  );
});

test("user functions are called before registered functions", () => {
  const functions = new FunctionRegistry();
  functions.register("helper", () => ok(stringValue("registered")));
  assert.equal(
    run(
      lines(
        "fn helper():",
        '    return "user"',
        "fn main():",
        "    return helper()"
      ),
      objectValue([]),
      functions
    ),
    "user"
  );
});

test("a user function without return returns null", () => {
  assert.equal(
    run(
      lines(
        "fn noop(value):",
        "    let copy = value",
        "fn main():",
        "    return noop(1)"
      )
    ),
    null
  );
});

test("calls nest at most 64 deep", () => {
  const program = compiled(
    lines(
      "let calls = 0",
      "fn main():",
      "    calls = calls + 1",
      "    return main()"
    )
  );
  const variables: ProgramVariables = new Map();
  const result = program.executeFunctionWithState(
    "main",
    [],
    new ValueProgramContext(objectValue([])),
    new FunctionRegistry(),
    variables
  );
  assert.equal(
    outcome(result),
    "runtime: QuantFlow function calls exceed the maximum depth (64)"
  );
  assert.deepEqual(variablesJson(variables), { calls: 64 });
});

function items(count: number): Value {
  return arrayValue(Array.from({ length: count }, (_, index) => number(index)));
}

test("a loop accepts at most 10,000 items", () => {
  const source = lines(
    "fn main():",
    "    let count = 0",
    "    for item in $.items:",
    "        count = count + 1",
    "    return count"
  );
  assert.equal(run(source, objectValue([["items", items(10_000)]])), 10_000);
  assert.equal(
    run(source, objectValue([["items", items(10_001)]])),
    "runtime: for loop input has 10001 items; maximum is 10000"
  );
});

test("one call may run at most 10,000 loop iterations in total", () => {
  const source = lines(
    "fn main():",
    "    let count = 0",
    "    for outer in $.outer:",
    "        for inner in $.inner:",
    "            count = count + 1",
    "    return count"
  );
  assert.equal(
    run(
      source,
      objectValue([
        ["outer", items(1)],
        ["inner", items(9_999)],
      ])
    ),
    9_999
  );
  assert.equal(
    run(
      source,
      objectValue([
        ["outer", items(1)],
        ["inner", items(10_000)],
      ])
    ),
    "runtime: program exceeded the maximum total for loop iterations (10000)"
  );
  assert.equal(
    run(
      source,
      objectValue([
        ["outer", items(100)],
        ["inner", items(100)],
      ])
    ),
    "runtime: program exceeded the maximum total for loop iterations (10000)"
  );
});

test("the loop budget is counted per user-function call", () => {
  assert.equal(
    run(
      lines(
        "let count = 0",
        "fn inner_loop():",
        "    for item in $.small:",
        "        count = count + 1",
        "fn main():",
        "    for item in $.large:",
        "        inner_loop()",
        "    return count"
      ),
      objectValue([
        ["large", items(10_000)],
        ["small", items(5)],
      ])
    ),
    50_000
  );
});

test("parameters, loop variables and const locals are immutable", () => {
  assert.equal(
    run(
      lines("fn change(value):", "    value = 2", "fn main():", "    change(1)")
    ),
    "runtime: const variable `value` is immutable"
  );
  assert.equal(
    run(
      lines("fn main():", "    for item in $.items:", "        item = 2"),
      objectValue([["items", items(1)]])
    ),
    "runtime: const variable `item` is immutable"
  );
  assert.equal(
    run(lines("fn main():", "    const limit = 1", "    limit = 2")),
    "runtime: const variable `limit` is immutable"
  );
});

test("declaration and assignment errors", () => {
  assert.equal(
    run(lines("fn main():", "    let a = 1", "    let a = 2")),
    "runtime: local variable `a` is already declared"
  );
  assert.equal(
    run(lines("fn main():", "    missing = 1")),
    "runtime: assignment root is not defined: missing"
  );
  assert.equal(
    run(lines("fn main():", "    let a = 1", "    a.b = 2")),
    "runtime: cannot assign through non-object field 'b'"
  );
  assert.deepEqual(
    run(
      lines(
        "let state = $.state",
        "fn main():",
        "    state.levels.count = 3",
        "    return state"
      ),
      objectValue([["state", objectValue([["name", stringValue("grid")]])]])
    ),
    { name: "grid", levels: { count: 3 } }
  );
});

test("if conditions are booleans and loops need arrays", () => {
  assert.equal(
    run(lines("fn main():", "    if 1:", "        return 1")),
    "runtime: if condition must be boolean"
  );
  assert.equal(
    run(
      lines("fn main():", "    for item in $.text:", "        return 1"),
      objectValue([["text", stringValue("abc")]])
    ),
    "runtime: for loop iterable must be an array"
  );
  assert.equal(
    run(
      lines(
        "fn main():",
        "    for item in $.items:",
        "        if item == 2:",
        "            return item",
        "        else:",
        "            let skipped = item",
        "    return -1"
      ),
      objectValue([["items", items(5)]])
    ),
    2
  );
});

test("if branches are block scopes (intentional difference)", () => {
  assert.equal(
    run(
      lines(
        "fn main():",
        "    if true:",
        "        let x = 1",
        "    let x = 2",
        "    return x"
      )
    ),
    2
  );
});

test("a called function sees only its own locals (intentional difference)", () => {
  assert.equal(
    run(
      lines(
        "fn peek():",
        "    return secret",
        "fn main():",
        "    let secret = 1",
        "    return peek()"
      )
    ),
    "runtime: context path is missing: secret (missing segment `secret` after `$`)"
  );
  assert.equal(
    run(
      lines(
        "fn poke():",
        "    secret = 2",
        "fn main():",
        "    let secret = 1",
        "    poke()",
        "    return secret"
      )
    ),
    "runtime: assignment root is not defined: secret"
  );
});

test("bare paths fall back to the host context", () => {
  assert.equal(
    run(
      lines("fn main():", "    return bot.config.margin"),
      objectValue([
        [
          "bot",
          objectValue([["config", objectValue([["margin", number(25)]])]]),
        ],
      ])
    ),
    25
  );
});

test("main receives its arguments", () => {
  const program = compiled(lines("fn main(event):", "    return event.code"));
  const result = program.executeFunctionWithState(
    "main",
    [objectValue([["code", stringValue("set_amount")]])],
    new ValueProgramContext(objectValue([])),
    new FunctionRegistry(),
    new Map()
  );
  assert.equal(outcome(result), "set_amount");
  assert.equal(
    outcome(
      program.executeFunctionWithState(
        "main",
        [],
        new ValueProgramContext(objectValue([])),
        new FunctionRegistry(),
        new Map()
      )
    ),
    "runtime: function `main` expects 1 arguments, received 0"
  );
  assert.equal(
    outcome(
      program.executeFunctionWithState(
        "missing",
        [],
        new ValueProgramContext(objectValue([])),
        new FunctionRegistry(),
        new Map()
      )
    ),
    "runtime: function is not defined: missing"
  );
});

test("namespace resolvers are used inside programs", () => {
  const functions = new FunctionRegistry();
  functions.registerNamespace("ta", (expression, evaluator) => {
    if (expression.kind !== "member" || expression.value.kind !== "call") {
      return {
        ok: false,
        error: { kind: "runtime", message: "select an output" },
      };
    }
    const [period] = expression.value.arguments;
    const value = period === undefined ? null : evaluator.evaluate(period);
    return value !== null && value.ok
      ? {
          ok: true,
          value: arrayValue([stringValue(expression.name), value.value]),
        }
      : { ok: false, error: { kind: "runtime", message: "bad period" } };
  });
  assert.deepEqual(
    run(
      lines("fn main():", "    return ta.ema(9).value"),
      objectValue([]),
      functions
    ),
    ["value", 9]
  );
  assert.equal(
    run(
      lines("fn main():", "    return ta.ema(9)"),
      objectValue([]),
      functions
    ),
    "runtime: select an output"
  );
});

// Compile checks (libs/quantflow/src/execution.rs)
test("compile requires fn main and unique functions and annotations", () => {
  assert.deepEqual(compileFailure("let a = 1"), {
    kind: "compile",
    message: "function-form programs must define an fn main() entry point",
  });
  assert.deepEqual(compileFailure(lines("fn helper():", "    return 1")), {
    kind: "compile",
    message: "function-form programs must define an fn main() entry point",
  });
  assert.deepEqual(
    compileFailure(
      lines("fn main():", "    return 1", "fn main():", "    return 2")
    ),
    { kind: "compile", message: "function `main` is defined more than once" }
  );
  assert.deepEqual(
    compileFailure(
      lines(
        "fn main():",
        "    return 1",
        "@on_indicator(60)",
        "@on_indicator(300)",
        "fn on_bar():",
        "    return 2"
      )
    ),
    {
      kind: "compile",
      message:
        "annotation @on_indicator appears more than once on function `on_bar`",
    }
  );
});

test("compile checks the arity of user-function calls", () => {
  assert.deepEqual(
    compileFailure(
      lines(
        "fn helper(a):",
        "    return a",
        "fn main():",
        "    if true:",
        "        return [helper(1, 2)]"
      )
    ),
    {
      kind: "compile",
      message: "function `helper` expects 1 arguments, received 2",
    }
  );
  assert.deepEqual(
    compileFailure(
      lines(
        "let value = helper(mode = 1)",
        "fn helper():",
        "    return 1",
        "fn main():",
        "    return value"
      )
    ),
    {
      kind: "compile",
      message: "function `helper` expects 0 arguments, received 1",
    }
  );
});

test("parse errors keep their byte offset", () => {
  assert.deepEqual(compileFailure("fn main():\n\treturn 1"), {
    kind: "parse",
    message: "tabs are not supported for indentation",
    offset: 11,
  });
});

test("an analyzer adds compile checks and return checks", () => {
  const analyze: CompileOptions["analyze"] = (program) =>
    program.structs.length > 1
      ? fail("only one struct is supported")
      : ok({
          returnChecks: new Map([
            [
              "main",
              (value: Value) =>
                value.type === "object" && value.entries.has("price")
                  ? null
                  : "missing required field `price`",
            ],
          ]),
        });
  assert.deepEqual(
    compileFailure(
      lines(
        "struct A:",
        "    x: number",
        "struct B:",
        "    y: number",
        "fn main():",
        "    return 1"
      ),
      { analyze }
    ),
    { kind: "compile", message: "only one struct is supported" }
  );
  const good = compiled(lines("fn main():", "    return Quote{price: 1}"), {
    analyze,
  });
  const bad = compiled(lines("fn main():", "    return Quote{size: 1}"), {
    analyze,
  });
  const context = new ValueProgramContext(objectValue([]));
  assert.deepEqual(outcome(good.execute(context, new FunctionRegistry())), {
    price: 1,
  });
  assert.equal(
    outcome(bad.execute(context, new FunctionRegistry())),
    "runtime: function `main` must return its declared struct: missing required field `price`"
  );
});
