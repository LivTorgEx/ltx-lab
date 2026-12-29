import test from "node:test";
import assert from "node:assert/strict";

import { FunctionRegistry } from "../runtime/registry";
import { Decimal } from "../value/decimal";
import { fail } from "../value/result";
import { NULL_VALUE, stringValue } from "../value/value";
import { registerSymbolFunctions, symbolCatalog } from "./symbol";
import type { Value } from "../value/value";
import type { SymbolListing, SymbolMetadataResolver } from "./symbol";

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

function dec(text: string): Value {
  return { type: "decimal", value: decimal(text) };
}

function text(value: string): Value {
  return stringValue(value);
}

/** A listing whose provider and instrument type come from its key. */
function listing(
  symbolKey: string,
  baseAsset: string | null,
  quoteAsset: string | null,
  metadata: Partial<
    Pick<
      SymbolListing,
      "priceTickSize" | "qtyStepSize" | "contractSize" | "minOrderQty"
    >
  > = {}
): SymbolListing {
  const [providerCode = "", , instrumentType = ""] = symbolKey.split("#");
  return {
    symbolKey,
    providerCode,
    instrumentType,
    baseAsset,
    quoteAsset,
    priceTickSize: metadata.priceTickSize ?? null,
    qtyStepSize: metadata.qtyStepSize ?? decimal("1"),
    contractSize: metadata.contractSize ?? null,
    minOrderQty: metadata.minOrderQty ?? null,
  };
}

function functionsFor(
  resolver: SymbolMetadataResolver | null
): FunctionRegistry {
  const functions = new FunctionRegistry();
  registerSymbolFunctions(functions, resolver);
  return functions;
}

function call(
  functions: FunctionRegistry,
  name: string,
  ...args: Value[]
): string {
  const result = functions.call(name, args);
  if (!result.ok) {
    return `error: ${result.message}`;
  }
  const value = result.value;
  switch (value.type) {
    case "null":
      return "null";
    case "number":
      return `number ${value.value}`;
    case "decimal":
      return `decimal ${value.value.toString()}`;
    case "string":
      return value.value;
    default:
      return value.type;
  }
}

const SOURCE = "Exchange#BASE-QUOTE-SWAP#SWAP";

const TRADED = listing(SOURCE, "BASE", "QUOTE", {
  priceTickSize: decimal("0.5"),
  qtyStepSize: decimal("0.001"),
  contractSize: decimal("0.01"),
  minOrderQty: decimal("0.001"),
});

test("symbol.key and its getters treat keys as opaque", () => {
  const functions = functionsFor(null);
  assert.equal(
    call(
      functions,
      "symbol.key",
      text("Exchange"),
      text("BASEQUOTE"),
      text("SWAP")
    ),
    "exchange#basequote#swap"
  );
  assert.equal(
    call(functions, "symbol.exchange_symbol", text("exchange#basequote#swap")),
    "basequote"
  );
  assert.equal(call(functions, "symbol.provider", text(SOURCE)), "Exchange");
  assert.equal(call(functions, "symbol.instrument_type", text(SOURCE)), "SWAP");
  assert.equal(
    call(functions, "symbol.key", text("Ex#1"), text("a"), text("b")),
    "error: symbol.key arguments must not contain `#`"
  );
  assert.equal(
    call(functions, "symbol.key", text(""), text("a"), text("b")),
    "error: symbol.key arguments must not be empty"
  );
  assert.equal(
    call(functions, "symbol.key", num(1), text("a"), text("b")),
    "error: symbol.key provider must be a string"
  );
  for (const key of ["a#b", "a#b#c#d", "a##c"]) {
    assert.equal(
      call(functions, "symbol.exchange_symbol", text(key)),
      "error: symbol.exchange_symbol expects a canonical provider#symbol#instrument key",
      key
    );
  }
});

test("cross-exchange lookup by exact base asset, provider and instrument type", () => {
  const functions = functionsFor(
    symbolCatalog([
      listing(SOURCE, "BASE", "QUOTE"),
      listing("Venue#BASEQUOTE#SWAP", "BASE", "QUOTE"),
      listing("venue#BASEQUOTE#SWAP", "BASE", "QUOTE"),
      listing("Venue#BASEQUOTE#SPOT", "BASE", "QUOTE"),
      listing("Venue#OTHERQUOTE#SWAP", "OTHER", "QUOTE"),
    ])
  );
  for (const name of ["symbols.get_from_base", "symbol.get_from_base"]) {
    assert.equal(
      call(functions, name, text(SOURCE), text("Venue"), text("SWAP")),
      "Venue#BASEQUOTE#SWAP"
    );
  }
});

test("cross-exchange lookup returns null for the same provider", () => {
  const functions = functionsFor(
    symbolCatalog([
      listing(SOURCE, "BASE", "QUOTE"),
      listing("Exchange#BASE-USD-SWAP#SWAP", "BASE", "USD"),
    ])
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text("Exchange"),
      text("SWAP")
    ),
    "null"
  );
});

test("cross-exchange lookup returns null when the source or target is missing", () => {
  const functions = functionsFor(
    symbolCatalog([listing(SOURCE, "BASE", "QUOTE")])
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "null"
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text("Exchange#MISSING-QUOTE-SWAP#SWAP"),
      text("Venue"),
      text("SWAP")
    ),
    "null"
  );
});

test("cross-exchange lookup fails when the target is ambiguous", () => {
  const functions = functionsFor(
    symbolCatalog([
      listing(SOURCE, "BASE", "QUOTE"),
      listing("Venue#BASEQUOTE#SWAP", "BASE", "QUOTE"),
      listing("Venue#BASEOTHER#SWAP", "BASE", "OTHER"),
    ])
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "error: multiple symbols match base asset BASE on provider Venue instrument type SWAP"
  );
  // get_target also matches the quote asset, so it is unique here.
  assert.equal(
    call(
      functions,
      "symbol.get_target",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "Venue#BASEQUOTE#SWAP"
  );
});

test("symbol.get_target matches base and quote assets", () => {
  const functions = functionsFor(
    symbolCatalog([
      listing(SOURCE, "BASE", "QUOTE"),
      listing("Exchange#NOQUOTE#SWAP", "BASE", null),
      listing("Venue#BASEQUOTE#SWAP", "BASE", "QUOTE"),
      listing("Venue#BASEQUOTE2#SWAP", "BASE", "QUOTE"),
    ])
  );
  assert.equal(
    call(
      functions,
      "symbol.get_target",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "error: multiple symbols match base asset BASE and quote asset QUOTE on provider Venue instrument type SWAP"
  );
  assert.equal(
    call(
      functions,
      "symbol.get_target",
      text("Exchange#NOQUOTE#SWAP"),
      text("Venue"),
      text("SWAP")
    ),
    "error: source symbol Exchange#NOQUOTE#SWAP has no quote asset"
  );
  assert.equal(
    call(
      functions,
      "symbol.get_target",
      text(SOURCE),
      text("Exchange"),
      text("SWAP")
    ),
    "null"
  );
});

test("cross-exchange lookup argument errors", () => {
  const functions = functionsFor(symbolCatalog([]));
  assert.equal(
    call(functions, "symbols.get_from_base", text(SOURCE), text("Venue")),
    "error: symbols.get_from_base expects a source symbol key, provider code, and instrument type"
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text(""),
      text("SWAP")
    ),
    "error: symbols.get_from_base arguments must not be empty"
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      num(1),
      text("Venue"),
      text("SWAP")
    ),
    "error: symbols.get_from_base symbol key must be a string"
  );
});

test("metadata functions work when the host supplies symbol metadata", () => {
  const functions = functionsFor(symbolCatalog([TRADED]));
  // Price: nearest tick, halves away from zero.
  assert.equal(
    call(functions, "symbol.round_price", dec("101.26"), text(SOURCE)),
    "decimal 101.5"
  );
  assert.equal(
    call(functions, "symbol.round_price", num(101.24), text(SOURCE)),
    "number 101"
  );
  assert.equal(
    call(functions, "symbol.round_price", dec("101.25"), text(SOURCE)),
    "decimal 101.5"
  );
  assert.equal(
    call(functions, "symbol.round_price", dec("-101.25"), text(SOURCE)),
    "decimal -101.5"
  );
  // Quantity: step towards zero.
  assert.equal(
    call(functions, "symbol.round_qty", dec("1.23456"), text(SOURCE)),
    "decimal 1.234"
  );
  assert.equal(
    call(functions, "symbol.round_qty", num(-1.23456), text(SOURCE)),
    "number -1.234"
  );
  assert.equal(
    call(functions, "symbol.contract_to_quantity", num(250), text(SOURCE)),
    "number 2.5"
  );
  assert.equal(
    call(functions, "symbol.contract_to_quantity", dec("3"), text(SOURCE)),
    "decimal 0.03"
  );
  assert.equal(
    call(functions, "symbol.min_order_qty", text(SOURCE)),
    "decimal 0.001"
  );
});

test("metadata functions report missing metadata", () => {
  const bare = listing("Exchange#BARE#SWAP", "BARE", "QUOTE");
  const functions = functionsFor(symbolCatalog([bare]));
  assert.equal(
    call(functions, "symbol.round_price", num(1), text("Exchange#BARE#SWAP")),
    "error: symbol.round_price has no positive price tick size for Exchange#BARE#SWAP"
  );
  assert.equal(
    call(
      functions,
      "symbol.contract_to_quantity",
      num(1),
      text("Exchange#BARE#SWAP")
    ),
    "error: symbol.contract_to_quantity has no positive contract size for Exchange#BARE#SWAP"
  );
  assert.equal(
    call(functions, "symbol.min_order_qty", text("Exchange#BARE#SWAP")),
    "null"
  );
  assert.equal(
    call(functions, "symbol.min_order_qty", text("Exchange#NONE#SWAP")),
    "null"
  );
  assert.equal(
    call(functions, "symbol.round_qty", num(1), text("Exchange#NONE#SWAP")),
    "error: symbol.round_qty could not find symbol metadata for Exchange#NONE#SWAP"
  );
  const zeroStep = functionsFor(
    symbolCatalog([
      listing("Exchange#ZERO#SWAP", "ZERO", "QUOTE", {
        qtyStepSize: decimal("0"),
      }),
    ])
  );
  assert.equal(
    call(zeroStep, "symbol.round_qty", num(1), text("Exchange#ZERO#SWAP")),
    "error: rounding step must be positive"
  );
});

test("metadata function argument errors", () => {
  const functions = functionsFor(symbolCatalog([TRADED]));
  assert.equal(
    call(functions, "symbol.round_qty", text("1"), text(SOURCE)),
    "error: symbol.round_qty expected a number or decimal, got string"
  );
  assert.equal(
    call(functions, "symbol.round_qty", num(1)),
    "error: symbol.round_qty expects a numeric value and a symbol key"
  );
  assert.equal(
    call(functions, "symbol.round_qty", num(1), text("")),
    "error: symbol.round_qty symbol key must not be empty"
  );
  assert.equal(
    call(functions, "symbol.min_order_qty", NULL_VALUE),
    "error: symbol.min_order_qty must be a string"
  );
});

test("without a resolver the metadata functions keep the live error", () => {
  const functions = functionsFor(null);
  assert.equal(
    call(functions, "symbol.round_price", num(1), text(SOURCE)),
    "error: symbol.round_price requires symbol metadata in the function context"
  );
  assert.equal(
    call(functions, "symbol.min_order_qty", text(SOURCE)),
    "error: symbol.min_order_qty requires symbol metadata in the function context"
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "error: symbols.get_from_base requires symbol metadata in the function context"
  );
  assert.equal(
    call(
      functions,
      "symbol.get_target",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "error: symbol.get_target requires symbol metadata in the function context"
  );
});

test("resolver failures reach the program", () => {
  const failing: SymbolMetadataResolver = {
    symbol: () => fail("metadata is unavailable"),
    getFromBase: () => fail("lookup is unavailable"),
    getTarget: () => fail("lookup is unavailable"),
  };
  const functions = functionsFor(failing);
  assert.equal(
    call(functions, "symbol.round_qty", num(1), text(SOURCE)),
    "error: metadata is unavailable"
  );
  assert.equal(
    call(
      functions,
      "symbols.get_from_base",
      text(SOURCE),
      text("Venue"),
      text("SWAP")
    ),
    "error: lookup is unavailable"
  );
});
