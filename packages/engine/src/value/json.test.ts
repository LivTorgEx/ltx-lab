import test from "node:test";
import assert from "node:assert/strict";

import { Decimal } from "./decimal";
import { fromJson, toJson } from "./json";
import type { JsonValue } from "./json";
import {
  NULL_VALUE,
  arrayValue,
  booleanValue,
  decimalValue,
  objectValue,
  stringValue,
} from "./value";
import type { Value } from "./value";

function decimal(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return decimalValue(parsed.value);
}

test("toJson writes decimals and bigints as strings", () => {
  const payload = objectValue([
    ["price", decimal("101.50")],
    ["order_id", { type: "bigint", value: BigInt("123456789012345678901") }],
    ["size", { type: "number", value: 0.25 }],
    ["filled", booleanValue(true)],
    ["note", NULL_VALUE],
    ["levels", arrayValue([decimal("1.0"), stringValue("x")])],
  ]);
  const expected: JsonValue = {
    price: "101.50",
    order_id: "123456789012345678901",
    size: 0.25,
    filled: true,
    note: null,
    levels: ["1.0", "x"],
  };
  const json = toJson(payload);
  assert.deepEqual(json, expected);
  // The JSON form survives a structured clone (postMessage) unchanged.
  assert.deepEqual(structuredClone(json), expected);
  assert.equal(
    JSON.stringify(json),
    '{"price":"101.50","order_id":"123456789012345678901","size":0.25,"filled":true,"note":null,"levels":["1.0","x"]}'
  );
});

test("a __proto__ key stays an ordinary key", () => {
  const json = toJson(objectValue([["__proto__", stringValue("data")]]));
  assert.equal(JSON.stringify(json), '{"__proto__":"data"}');
  const parsed: JsonValue = JSON.parse('{"__proto__": 1}');
  const back = fromJson(parsed);
  assert.equal(back.type === "object" && back.entries.has("__proto__"), true);
});

test("fromJson keeps numbers as numbers and key order", () => {
  const parsed: JsonValue = JSON.parse(
    '{"b": [1, "2", false, null], "a": {"x": 1.5}}'
  );
  const value = fromJson(parsed);
  assert.equal(value.type, "object");
  if (value.type !== "object") {
    return;
  }
  assert.deepEqual(Array.from(value.entries.keys()), ["b", "a"]);
  assert.deepEqual(toJson(value), { b: [1, "2", false, null], a: { x: 1.5 } });
  assert.deepEqual(fromJson("1.50"), stringValue("1.50"));
  assert.deepEqual(fromJson(Number.NaN), NULL_VALUE);
});
