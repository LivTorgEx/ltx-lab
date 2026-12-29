import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { FunctionRegistry } from "../runtime/registry";
import { formatF64 } from "../value/rustFloat";
import {
  NULL_VALUE,
  arrayValue,
  objectValue,
  stringValue,
} from "../value/value";
import { registerArrayFunctions } from "./array";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerArrayFunctions(functions);

function num(value: number): Value {
  return { type: "number", value };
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

function call(name: string, ...args: Value[]): string {
  const result = functions.call(name, args);
  return result.ok ? show(result.value) : `error: ${result.message}`;
}

function order(symbol: string, side: string, qty: number): Value {
  return objectValue([
    ["symbol", text(symbol)],
    ["state", objectValue([["side", text(side)]])],
    ["qty", num(qty)],
  ]);
}

const ORDERS = arrayValue([
  order("BASE-QUOTE-SWAP", "long", 1),
  order("BASE-QUOTE-SWAP", "short", 2),
  order("OTHER-QUOTE-SWAP", "long", 3),
]);

test("range counts up and down", () => {
  assert.equal(call("array.range", num(0), num(4)), "[0, 1, 2, 3]");
  assert.equal(call("array.range", num(5), num(0), num(-2)), "[5, 3, 1]");
  assert.equal(call("array.range", num(3), num(3)), "[]");
  assert.equal(call("array.range", num(5), num(0)), "[]");
  assert.equal(call("array.range", num(-2), num(2)), "[-2, -1, 0, 1]");
  assert.equal(call("array.range", num(0), num(5), num(2)), "[0, 2, 4]");
});

test("range allows exactly the loop limit", () => {
  const result = functions.call("array.range", [num(0), num(10000)]);
  assert.ok(result.ok && result.value.type === "array");
  assert.equal(result.value.items.length, 10000);
  assert.equal(
    call("array.range", num(0), num(10001)),
    "error: array.range produces 10001 items; maximum is 10000"
  );
});

test("range rejects invalid bounds", () => {
  assert.equal(
    call("array.range", num(0), num(1.5)),
    "error: array.range end must be an integer"
  );
  assert.equal(
    call("array.range", num(0), num(5), num(0)),
    "error: array.range step cannot be zero"
  );
  assert.match(call("array.range", num(0), num(20000)), /maximum is 10000$/);
  assert.equal(
    call("array.range", text("0"), num(5)),
    "error: array.range start: expected a number, got string"
  );
  assert.equal(
    call("array.range", num(0)),
    "error: array.range expects start, end, and an optional step"
  );
});

test("array.new returns its arguments", () => {
  assert.equal(call("array.new", num(1), text("a")), '[1, "a"]');
  assert.equal(call("array.new"), "[]");
});

test("find and filter match exact nested fields", () => {
  const filtered = functions.call("array.filter", [
    ORDERS,
    text("symbol"),
    text("BASE-QUOTE-SWAP"),
    text("state.side"),
    text("long"),
  ]);
  assert.ok(filtered.ok && filtered.value.type === "array");
  assert.equal(filtered.value.items.length, 1);
  assert.equal(
    call(
      "array.find",
      ORDERS,
      text("symbol"),
      text("OTHER-QUOTE-SWAP"),
      text("state.side"),
      text("long")
    ),
    '{symbol: "OTHER-QUOTE-SWAP", state: {side: "long"}, qty: 3}'
  );
  assert.equal(
    call("array.find", ORDERS, text("state.side"), text("flat")),
    "null"
  );
  assert.equal(
    call("array.filter", ORDERS, text("missing.path"), text("x")),
    "[]"
  );
  assert.equal(
    call("array.filter", ORDERS, text("qty"), num(2)),
    '[{symbol: "BASE-QUOTE-SWAP", state: {side: "short"}, qty: 2}]'
  );
});

test("find and filter compare null with any type", () => {
  const items = arrayValue([
    objectValue([["parent", NULL_VALUE]]),
    objectValue([["parent", text("a")]]),
  ]);
  assert.equal(
    call("array.filter", items, text("parent"), NULL_VALUE),
    "[{parent: null}]"
  );
});

test("find and filter reject invalid criteria", () => {
  assert.equal(
    call("array.find", ORDERS, text("qty"), text("1")),
    "error: cannot compare number and string; cast explicitly"
  );
  assert.equal(
    call("array.find", ORDERS, text("state..side"), text("long")),
    "error: array.find field path is invalid: state..side"
  );
  assert.equal(
    call("array.find", ORDERS, num(1), text("long")),
    "error: array match field must be a string"
  );
  assert.equal(
    call("array.filter", ORDERS, text("symbol")),
    "error: array.filter expects an array followed by one or more field/value pairs"
  );
  assert.equal(
    call("array.find", text("x"), text("symbol"), text("x")),
    "error: array.find expects an array as its first argument"
  );
});

test("first_field reads the first item's field", () => {
  const items = arrayValue([
    objectValue([["ordId", text("123")]]),
    objectValue([["ordId", text("456")]]),
  ]);
  assert.equal(call("array.first_field", items, text("ordId")), '"123"');
  assert.equal(call("array.first_field", items, text("missing")), "null");
  assert.equal(
    call("array.first_field", arrayValue([]), text("ordId")),
    "null"
  );
  assert.equal(
    call("array.first_field", text("x"), text("ordId")),
    "error: array.first_field expects an array"
  );
  assert.equal(
    call("array.first_field", items, num(1)),
    "error: array.first_field field must be a string"
  );
});
