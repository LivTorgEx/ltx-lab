import test from "node:test";
import assert from "node:assert/strict";

import { FunctionRegistry } from "../runtime/registry";
import { NULL_VALUE, booleanValue, stringValue } from "../value/value";
import { registerBooleanFunctions } from "./boolean";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerBooleanFunctions(functions);

function toBoolean(...args: Value[]): string {
  const result = functions.call("boolean.to_boolean", args);
  if (!result.ok) {
    return `error: ${result.message}`;
  }
  return result.value.type === "boolean"
    ? String(result.value.value)
    : result.value.type;
}

test("boolean.to_boolean keeps booleans", () => {
  assert.equal(toBoolean(booleanValue(true)), "true");
  assert.equal(toBoolean(booleanValue(false)), "false");
});

test("boolean.to_boolean reads true/false text in any ASCII case", () => {
  assert.equal(toBoolean(stringValue("TRUE")), "true");
  assert.equal(toBoolean(stringValue("tRuE")), "true");
  assert.equal(toBoolean(stringValue("  False\n")), "false");
  assert.equal(toBoolean(stringValue("\u00a0true\u2003")), "true");
});

test("boolean.to_boolean rejects other text and types", () => {
  assert.equal(toBoolean(stringValue("yes")), "error: invalid boolean");
  assert.equal(toBoolean(stringValue("")), "error: invalid boolean");
  assert.equal(
    toBoolean(stringValue("\uff34\uff32\uff35\uff25")),
    "error: invalid boolean"
  );
  assert.equal(
    toBoolean({ type: "number", value: 1 }),
    "error: value is not a boolean"
  );
  assert.equal(toBoolean(NULL_VALUE), "error: value is not a boolean");
  assert.equal(toBoolean(), "error: boolean.to_boolean expects one argument");
});
