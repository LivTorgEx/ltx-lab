import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { FunctionRegistry } from "../runtime/registry";
import { Decimal } from "../value/decimal";
import { formatF64 } from "../value/rustFloat";
import { stringValue } from "../value/value";
import { FLOAT_FUNCTION_NAMES, registerMathFunctions } from "./math";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerMathFunctions(functions);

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

function outcome(result: ValueResult<Value>): string {
  return result.ok ? show(result.value) : `error: ${result.message}`;
}

function call(name: string, ...args: Value[]): string {
  return outcome(functions.call(name, args));
}

function numberResult(name: string, ...args: Value[]): number {
  const result = functions.call(name, args);
  if (!result.ok || result.value.type !== "number") {
    throw new Error(`${name} did not return a number: ${outcome(result)}`);
  }
  return result.value.value;
}

test("float functions compute f64 results", () => {
  assert.equal(call("math.sqrt", num(16)), "4");
  assert.equal(call("math.pow", num(2), num(10)), "1024");
  const logExp = numberResult(
    "math.log",
    num(numberResult("math.exp", num(2)))
  );
  assert.ok(Math.abs(logExp - 2) < 1e-12);
  assert.equal(call("math.log10", num(1000)), "3");
  assert.equal(call("math.trunc", num(-2.7)), "-2");
  const atan2 = numberResult("math.atan2", num(1), num(1));
  assert.ok(Math.abs(atan2 - Math.PI / 4) < 1e-12);
  assert.equal(call("math.cos", num(0)), "1");
  assert.equal(call("math.sin", num(0)), "0");
});

test("float functions reject undefined results", () => {
  assert.equal(
    call("math.sqrt", num(-1)),
    "error: math.sqrt is undefined for its input"
  );
  assert.equal(
    call("math.log", num(0)),
    "error: math.log is undefined for its input"
  );
  assert.equal(
    call("math.asin", num(2)),
    "error: math.asin is undefined for its input"
  );
  assert.equal(
    call("math.pow", num(10), num(400)),
    "error: math.pow is undefined for its input"
  );
});

test("float functions accept number values only", () => {
  assert.equal(
    call("math.sqrt", dec("4")),
    "error: math.sqrt accepts number values only; cast the decimal with number.from"
  );
  assert.equal(
    call("math.atan2", num(1), dec("1")),
    "error: math.atan2 accepts number values only; cast the decimal with number.from"
  );
  assert.equal(
    call("math.sqrt", stringValue("4")),
    "error: math.sqrt expects a number, got string"
  );
  assert.equal(call("math.sqrt"), "error: math.sqrt expects one argument");
  assert.equal(
    call("math.pow", num(2)),
    "error: math.pow expects two arguments"
  );
});

test("every float function is registered and listed", () => {
  assert.deepEqual([...FLOAT_FUNCTION_NAMES].sort(), [
    "math.acos",
    "math.asin",
    "math.atan",
    "math.atan2",
    "math.cos",
    "math.exp",
    "math.log",
    "math.log10",
    "math.pow",
    "math.sin",
    "math.sqrt",
    "math.tan",
    "math.trunc",
  ]);
  for (const name of FLOAT_FUNCTION_NAMES) {
    assert.ok(functions.has(name), name);
  }
});

test("sign keeps the numeric type", () => {
  assert.equal(call("math.sign", num(-3.5)), "-1");
  assert.equal(call("math.sign", num(0)), "0");
  assert.equal(call("math.sign", num(7)), "1");
  assert.equal(call("math.sign", dec("2.5")), "decimal(1)");
  assert.equal(call("math.sign", dec("-0.01")), "decimal(-1)");
  assert.equal(call("math.sign", dec("0.00")), "decimal(0)");
});

test("abs, floor and ceil keep the numeric type", () => {
  assert.equal(call("math.abs", num(-3)), "3");
  assert.equal(call("math.abs", dec("-2.50")), "decimal(2.50)");
  assert.equal(call("math.floor", num(-1.5)), "-2");
  assert.equal(call("math.floor", dec("1.75")), "decimal(1)");
  assert.equal(call("math.ceil", num(1.2)), "2");
  assert.equal(call("math.ceil", dec("-1.5")), "decimal(-1)");
});

test("round: numbers round halves away from zero, decimals to even", () => {
  assert.equal(call("math.round", num(2.5)), "3");
  assert.equal(call("math.round", num(-2.5)), "-3");
  assert.equal(call("math.round", num(2.4)), "2");
  assert.equal(call("math.round", dec("2.5")), "decimal(2)");
  assert.equal(call("math.round", dec("3.5")), "decimal(4)");
  assert.equal(call("math.round", dec("-2.5")), "decimal(-2)");
});

test("negate negates decimals (intentional difference from live)", () => {
  // Live returns the decimal unchanged (`checked_sub(ZERO)`).
  assert.equal(call("math.negate", dec("1.25")), "decimal(-1.25)");
  assert.equal(call("math.negate", dec("-3")), "decimal(3)");
  assert.equal(call("math.negate", num(5)), "-5");
});

test("min and max need one numeric type", () => {
  assert.equal(call("math.min", num(3), num(1), num(2)), "1");
  assert.equal(call("math.max", num(3), num(1), num(2)), "3");
  assert.equal(call("math.max", num(4)), "4");
  assert.equal(call("math.max", dec("1.5"), dec("2.25")), "decimal(2.25)");
  assert.equal(call("math.min", dec("1.5"), dec("-2")), "decimal(-2)");
  assert.equal(
    call("math.min"),
    "error: math.min requires at least one argument"
  );
  assert.equal(
    call("math.min", num(1), dec("2")),
    "error: number and decimal values cannot be used together; cast explicitly"
  );
  assert.equal(
    call("math.max", stringValue("1")),
    "error: expected a number or decimal, got string"
  );
  assert.equal(
    call("math.max", num(1), stringValue("1")),
    "error: expected a number or decimal, got string"
  );
});

test("modulo keeps the dividend's sign and rejects zero divisors", () => {
  assert.equal(call("math.modulo", num(7), num(3)), "1");
  assert.equal(call("math.modulo", num(-7), num(3)), "-1");
  assert.equal(call("math.modulo", num(5.5), num(2)), "1.5");
  assert.equal(call("math.modulo", dec("7.5"), dec("2")), "decimal(1.5)");
  assert.equal(call("math.modulo", num(1), num(0)), "error: modulo by zero");
  assert.equal(
    call("math.modulo", dec("1"), dec("0")),
    "error: modulo by zero"
  );
  assert.equal(
    call("math.modulo", num(1)),
    "error: math.modulo expects two arguments"
  );
});

test("clamp bounds a value and checks the bound order", () => {
  assert.equal(call("math.clamp", num(5), num(0), num(3)), "3");
  assert.equal(call("math.clamp", num(-1), num(0), num(3)), "0");
  assert.equal(call("math.clamp", num(2), num(0), num(3)), "2");
  assert.equal(
    call("math.clamp", dec("1.5"), dec("2"), dec("3")),
    "decimal(2)"
  );
  assert.equal(
    call("math.clamp", num(1), num(3), num(0)),
    "error: math.clamp minimum cannot be greater than maximum"
  );
  assert.equal(
    call("math.clamp", dec("1"), dec("3"), dec("0")),
    "error: math.clamp minimum cannot be greater than maximum"
  );
  assert.equal(
    call("math.clamp", num(1), num(2)),
    "error: math.clamp expects three arguments"
  );
});
