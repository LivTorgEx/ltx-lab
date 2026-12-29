import test from "node:test";
import assert from "node:assert/strict";

import { assertNever } from "../assertNever";
import { FunctionRegistry } from "../runtime/registry";
import { Decimal } from "../value/decimal";
import { formatF64 } from "../value/rustFloat";
import {
  NULL_VALUE,
  arrayValue,
  booleanValue,
  stringValue,
} from "../value/value";
import { codePointCount, registerStringFunctions } from "./string";
import type { Value } from "../value/value";

const functions = new FunctionRegistry();
registerStringFunctions(functions);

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
      return "object";
    default:
      return assertNever(value);
  }
}

function call(name: string, ...args: Value[]): string {
  const result = functions.call(name, args);
  return result.ok ? show(result.value) : `error: ${result.message}`;
}

test("lengths and indexes count code points", () => {
  assert.equal(call("str.len", text("héllo")), "5");
  assert.equal(call("str.len", text("a😀b")), "3");
  assert.equal(call("str.find", text("a😀b"), text("b")), "2");
  assert.equal(call("str.find", text("a😀b"), text("x")), "-1");
  assert.equal(call("str.find", text("abc"), text("")), "0");
  assert.equal(codePointCount("a😀"), 2);
  assert.equal(codePointCount("\ud800x"), 2);
  assert.equal(call("str.is_empty", text("")), "true");
  assert.equal(call("str.is_empty", text(" ")), "false");
});

test("str.replace replaces every match; an empty pattern matches at each char boundary", () => {
  assert.equal(
    call("str.replace", text("a.b.c"), text("."), text("/")),
    '"a/b/c"'
  );
  assert.equal(
    call("str.replace", text("abc"), text(""), text("-")),
    '"-a-b-c-"'
  );
  assert.equal(
    call("str.replace", text("a😀"), text(""), text("|")),
    '"|a|😀|"'
  );
  assert.equal(call("str.replace", text("aaa"), text("aa"), text("b")), '"ba"');
  assert.equal(
    call("str.replace", text("a"), text("a")),
    "error: str.replace expects three arguments"
  );
});

test("strip trims whitespace or a character set", () => {
  assert.equal(call("str.strip", text("  x  ")), '"x"');
  assert.equal(call("str.strip", text("\u3000x\u3000")), '"x"');
  assert.equal(call("str.strip", text("xxhixx"), text("x")), '"hi"');
  assert.equal(call("str.strip", text("abcba"), text("ab")), '"c"');
  assert.equal(call("str.strip", text(" x "), NULL_VALUE), '"x"');
  assert.equal(call("str.lstrip", text("..a.."), text(".")), '"a.."');
  assert.equal(call("str.rstrip", text("..a.."), text(".")), '"..a"');
  assert.equal(call("str.strip", text("😀a😀"), text("😀")), '"a"');
  assert.equal(
    call("str.strip", text("x"), num(1)),
    "error: str.strip characters must be text or null"
  );
  assert.equal(call("str.trim", text("\u2003 x \n")), '"x"');
});

test("split uses whitespace runs or an exact separator", () => {
  assert.equal(call("str.split", text(" a b\t c ")), '["a", "b", "c"]');
  assert.equal(
    call("str.split", text("a,b,,c"), text(",")),
    '["a", "b", "", "c"]'
  );
  assert.equal(call("str.split", text(""), text(",")), '[""]');
  assert.equal(call("str.split", text("")), "[]");
  assert.equal(
    call("str.split", text("a"), text("")),
    "error: str.split separator must not be empty"
  );
  assert.equal(
    call("str.split", text("a"), num(1)),
    "error: str.split separator must be text or null"
  );
});

test("join glues an array of strings", () => {
  assert.equal(
    call("str.join", text(","), arrayValue([text("a"), text("b")])),
    '"a,b"'
  );
  assert.equal(call("str.join", text(","), arrayValue([])), '""');
  assert.equal(
    call("str.join", text(","), arrayValue([text("a"), num(1)])),
    "error: str.join expects string arguments"
  );
  assert.equal(
    call("str.join", text(","), text("a")),
    "error: str.join expects an array of strings"
  );
});

test("str.to_text writes scalars as live does", () => {
  const decimal = Decimal.parse("1.50");
  assert.ok(decimal.ok);
  assert.equal(call("str.to_text", num(20)), '"20"');
  assert.equal(call("str.to_text", num(12.5)), '"12.5"');
  assert.equal(call("str.to_text", num(1e21)), '"1000000000000000000000"');
  assert.equal(call("str.to_text", num(0.1 + 0.2)), '"0.30000000000000004"');
  assert.equal(
    call("str.to_text", { type: "decimal", value: decimal.value }),
    '"1.50"'
  );
  assert.equal(
    call("str.to_text", { type: "bigint", value: BigInt("9007199254740993") }),
    '"9007199254740993"'
  );
  assert.equal(call("str.to_text", booleanValue(true)), '"true"');
  assert.equal(call("str.to_text", text("auto")), '"auto"');
  assert.equal(
    call("str.to_text", NULL_VALUE),
    "error: value must be scalar text"
  );
  assert.equal(
    call("str.to_text", arrayValue([])),
    "error: value must be scalar text"
  );
});

test("case functions", () => {
  assert.equal(call("str.upper", text("straße")), '"STRASSE"');
  assert.equal(call("str.lower", text("ÀB")), '"àb"');
  assert.equal(call("str.lower_ascii", text("ÀBC")), '"Àbc"');
  assert.equal(call("str.capitalize", text("hELLO wORLD")), '"Hello world"');
  assert.equal(call("str.capitalize", text("")), '""');
});

test("concat and the predicates", () => {
  assert.equal(call("str.concat", text("a"), text("b"), text("c")), '"abc"');
  assert.equal(call("str.concat"), '""');
  assert.equal(
    call("str.concat", text("a"), num(1)),
    "error: str.concat expects string arguments"
  );
  assert.equal(call("str.startswith", text("abc"), text("ab")), "true");
  assert.equal(call("str.endswith", text("abc"), text("ab")), "false");
  assert.equal(call("str.contains", text("abc"), text("b")), "true");
});

test("argument errors", () => {
  assert.equal(
    call("str.len", num(1)),
    "error: str.len expects string arguments"
  );
  assert.equal(call("str.len"), "error: str.len expects one argument");
  assert.equal(
    call("str.find", text("a")),
    "error: str.find expects two arguments"
  );
  assert.equal(
    call("str.split"),
    "error: str.split expects one or two arguments"
  );
  assert.equal(
    call("str.join", text(",")),
    "error: str.join expects a separator and an array"
  );
});
