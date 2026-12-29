import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { FunctionRegistry } from "../runtime/registry";
import { formatF64 } from "../value/rustFloat";
import { NULL_VALUE, objectValue, stringValue } from "../value/value";
import { registerObjectFunctions } from "./object";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerObjectFunctions(functions);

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

const ORDERS = objectValue([
  ["existing.order/1", text("kept")],
  ["b", num(2)],
  ["a", num(1)],
]);

test("create and clone", () => {
  assert.equal(call("object.create"), "{}");
  assert.equal(
    call("object.create", num(1)),
    "error: object.create expects no arguments"
  );
  assert.equal(
    call("object.clone", ORDERS),
    '{existing.order/1: "kept", b: 2, a: 1}'
  );
  assert.equal(
    call("object.clone", text("x")),
    "error: object.clone expects one object"
  );
});

test("get reads an exact (opaque) key or null", () => {
  assert.equal(call("object.get", ORDERS, text("existing.order/1")), '"kept"');
  assert.equal(call("object.get", ORDERS, text("existing")), "null");
  assert.equal(
    call("object.get", text("x"), text("a")),
    "error: object.get expects an object"
  );
  assert.equal(
    call("object.get", ORDERS, num(1)),
    "error: object.get key must be a string"
  );
  assert.equal(
    call("object.get", ORDERS),
    "error: object.get expects an object and key"
  );
});

test("get_or_error fails for a missing key", () => {
  assert.equal(call("object.get_or_error", ORDERS, text("b")), "2");
  assert.equal(
    call("object.get_or_error", ORDERS, text("missing")),
    'error: object.get_or_error key "missing" is missing'
  );
  assert.equal(
    call("object.get_or_error", ORDERS, text('a"b\n')),
    'error: object.get_or_error key "a\\"b\\n" is missing'
  );
  assert.equal(
    call("object.get_or_error", ORDERS, text("missing"), text("no order")),
    "error: no order"
  );
  assert.equal(
    call("object.get_or_error", ORDERS, text("missing"), text("  ")),
    "error: object.get_or_error error must be a non-empty string"
  );
  assert.equal(
    call("object.get_or_error", ORDERS, text("missing"), num(1)),
    "error: object.get_or_error error must be a string"
  );
});

test("set returns a new object and keeps the argument", () => {
  const result = functions.call("object.set", [ORDERS, text("a"), num(10)]);
  assert.ok(result.ok);
  assert.equal(show(result.value), '{existing.order/1: "kept", b: 2, a: 10}');
  assert.equal(show(ORDERS), '{existing.order/1: "kept", b: 2, a: 1}');
  assert.equal(
    call("object.set", ORDERS, text("c"), NULL_VALUE),
    '{existing.order/1: "kept", b: 2, a: 1, c: null}'
  );
  assert.equal(
    call("object.set", ORDERS, text("c")),
    "error: object.set expects an object, key, and value"
  );
});

test("values follow insertion order", () => {
  assert.equal(call("object.values", ORDERS), '["kept", 2, 1]');
  assert.equal(
    call("object.values", text("x")),
    "error: object.values expects one object"
  );
});
