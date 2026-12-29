import test from "node:test";
import assert from "node:assert/strict";

import { toJson } from "../value/json";
import { NULL_VALUE, objectValue, stringValue } from "../value/value";
import { ValueProgramContext, contextPath } from "./context";
import type { Value } from "../value/value";

function number(value: number): Value {
  return { type: "number", value };
}

test("context paths strip the scope prefix and allow only plain segments", () => {
  assert.deepEqual(contextPath("run_context", "$.run_context.orders.open"), {
    ok: true,
    value: "orders.open",
  });
  assert.deepEqual(contextPath("cursor_context", "cursor_context.page-2"), {
    ok: true,
    value: "page-2",
  });
  for (const path of ["", "a..b", "a.b c", "$.orders", "run_context."]) {
    assert.deepEqual(contextPath("run_context", path), {
      ok: false,
      message: "runtime.set path must be a valid path inside run_context",
    });
  }
  assert.deepEqual(contextPath("cursor_context", "a/b"), {
    ok: false,
    message: "cursor.set path must be a valid path inside cursor_context",
  });
});

test("set values create the scope object and nested objects", () => {
  const context = new ValueProgramContext(objectValue([["price", number(1)]]));
  assert.deepEqual(context.setValue("run_context", "a.b", number(2)), {
    ok: true,
    value: null,
  });
  assert.deepEqual(context.setValue("cursor_context", "page", number(3)), {
    ok: true,
    value: null,
  });
  assert.deepEqual(toJson(context.value), {
    price: 1,
    run_context: { a: { b: 2 } },
    cursor_context: { page: 3 },
  });
  assert.deepEqual(context.resolvePath("$.run_context.a.b"), {
    ok: true,
    value: number(2),
  });
});

test("set entries keep opaque keys and require objects on the way", () => {
  const context = new ValueProgramContext(
    objectValue([
      ["run_context", objectValue([["orders", stringValue("text")]])],
    ])
  );
  assert.deepEqual(
    context.setEntry("run_context", "copies", "id.with/dots", number(1)),
    { ok: true, value: null }
  );
  assert.deepEqual(toJson(context.value), {
    run_context: { orders: "text", copies: { "id.with/dots": 1 } },
  });
  assert.deepEqual(
    context.setEntry("run_context", "orders", "key", number(1)),
    { ok: false, message: "runtime.set target 'orders' must be an object" }
  );
  assert.deepEqual(
    context.setEntry("run_context", "orders.deep", "key", number(1)),
    {
      ok: false,
      message: "cannot set object entry through non-object field 'deep'",
    }
  );
  assert.deepEqual(context.setValue("run_context", "orders.deep", number(1)), {
    ok: false,
    message: "cannot assign through non-object field 'deep'",
  });
});

test("setters require an object context and object scopes", () => {
  assert.deepEqual(
    new ValueProgramContext(NULL_VALUE).setValue("run_context", "a", number(1)),
    { ok: false, message: "runtime.set requires a context object" }
  );
  assert.deepEqual(
    new ValueProgramContext(
      objectValue([["cursor_context", number(1)]])
    ).setValue("cursor_context", "a", number(1)),
    {
      ok: false,
      message: "cursor.set requires cursor_context to be an object",
    }
  );
});
