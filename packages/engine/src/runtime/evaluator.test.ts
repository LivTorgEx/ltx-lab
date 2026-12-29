import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError } from "../syntax/errors";
import { parseExpression } from "../syntax/expressionParser";
import { Decimal } from "../value/decimal";
import { toJson } from "../value/json";
import { arrayValue, objectValue, stringValue } from "../value/value";
import { engineOk, formatEngineError, runtimeFailure } from "./errors";
import { evaluate, evaluateExpression } from "./evaluator";
import { expressionRootCall } from "./registry";
import type { Expression } from "../syntax/ast";
import type { JsonValue } from "../value/json";
import type { Value } from "../value/value";
import type { EngineResult } from "./errors";
import type { ExpressionRuntime } from "./evaluator";
import type { NamespaceResolver } from "./registry";

function expression(source: string): Expression {
  const parsed = parseExpression(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

function decimal(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return { type: "decimal", value: parsed.value };
}

function number(value: number): Value {
  return { type: "number", value };
}

function outcome(result: EngineResult<Value>): JsonValue {
  return result.ok
    ? toJson(result.value)
    : `${result.error.kind}: ${formatEngineError(result.error)}`;
}

function run(source: string, context: Value = objectValue([])): JsonValue {
  return outcome(evaluate(expression(source), context));
}

const context = objectValue([
  ["one", number(1)],
  ["two", number(2)],
  ["zero", number(0)],
  ["big", number(1e308)],
  ["text", stringValue("abc")],
  ["empty", stringValue("")],
  ["flag", { type: "boolean", value: true }],
  ["nothing", { type: "null" }],
  ["dec", decimal("1.50")],
  ["dec_zero", decimal("0")],
  ["dec_max", { type: "decimal", value: Decimal.MAX }],
  [
    "items",
    arrayValue([
      number(10),
      number(20),
      objectValue([["name", stringValue("x")]]),
    ]),
  ],
  ["list", arrayValue([number(1), stringValue("a")])],
  ["same_list", arrayValue([number(1), stringValue("a")])],
  [
    "record",
    objectValue([
      ["a", number(1)],
      ["b", number(2)],
    ]),
  ],
  [
    "record_reordered",
    objectValue([
      ["b", number(2)],
      ["a", number(1)],
    ]),
  ],
  ["private_use", stringValue("\uE000")],
  ["emoji", stringValue("\u{1F600}")],
]);

// libs/ast/src/evaluate.rs tests
test("evaluates a decimal expression without binary float rounding", () => {
  const values = objectValue([
    ["left", decimal("0.3")],
    ["right", decimal("0.1")],
  ]);
  assert.equal(run("$.left - $.right", values), "0.2");
});

test("evaluates a decimal comparison combined with a boolean", () => {
  const values = objectValue([
    ["left", decimal("0.4")],
    ["right", decimal("0.1")],
    ["threshold", decimal("0.2")],
    ["ready", { type: "boolean", value: true }],
  ]);
  assert.equal(run("$.left - $.right > $.threshold && $.ready", values), true);
});

test("short-circuits logical expressions", () => {
  assert.equal(run("false && $.missing"), false);
  assert.equal(run("true || $.missing"), true);
  assert.equal(
    run("false or $.missing"),
    "runtime: context path is missing: $.missing (missing segment `missing` after `$`)"
  );
});

test("logical operators, not and conditionals require booleans", () => {
  assert.equal(
    run("$.one && true", context),
    "runtime: logical operators require boolean values"
  );
  assert.equal(
    run("true && $.one", context),
    "runtime: logical operators require boolean values"
  );
  assert.equal(
    run("not $.empty", context),
    "runtime: '!' require boolean values"
  );
  assert.equal(run("not $.flag", context), false);
  assert.equal(
    run("1 if $.nothing else 2", context),
    "runtime: conditional expressions require boolean values"
  );
  assert.equal(run("$.one if $.flag else $.missing", context), 1);
  assert.equal(run("$.missing if not $.flag else $.two", context), 2);
});

test("arithmetic never coerces between types", () => {
  assert.equal(
    run("$.one + $.dec", context),
    "runtime: cannot use number and Decimal together; cast explicitly"
  );
  assert.equal(
    run("$.text + 1", context),
    "runtime: cannot use string and number together; cast explicitly"
  );
  assert.equal(
    run("$.text + $.text", context),
    "runtime: arithmetic and ordering require numbers"
  );
  assert.equal(
    run("$.flag + $.flag", context),
    "runtime: arithmetic and ordering require numbers"
  );
  assert.equal(run("$.one * $.two - $.one / $.two", context), 1.5);
  assert.equal(run("$.dec * $.dec", context), "2.2500");
  assert.equal(run("$.dec / $.dec", context), "1");
});

test("division by zero and overflow are errors", () => {
  assert.equal(run("$.one / $.zero", context), "runtime: division by zero");
  assert.equal(run("$.one / -0", context), "runtime: division by zero");
  assert.equal(run("$.dec / $.dec_zero", context), "runtime: division by zero");
  assert.equal(
    run("$.big * 10", context),
    "runtime: numeric result overflowed"
  );
  assert.equal(
    run("$.dec_max + $.dec", context),
    "runtime: numeric result overflowed"
  );
});

test("unary minus negates numbers and decimals only", () => {
  assert.equal(run("-$.dec", context), "-1.50");
  assert.equal(run("-$.two", context), -2);
  assert.equal(
    run("-$.text", context),
    "runtime: arithmetic requires a number"
  );
  assert.equal(
    run("-$.nothing", context),
    "runtime: arithmetic requires a number"
  );
});

test("equality compares null with any type and requires the same type otherwise", () => {
  assert.equal(run("$.nothing == 1", context), false);
  assert.equal(run("1 != $.nothing", context), true);
  assert.equal(run("$.nothing == None", context), true);
  assert.equal(
    run('1 == "1"', context),
    "runtime: cannot use number and string together; cast explicitly"
  );
  assert.equal(
    run("$.dec == $.one", context),
    "runtime: cannot use Decimal and number together; cast explicitly"
  );
  assert.equal(run("$.list == $.same_list", context), true);
  assert.equal(run("$.record == $.record_reordered", context), true);
  assert.equal(run("$.dec == $.dec * $.dec / $.dec", context), true);
});

test("ordering works on strings by code point, numbers and decimals", () => {
  assert.equal(run("$.private_use < $.emoji", context), true);
  assert.equal(run('"b" > "abc"', context), true);
  assert.equal(run("$.two >= $.one", context), true);
  assert.equal(run("$.dec <= $.dec", context), true);
  assert.equal(
    run("$.flag < $.flag", context),
    "runtime: arithmetic and ordering require numbers"
  );
  assert.equal(
    run("$.list < $.list", context),
    "runtime: arithmetic and ordering require numbers"
  );
  assert.equal(
    run("$.text < 1", context),
    "runtime: cannot use string and number together; cast explicitly"
  );
});

test("index access requires a whole non-negative number and an array", () => {
  assert.equal(run("$.items[1]", context), 20);
  assert.equal(run("$.items[2].name", context), "x");
  assert.equal(
    run("$.items[3]", context),
    "runtime: array index is outside the available values"
  );
  assert.equal(
    run("$.items[1.5]", context),
    "runtime: array index must be a non-negative integer"
  );
  assert.equal(
    run("$.items[-1]", context),
    "runtime: array index must be a non-negative integer"
  );
  assert.equal(
    run('$.items["0"]', context),
    "runtime: array index must be a non-negative integer"
  );
  assert.equal(
    run("$.text[0]", context),
    "runtime: indexing requires an array"
  );
});

test("member access requires an object holding the key", () => {
  assert.equal(
    run("$.items[2].missing", context),
    "runtime: object has no property missing"
  );
  assert.equal(
    run("$.items[0].name", context),
    "runtime: property access requires an object"
  );
});

test("struct literals evaluate to objects and arrays keep their order", () => {
  assert.deepEqual(run('Point{x: $.one, y: [$.two, "a"]}', context), {
    x: 1,
    y: [2, "a"],
  });
  assert.deepEqual(run("[]", context), []);
});

test("a plain context evaluation has no functions", () => {
  assert.equal(
    run("math.abs(1)", context),
    "runtime: function is not available: math.abs"
  );
});

test("calls receive evaluated arguments, named arguments as one trailing object", () => {
  const calls: { name: string; args: JsonValue[] }[] = [];
  const runtime: ExpressionRuntime = {
    resolvePath: () => runtimeFailure("no paths"),
    call: (name, args) => {
      calls.push({ name, args: args.map(toJson) });
      return engineOk(arrayValue(args));
    },
    expressionResolver: () => null,
  };
  const result = evaluateExpression(
    expression('test.capture(1, "a", mode = "safe", size = 2)'),
    runtime
  );
  assert.deepEqual(outcome(result), [1, "a", { mode: "safe", size: 2 }]);
  assert.deepEqual(calls, [
    { name: "test.capture", args: [1, "a", { mode: "safe", size: 2 }] },
  ]);
});

test("a host resolver receives the raw expression including selections", () => {
  const seen: string[] = [];
  const resolver: NamespaceResolver = (raw, evaluator) => {
    seen.push(raw.kind);
    if (raw.kind !== "member" || raw.value.kind !== "index") {
      return runtimeFailure("unexpected shape");
    }
    const call = raw.value.value;
    if (call.kind !== "call") {
      return runtimeFailure("unexpected shape");
    }
    const [period] = call.arguments;
    if (period === undefined) {
      return runtimeFailure("missing period");
    }
    const value = evaluator.evaluate(period);
    if (!value.ok) {
      return value;
    }
    return engineOk(
      objectValue([
        ["function", stringValue(call.function)],
        ["period", value.value],
        ["output", stringValue(raw.name)],
      ])
    );
  };
  const runtime: ExpressionRuntime = {
    resolvePath: (path) =>
      path === "period"
        ? engineOk(number(9))
        : runtimeFailure(`missing ${path}`),
    call: (name) => runtimeFailure(`not registered: ${name}`),
    expressionResolver: (raw) =>
      expressionRootCall(raw) === "ta.ema" ? resolver : null,
  };
  const result = evaluateExpression(
    expression("ta.ema(period)[1].value + 1"),
    runtime
  );
  assert.equal(
    outcome(result),
    "runtime: cannot use object and number together; cast explicitly"
  );
  assert.deepEqual(seen, ["member"]);
  const selected = evaluateExpression(
    expression("ta.ema(period)[1].value"),
    runtime
  );
  assert.deepEqual(outcome(selected), {
    function: "ta.ema",
    period: 9,
    output: "value",
  });
});
