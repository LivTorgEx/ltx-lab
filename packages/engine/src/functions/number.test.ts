import test from "node:test";
import assert from "node:assert/strict";

import { FunctionRegistry } from "../runtime/registry";
import { Decimal } from "../value/decimal";
import { NULL_VALUE, booleanValue, stringValue } from "../value/value";
import { parseJsonNumber, registerNumberFunctions } from "./number";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerNumberFunctions(functions);

function show(result: ValueResult<Value>): string {
  if (!result.ok) {
    return `error: ${result.message}`;
  }
  const value = result.value;
  switch (value.type) {
    case "number":
      return `number ${value.value}`;
    case "bigint":
      return `bigint ${value.value.toString()}`;
    default:
      return `${value.type}`;
  }
}

function from(value: Value): string {
  return show(functions.call("number.from", [value]));
}

function dec(text: string): Value {
  const parsed = Decimal.parse(text);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  return { type: "decimal", value: parsed.value };
}

test("number.from keeps large integer strings exact", () => {
  assert.equal(
    from(stringValue("1736012449498123264")),
    "bigint 1736012449498123264"
  );
  assert.equal(from(stringValue("42")), "number 42");
  assert.equal(from(stringValue("-17")), "number -17");
  assert.equal(from(stringValue("+5")), "number 5");
  assert.equal(
    from(stringValue("-9007199254740992")),
    "bigint -9007199254740992"
  );
  assert.equal(
    from(stringValue("9007199254740991")),
    "number 9007199254740991"
  );
});

test("number.from parses float text", () => {
  assert.equal(from(stringValue("1.5e3")), "number 1500");
  assert.equal(from(stringValue("0.1")), "number 0.1");
  assert.equal(from(stringValue("-2.")), "number -2");
  assert.equal(from(stringValue(".5")), "number 0.5");
});

test("number.from converts decimals and keeps numbers", () => {
  assert.equal(from(dec("2.50")), "number 2.5");
  assert.equal(from({ type: "number", value: 7 }), "number 7");
  assert.equal(
    from({ type: "bigint", value: BigInt("12345678901234567890") }),
    "bigint 12345678901234567890"
  );
});

test("number.from rejects other values", () => {
  assert.equal(
    from(booleanValue(true)),
    "error: cannot convert boolean to a number"
  );
  assert.equal(from(NULL_VALUE), "error: cannot convert null to a number");
  assert.equal(
    show(functions.call("number.from", [])),
    "error: number.from expects one argument"
  );
});

test("number.from reports the float parse error for non-numeric text (intentional difference from live)", () => {
  // Live: "invalid number: JSON integer abc exceeds the 128-bit range".
  assert.equal(
    from(stringValue("abc")),
    "error: invalid number: invalid JSON number: invalid float literal"
  );
  assert.equal(
    from(stringValue("")),
    "error: invalid number: invalid JSON number: cannot parse float from empty string"
  );
  assert.equal(
    from(stringValue("inf")),
    "error: invalid number: JSON number must be finite"
  );
  assert.equal(
    from(stringValue("1e999")),
    "error: invalid number: JSON number must be finite"
  );
  assert.equal(
    from(stringValue(" 1")),
    "error: invalid number: invalid JSON number: invalid float literal"
  );
});

test("integers beyond the 128-bit range fail", () => {
  const text = "170141183460469231731687303715884105728";
  assert.equal(
    from(stringValue(text)),
    `error: invalid number: JSON integer ${text} exceeds the 128-bit range`
  );
  assert.equal(
    show(parseJsonNumber("1267650600228229401496703205376")),
    "bigint 1267650600228229401496703205376"
  );
});
