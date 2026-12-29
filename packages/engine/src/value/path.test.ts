import test from "node:test";
import assert from "node:assert/strict";

import { toJson } from "./json";
import {
  assignNested,
  followSegments,
  getMember,
  indexValue,
  memberValue,
  resolvePath,
} from "./path";
import { NULL_VALUE, arrayValue, objectValue, stringValue } from "./value";
import type { Value } from "./value";
import type { ValueResult } from "./result";

function number(value: number): Value {
  return { type: "number", value };
}

function json(result: ValueResult<Value>): ReturnType<typeof toJson> | string {
  return result.ok ? toJson(result.value) : `error: ${result.message}`;
}

const context: Value = objectValue([
  [
    "bot",
    objectValue([
      ["config", objectValue([["margin", number(25)]])],
      ["levels", arrayValue([number(10), number(20)])],
    ]),
  ],
  ["$x", stringValue("dollar key")],
]);

test("resolvePath reads the context like ApiValue::resolve_path", () => {
  assert.equal(json(resolvePath(context, "$.bot.config.margin")), 25);
  assert.equal(json(resolvePath(context, "$.bot.levels.1")), 20);
  assert.equal(json(resolvePath(context, "$.bot.levels.+1")), 20);
  assert.equal(json(resolvePath(context, "$.$.bot.levels.0")), 10);
  assert.equal(json(resolvePath(context, "$.bot..config.margin")), 25);
  assert.equal(json(resolvePath(context, "$x")), "dollar key");
  assert.deepEqual(json(resolvePath(context, "$")), toJson(context));
});

test("a missing segment names the path and the last resolved prefix", () => {
  assert.equal(
    json(resolvePath(context, "$.bot.missing.x")),
    "error: context path is missing: $.bot.missing.x (missing segment `missing` after `$.bot`)"
  );
  assert.equal(
    json(resolvePath(context, "$.bot.levels.2")),
    "error: context path is missing: $.bot.levels.2 (missing segment `2` after `$.bot.levels`)"
  );
  assert.equal(
    json(resolvePath(context, "$.bot.levels.-1")),
    "error: context path is missing: $.bot.levels.-1 (missing segment `-1` after `$.bot.levels`)"
  );
  assert.equal(
    json(resolvePath(context, "$.bot.config.margin.value")),
    "error: context path is missing: $.bot.config.margin.value (missing segment `value` after `$.bot.config.margin`)"
  );
});

test("followSegments reports variable paths from the variable name", () => {
  const state = objectValue([["levels", arrayValue([number(1)])]]);
  assert.equal(
    json(followSegments(state, "state.levels.0", ["levels", "0"], "state")),
    1
  );
  assert.equal(
    json(followSegments(state, "state.levels.4", ["levels", "4"], "state")),
    "error: context path is missing: state.levels.4 (missing segment `4` after `state.levels`)"
  );
  assert.equal(getMember(stringValue("abc"), "0"), undefined);
});

test("member and index operators", () => {
  const bot = objectValue([["name", stringValue("grid")]]);
  assert.equal(json(memberValue(bot, "name")), "grid");
  assert.equal(
    json(memberValue(bot, "other")),
    "error: object has no property other"
  );
  assert.equal(
    json(memberValue(arrayValue([]), "name")),
    "error: property access requires an object"
  );
  const list = arrayValue([stringValue("a"), stringValue("b")]);
  assert.equal(json(indexValue(list, number(1))), "b");
  assert.equal(json(indexValue(list, number(-0))), "a");
  assert.equal(
    json(indexValue(list, number(2))),
    "error: array index is outside the available values"
  );
  for (const index of [
    number(-1),
    number(0.5),
    stringValue("0"),
    number(2 ** 64),
  ]) {
    assert.equal(
      json(indexValue(list, index)),
      "error: array index must be a non-negative integer"
    );
  }
  assert.equal(
    json(indexValue(bot, number(0))),
    "error: indexing requires an array"
  );
});

test("assignNested creates missing objects and leaves the original intact", () => {
  const original = objectValue([["a", objectValue([["kept", number(1)]])]]);
  const updated = assignNested(original, ["a", "b", "c"], number(5));
  assert.deepEqual(json(updated), { a: { kept: 1, b: { c: 5 } } });
  assert.deepEqual(toJson(original), { a: { kept: 1 } });

  const replaced = assignNested(original, ["a"], NULL_VALUE);
  assert.deepEqual(json(replaced), { a: null });
});

test("assignNested errors", () => {
  const original = objectValue([["a", number(1)]]);
  assert.equal(
    json(assignNested(original, ["a", "b"], number(2))),
    "error: cannot assign through non-object field 'b'"
  );
  assert.equal(
    json(assignNested(original, [], number(2))),
    "error: assignment target cannot be empty"
  );
  assert.equal(
    json(assignNested(number(1), ["x"], number(2))),
    "error: cannot assign through non-object field 'x'"
  );
});
