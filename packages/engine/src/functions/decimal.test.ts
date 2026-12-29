import test from "node:test";
import assert from "node:assert/strict";

import { FunctionRegistry } from "../runtime/registry";
import { Decimal } from "../value/decimal";
import { NULL_VALUE, booleanValue, stringValue } from "../value/value";
import { registerDecimalFunctions } from "./decimal";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerDecimalFunctions(functions);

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

function show(result: ValueResult<Value>): string {
  if (!result.ok) {
    return `error: ${result.message}`;
  }
  const value = result.value;
  switch (value.type) {
    case "decimal":
      return `decimal(${value.value.toString()})`;
    case "string":
      return JSON.stringify(value.value);
    default:
      return value.type;
  }
}

function from(value: Value): string {
  return show(functions.call("decimal.from", [value]));
}

function places(value: Value): string {
  return show(functions.call("decimal.step_from_places", [value]));
}

test("decimal.from reads decimal text exactly or in scientific notation", () => {
  assert.equal(from(stringValue("1.50")), "decimal(1.50)");
  assert.equal(from(stringValue("-0.000123")), "decimal(-0.000123)");
  assert.equal(from(stringValue("1e-3")), "decimal(0.001)");
  assert.equal(from(dec("2.500")), "decimal(2.500)");
  assert.match(from(stringValue("abc")), /^error: invalid decimal: /);
});

test("decimal.from(number) converts through the shortest text (intentional difference from live)", () => {
  // Live keeps every binary digit: 0.1000000000000000055511151231.
  assert.equal(from(num(0.1)), "decimal(0.1)");
  assert.equal(from(num(-2.5)), "decimal(-2.5)");
  assert.equal(from(num(3)), "decimal(3)");
  const fromNumber = functions.call("decimal.from", [num(0.1)]);
  const fromText = functions.call("decimal.from", [stringValue("0.1")]);
  assert.ok(fromNumber.ok && fromNumber.value.type === "decimal");
  assert.ok(fromText.ok && fromText.value.type === "decimal");
  assert.ok(fromNumber.value.value.equals(fromText.value.value));
  assert.equal(
    from(num(1e30)),
    "error: number is outside the supported Decimal range"
  );
});

test("decimal.from accepts bigint values (intentional difference from live)", () => {
  // Live rejects a bigint with "value is not a decimal".
  assert.equal(
    from({ type: "bigint", value: BigInt("12345678901234567890") }),
    "decimal(12345678901234567890)"
  );
});

test("decimal.from rejects non-numeric values", () => {
  assert.equal(from(booleanValue(true)), "error: value is not a decimal");
  assert.equal(from(NULL_VALUE), "error: value is not a decimal");
  assert.equal(
    show(functions.call("decimal.from", [])),
    "error: decimal.from expects one argument"
  );
});

test("decimal.step_from_places turns places into a step", () => {
  assert.equal(places(num(3)), '"0.001"');
  assert.equal(places(num(0)), '"1"');
  assert.equal(places(stringValue("2")), '"0.01"');
  assert.equal(places(dec("1.0")), '"0.1"');
  assert.equal(places(num(28)), `"0.${"0".repeat(27)}1"`);
});

test("decimal.step_from_places rejects invalid places", () => {
  const range = "error: decimal places must be an integer between 0 and 28";
  assert.equal(places(num(29)), range);
  assert.equal(places(num(-1)), range);
  assert.equal(places(num(1.5)), range);
  assert.match(places(stringValue("x")), /^error: invalid decimal places: /);
  assert.equal(
    places(booleanValue(true)),
    "error: decimal places must be numeric text or a number, got boolean"
  );
});
