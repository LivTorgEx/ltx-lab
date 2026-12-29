import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { ValueProgramContext } from "../runtime/context";
import { formatEngineError } from "../runtime/errors";
import { compileEffects } from "../runtime/execution";
import { Decimal } from "../value/decimal";
import { formatF64 } from "../value/rustFloat";
import {
  arrayValue,
  emptyObject,
  objectValue,
  stringValue,
} from "../value/value";
import { createBuiltinRegistry, symbolCatalog } from "./index";
import type { FunctionRegistry } from "../runtime/registry";
import type { Value } from "../value/value";
import type { BuiltinHost, SymbolListing } from "./index";

const HOST: BuiltinHost = { now: () => 1789569518187, symbols: null };
const builtins = createBuiltinRegistry(HOST);

function num(value: number): Value {
  return { type: "number", value };
}

function dec(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return { type: "decimal", value: parsed.value };
}

function text(value: string): Value {
  return stringValue(value);
}

function show(value: Value): string {
  switch (value.type) {
    case "null":
      return "null";
    case "boolean":
      return String(value.value);
    case "number":
      return formatF64(value.value);
    case "bigint":
      return `${value.value.toString()}n`;
    case "decimal":
      return `decimal(${value.value.toString()})`;
    case "string":
      return JSON.stringify(value.value);
    case "array":
      return `[${value.items.map(show).join(", ")}]`;
    case "object":
      return `{${Array.from(value.entries, ([key, item]) => `${key}: ${show(item)}`).join(", ")}}`;
    default:
      return assertNever(value);
  }
}

/** Runs `fn main():` + `body` against `context`; returns the result or error. */
function run(
  body: string,
  context: Value = emptyObject(),
  functions: FunctionRegistry = builtins
): string {
  return runWithContext(body, new ValueProgramContext(context), functions);
}

function runWithContext(
  body: string,
  context: ValueProgramContext,
  functions: FunctionRegistry
): string {
  const source = `fn main():\n${body
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n")}\n`;
  const compiled = compileEffects(source);
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const result = compiled.value.execute(context, functions);
  return result.ok
    ? show(result.value)
    : `${result.error.kind}: ${result.error.message}`;
}

test("registers every built-in namespace", () => {
  const expected = [
    "array.filter",
    "array.find",
    "array.first_field",
    "array.new",
    "array.range",
    "boolean.to_boolean",
    "datetime.now",
    "datetime.to_millis",
    "datetime.to_timestamp",
    "decimal.from",
    "decimal.step_from_places",
    "input",
    "input.bool",
    "input.decimal",
    "input.number",
    "input.string",
    "math.abs",
    "math.acos",
    "math.asin",
    "math.atan",
    "math.atan2",
    "math.ceil",
    "math.clamp",
    "math.cos",
    "math.exp",
    "math.floor",
    "math.log",
    "math.log10",
    "math.max",
    "math.min",
    "math.modulo",
    "math.negate",
    "math.pow",
    "math.round",
    "math.sign",
    "math.sin",
    "math.sqrt",
    "math.tan",
    "math.trunc",
    "number.from",
    "object.clone",
    "object.create",
    "object.get",
    "object.get_or_error",
    "object.set",
    "object.values",
    "str.capitalize",
    "str.concat",
    "str.contains",
    "str.endswith",
    "str.find",
    "str.is_empty",
    "str.join",
    "str.len",
    "str.lower",
    "str.lower_ascii",
    "str.lstrip",
    "str.replace",
    "str.rstrip",
    "str.split",
    "str.startswith",
    "str.strip",
    "str.to_text",
    "str.trim",
    "str.upper",
    "symbol.contract_to_quantity",
    "symbol.exchange_symbol",
    "symbol.get_from_base",
    "symbol.get_target",
    "symbol.instrument_type",
    "symbol.key",
    "symbol.min_order_qty",
    "symbol.provider",
    "symbol.round_price",
    "symbol.round_qty",
    "symbols.get_from_base",
  ];
  assert.deepEqual(builtins.functionNames(), expected);
});

test("executes an expression over decimal context values", () => {
  const context = objectValue([
    ["price", dec("98")],
    ["reference", dec("100")],
  ]);
  assert.equal(
    run("return math.abs($.price - $.reference)", context),
    "decimal(2)"
  );
});

test("explicitly casts number or auto before comparing with the auto sentinel", () => {
  const targets: ReadonlyArray<readonly [Value, string]> = [
    [num(20), "false"],
    [text("auto"), "true"],
    [text("12.5"), "false"],
  ];
  for (const [target, expected] of targets) {
    assert.equal(
      run(
        'return str.to_text($.target) == "auto"',
        objectValue([["target", target]])
      ),
      expected
    );
  }
});

test("float functions run inside programs", () => {
  assert.equal(run("return math.sqrt(16)"), "4");
  assert.equal(run("return math.pow(2, 10)"), "1024");
  assert.equal(run("return math.log10(1000)"), "3");
  assert.equal(run("return math.trunc(-2.7)"), "-2");
  assert.equal(
    run("return math.sqrt(-1)"),
    "runtime: math.sqrt is undefined for its input"
  );
  assert.equal(run("return math.sign(-3.5)"), "-1");
  assert.equal(run('return math.sign(decimal.from("2.5"))'), "decimal(1)");
});

test("number.from keeps large integer strings exact", () => {
  assert.equal(
    run('return number.from("1736012449498123264")'),
    "1736012449498123264n"
  );
  assert.equal(run('return number.from("42")'), "42");
});

test("array.range drives a for loop", () => {
  assert.equal(
    run(
      "let total = 0\nfor i in array.range(1, 5):\n    total = total + i\nreturn total"
    ),
    "10"
  );
  assert.equal(run("return array.range(5, 0, -2)"), "[5, 3, 1]");
  assert.match(
    run("return array.range(0, 20000)"),
    /^runtime: .*maximum is 10000$/
  );
});

test("extracts a field from the first array item", () => {
  const context = arrayValue([objectValue([["ordId", text("123")]])]);
  assert.equal(run('return array.first_field($, "ordId")', context), '"123"');
});

test("finds and filters array items by exact nested field matches", () => {
  const order = (symbol: string, side: string): Value =>
    objectValue([
      ["symbol", text(symbol)],
      ["state", objectValue([["side", text(side)]])],
    ]);
  const context = objectValue([
    [
      "orders",
      arrayValue([
        order("BASE-QUOTE-SWAP", "long"),
        order("BASE-QUOTE-SWAP", "short"),
        order("OTHER-QUOTE-SWAP", "long"),
      ]),
    ],
  ]);
  assert.equal(
    run(
      'return array.filter($.orders, "symbol", "BASE-QUOTE-SWAP", "state.side", "long")',
      context
    ),
    '[{symbol: "BASE-QUOTE-SWAP", state: {side: "long"}}]'
  );
  assert.equal(
    run(
      'let found = array.find($.orders, "symbol", "OTHER-QUOTE-SWAP", "state.side", "long")\nreturn found.symbol',
      context
    ),
    '"OTHER-QUOTE-SWAP"'
  );
});

test("runtime.set keeps opaque object keys readable with object.get", () => {
  const context = new ValueProgramContext(
    objectValue([
      [
        "run_context",
        objectValue([
          ["copied_orders", objectValue([["existing.order/1", text("kept")]])],
        ]),
      ],
      ["source_order_id", text("source.order/2")],
      [
        "mapping",
        objectValue([
          ["destination_order_id", text("9001")],
          ["destination_client_order_id", text("copy-2")],
        ]),
      ],
    ])
  );
  assert.equal(
    runWithContext(
      'runtime.set("copied_orders", $.source_order_id, $.mapping)\nlet copied = object.get($.run_context.copied_orders, $.source_order_id)\nreturn copied.destination_order_id',
      context,
      builtins
    ),
    '"9001"'
  );
  assert.equal(
    runWithContext(
      'return object.get($.run_context.copied_orders, "existing.order/1")',
      context,
      builtins
    ),
    '"kept"'
  );
});

test("converts canonical symbol keys", () => {
  const context = objectValue([
    ["symbol", text("BASEQUOTE")],
    [
      "context",
      objectValue([
        ["provider_code", text("Exchange")],
        ["instrument_type", text("SWAP")],
      ]),
    ],
  ]);
  assert.equal(
    run(
      "return symbol.key($.context.provider_code, $.symbol, $.context.instrument_type)",
      context
    ),
    '"exchange#basequote#swap"'
  );
  assert.equal(
    run("return symbol.exchange_symbol($)", text("exchange#basequote#swap")),
    '"basequote"'
  );
});

function listing(symbolKey: string, baseAsset: string): SymbolListing {
  const [providerCode = "", , instrumentType = ""] = symbolKey.split("#");
  const step = Decimal.parse("0.001");
  if (!step.ok) {
    throw new Error(step.message);
  }
  return {
    symbolKey,
    providerCode,
    instrumentType,
    baseAsset,
    quoteAsset: "QUOTE",
    priceTickSize: null,
    qtyStepSize: step.value,
    contractSize: null,
    minOrderQty: null,
  };
}

function lookupContext(sourceKey: string, provider: string): Value {
  return objectValue([
    ["source_key", text(sourceKey)],
    ["provider", text(provider)],
    ["inst_type", text("SWAP")],
  ]);
}

const LOOKUP =
  "return symbols.get_from_base($.source_key, $.provider, $.inst_type)";

test("resolves a cross-exchange symbol by exact base asset, provider and instrument type", () => {
  const functions = createBuiltinRegistry({
    now: HOST.now,
    symbols: symbolCatalog([
      listing("Exchange#BASE-QUOTE-SWAP#SWAP", "BASE"),
      listing("Venue#BASEQUOTE#SWAP", "BASE"),
      listing("venue#BASEQUOTE#SWAP", "BASE"),
      listing("Venue#BASEQUOTE#SPOT", "BASE"),
      listing("Venue#OTHERQUOTE#SWAP", "OTHER"),
    ]),
  });
  assert.equal(
    run(
      LOOKUP,
      lookupContext("Exchange#BASE-QUOTE-SWAP#SWAP", "Venue"),
      functions
    ),
    '"Venue#BASEQUOTE#SWAP"'
  );
});

test("cross-exchange lookup returns null for the same provider or a missing symbol", () => {
  const functions = createBuiltinRegistry({
    now: HOST.now,
    symbols: symbolCatalog([
      listing("Exchange#BASE-QUOTE-SWAP#SWAP", "BASE"),
      listing("Exchange#BASE-USD-SWAP#SWAP", "BASE"),
    ]),
  });
  assert.equal(
    run(
      LOOKUP,
      lookupContext("Exchange#BASE-QUOTE-SWAP#SWAP", "Exchange"),
      functions
    ),
    "null"
  );
  assert.equal(
    run(
      LOOKUP,
      lookupContext("Exchange#BASE-QUOTE-SWAP#SWAP", "Venue"),
      functions
    ),
    "null"
  );
  assert.equal(
    run(
      LOOKUP,
      lookupContext("Exchange#MISSING-QUOTE-SWAP#SWAP", "Venue"),
      functions
    ),
    "null"
  );
});

test("cross-exchange lookup fails when the target is ambiguous", () => {
  const functions = createBuiltinRegistry({
    now: HOST.now,
    symbols: symbolCatalog([
      listing("Exchange#BASE-QUOTE-SWAP#SWAP", "BASE"),
      listing("Venue#BASEQUOTE#SWAP", "BASE"),
      listing("Venue#BASEOTHER#SWAP", "BASE"),
    ]),
  });
  assert.match(
    run(
      LOOKUP,
      lookupContext("Exchange#BASE-QUOTE-SWAP#SWAP", "Venue"),
      functions
    ),
    /^runtime: multiple symbols match base asset BASE/
  );
});

test("symbol metadata functions run inside programs when the host supplies metadata", () => {
  const functions = createBuiltinRegistry({
    now: HOST.now,
    symbols: symbolCatalog([listing("Exchange#BASE-QUOTE-SWAP#SWAP", "BASE")]),
  });
  const context = objectValue([
    ["symbol", text("Exchange#BASE-QUOTE-SWAP#SWAP")],
  ]);
  assert.equal(
    run(
      'return symbol.round_qty(decimal.from("1.23456"), $.symbol)',
      context,
      functions
    ),
    "decimal(1.234)"
  );
  assert.equal(
    run("return symbol.round_qty(1.23456, $.symbol)", context, builtins),
    "runtime: symbol.round_qty requires symbol metadata in the function context"
  );
});

test("converts datetime and timestamp in both directions", () => {
  assert.equal(
    run("return datetime.to_millis($)", text("2026-09-16T14:38:38.187Z")),
    "1789569518187"
  );
  assert.equal(
    run("return datetime.to_timestamp($)", num(1789569518187)),
    '"2026-09-16T14:38:38.187Z"'
  );
  assert.equal(
    run("return datetime.to_millis($)", text("2026-09-16T14:38:38.187+00:00")),
    "1789569518187"
  );
  assert.equal(
    run(
      'return datetime.to_timestamp($, "%Y-%m-%d %H:%M:%S")',
      num(1789569518187)
    ),
    '"2026-09-16 14:38:38"'
  );
  assert.equal(run("return datetime.now()"), "1789569518187");
});
