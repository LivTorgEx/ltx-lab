import test from "node:test";
import assert from "node:assert/strict";

import { ValueProgramContext } from "../runtime/context";
import { formatEngineError } from "../runtime/errors";
import { compileEffects } from "../runtime/execution";
import { FunctionRegistry } from "../runtime/registry";
import { parseEffectProgram } from "../syntax/programParser";
import { Decimal } from "../value/decimal";
import { NULL_VALUE, emptyObject, stringValue } from "../value/value";
import { createBuiltinRegistry } from "./index";
import {
  inputDeclarations,
  inputKindForFunction,
  registerInputFunctions,
  validateInputDefinition,
  validateInputValue,
} from "./inputs";
import type { EngineResult } from "../runtime/errors";
import type { Value } from "../value/value";
import type { InputDeclaration, InputSchema } from "./inputs";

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

function declarations(
  source: string
): EngineResult<readonly InputDeclaration[]> {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(parsed.error.message);
  }
  return inputDeclarations(parsed.value);
}

function validDeclarations(source: string): readonly InputDeclaration[] {
  const result = declarations(source);
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.value;
}

function declarationError(source: string): string {
  const result = declarations(source);
  if (result.ok) {
    throw new Error(`expected invalid inputs: ${source}`);
  }
  return `${result.error.kind}: ${result.error.message}`;
}

function decimal(text: string): Decimal {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return parsed.value;
}

function num(value: number): Value {
  return { type: "number", value };
}

function showValue(value: Value): string {
  switch (value.type) {
    case "number":
      return `${value.value}`;
    case "decimal":
      return `decimal(${value.value.toString()})`;
    case "string":
      return JSON.stringify(value.value);
    case "boolean":
      return String(value.value);
    case "array":
      return `[${value.items.map(showValue).join(", ")}]`;
    default:
      return value.type;
  }
}

const HOST = { now: () => 0, symbols: null };

function run(source: string, functions: FunctionRegistry): string {
  const compiled = compileEffects(source);
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const result = compiled.value.execute(
    new ValueProgramContext(emptyObject()),
    functions
  );
  return result.ok
    ? showValue(result.value)
    : `${result.error.kind}: ${result.error.message}`;
}

test("typed inputs declare their schema", () => {
  const inputs = validDeclarations(INDICATOR);
  assert.deepEqual(
    inputs.map((input) => [input.name, input.variableName, input.kind]),
    [
      ["length", "length", "number"],
      ["risk", "risk", "decimal"],
      ["wicks", "wicks", "bool"],
      ["mode", "mode", "string"],
      ["period", "period", "number"],
    ]
  );
  const [length, risk, wicks, mode, period] = inputs;
  assert.ok(length !== undefined && length.schema.type === "number");
  assert.equal(length.schema.title, "Length");
  assert.equal(length.schema.description, "Candles per side");
  assert.equal(length.schema.minimum, 1);
  assert.equal(length.schema.maximum, 50);
  assert.equal(length.schema.step, 1);
  assert.equal(showValue(length.defaultValue), "5");

  assert.ok(risk !== undefined && risk.schema.type === "decimal");
  assert.equal(showValue(risk.defaultValue), "decimal(0.5)");
  assert.ok(risk.schema.minimum?.equals(decimal("0.1")));
  assert.equal(wicks?.schema.type, "boolean");
  assert.ok(mode !== undefined && mode.schema.type === "string");
  assert.deepEqual(mode.schema.options, ["close", "wick"]);
  assert.equal(period?.schema.type, "number");
});

test("plain input keeps null defaults open", () => {
  const [limit] = validDeclarations(
    'let limit = input("limit", null)\nfn main():\n    return limit'
  );
  assert.ok(limit !== undefined);
  assert.equal(limit.kind, "inferred");
  assert.equal(limit.schema.type, "any");
  assert.equal(validateInputValue(limit.schema, NULL_VALUE), null);
  assert.equal(validateInputValue(limit.schema, stringValue("x")), null);
});

test("negative literal defaults and bounds", () => {
  const [offset] = validDeclarations(
    'let offset = input.number("offset", -2, min=-5, max=5)\nfn main():\n    return offset'
  );
  assert.ok(offset !== undefined && offset.schema.type === "number");
  assert.equal(showValue(offset.defaultValue), "-2");
  assert.equal(offset.schema.minimum, -5);
});

test("invalid input declarations are rejected", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    [
      'let a = input.number("a", "x")\nfn main():\n    return a',
      "compile: input `a` expects number values",
    ],
    [
      'let a = input.number("a", 0, min=1)\nfn main():\n    return a',
      "compile: input `a` default is invalid: $ is below the minimum 1",
    ],
    [
      'let a = input.number("a", 5, min=10, max=1)\nfn main():\n    return a',
      "compile: input `a` is invalid: schema minimum must not be greater than maximum",
    ],
    [
      'let a = input.bool("a", true, min=1)\nfn main():\n    return a',
      "compile: input `a` is not numeric, so `min` does not apply",
    ],
    [
      'let a = input.string("a", "x", options=["y"])\nfn main():\n    return a',
      'compile: input `a` default is invalid: $ is not an approved enum value: expected one of ["y"], got "x"',
    ],
    [
      'let a = input.number("a", 1, color="red")\nfn main():\n    return a',
      "compile: input `a` has unknown argument `color`; use title, description, options, min, max, or step",
    ],
    [
      'let a = input.number("a", 1)\nlet b = input.number("a", 2)\nfn main():\n    return a',
      "compile: input name `a` is declared more than once",
    ],
    [
      'fn main():\n    let a = input.number("a", 1)\n    return a',
      "compile: input(...) may only initialize a module-level let or const",
    ],
    [
      'let a = 1 + input("a", 1)\nfn main():\n    return a',
      "compile: input(...) must initialize a module-level let or const",
    ],
    [
      'let a = input("a", input("b", 1))\nfn main():\n    return a',
      "compile: input(...) must initialize a module-level let or const",
    ],
    [
      'let a = input.number("a", 1, step=0)\nfn main():\n    return a',
      "compile: input `a` is invalid: schema multiple_of must be positive",
    ],
    [
      'let a = input.number("a", 1.25, step=0.5)\nfn main():\n    return a',
      "compile: input `a` default is invalid: $ is not a multiple of 0.5",
    ],
    [
      'let a = input("a", null, options=[1])\nfn main():\n    return a',
      "compile: input `a` has a null default, so options need input.number, input.decimal, or input.string",
    ],
    [
      'let a = input("", 1)\nfn main():\n    return a',
      "compile: input name for `a` must not be empty",
    ],
    [
      'let a = input("a")\nfn main():\n    return a',
      "compile: input for `a` expects a name and a default value",
    ],
    [
      'let a = input("a", $.value)\nfn main():\n    return a',
      "compile: input default for `a` must be a literal",
    ],
  ];
  for (const [source, expected] of cases) {
    assert.equal(declarationError(source), expected, source);
  }
});

test("programs without inputs have no declarations", () => {
  assert.deepEqual(validDeclarations("fn main():\n    return Point{x: 1}"), []);
});

test("input functions return host values or typed defaults", () => {
  const source = [
    'let length = input.number("length", 5)',
    'let risk = input.decimal("risk", 0.5)',
    'let period = input("period", 14, title="Period")',
    "fn main():",
    "    return [length, risk, period]",
    "",
  ].join("\n");
  const defaults = createBuiltinRegistry(HOST);
  assert.equal(run(source, defaults), "[5, decimal(0.5), 14]");

  const overridden = defaults.extend();
  registerInputFunctions(overridden, new Map([["length", num(8)]]));
  assert.equal(run(source, overridden), "[8, decimal(0.5), 14]");
});

test("input functions report invalid calls at runtime", () => {
  const functions = new FunctionRegistry();
  registerInputFunctions(functions, new Map([["n", stringValue("x")]]));
  assert.deepEqual(functions.call("input.number", [stringValue("n"), num(1)]), {
    ok: false,
    message: "input `n` must be a number",
  });
  assert.deepEqual(functions.call("input", [num(1), num(2)]), {
    ok: false,
    message: "input name must be a string",
  });
  assert.deepEqual(functions.call("input", [stringValue("a")]), {
    ok: false,
    message: "input expects a name and default value",
  });
  const decimalInput = functions.call("input.decimal", [
    stringValue("d"),
    stringValue("1.50"),
  ]);
  assert.ok(decimalInput.ok);
  assert.equal(showValue(decimalInput.value), "decimal(1.50)");
});

test("input function names map to kinds", () => {
  assert.equal(inputKindForFunction("input"), "inferred");
  assert.equal(inputKindForFunction("input.decimal"), "decimal");
  assert.equal(inputKindForFunction("input.other"), null);
});

test("schema validation for host-supplied values", () => {
  const schema: InputSchema = {
    type: "number",
    title: null,
    description: null,
    options: [],
    minimum: 1,
    maximum: 10,
    step: 0.5,
  };
  assert.equal(validateInputDefinition(schema), null);
  assert.equal(validateInputValue(schema, num(2.5)), null);
  assert.equal(
    validateInputValue(schema, num(2.25)),
    "$ is not a multiple of 0.5"
  );
  assert.equal(
    validateInputValue(schema, num(11)),
    "$ is above the maximum 10"
  );
  assert.equal(
    validateInputValue(schema, stringValue("2")),
    "$ has the wrong type: expected number, got string"
  );
  assert.equal(validateInputValue(schema, NULL_VALUE), "$ cannot be null");
  const options: InputSchema = {
    type: "decimal",
    title: null,
    description: null,
    options: [decimal("0.5"), decimal("1")],
    minimum: null,
    maximum: null,
    step: null,
  };
  assert.equal(validateInputValue(options, stringValue("1.0")), null);
  assert.equal(
    validateInputValue(options, stringValue("2")),
    '$ is not an approved enum value: expected one of [0.5, 1], got "2"'
  );
});
