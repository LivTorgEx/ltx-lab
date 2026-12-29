import test from "node:test";
import assert from "node:assert/strict";

import { formatParseError } from "../syntax/errors";
import { parseExpression } from "../syntax/expressionParser";
import { ok } from "../value/result";
import { NULL_VALUE, stringValue } from "../value/value";
import { engineOk } from "./errors";
import { FunctionRegistry, expressionRootCall } from "./registry";
import type { Expression } from "../syntax/ast";
import type { NamespaceResolver } from "./registry";

function expression(source: string): Expression {
  const parsed = parseExpression(source);
  if (!parsed.ok) {
    throw new Error(formatParseError(parsed.error));
  }
  return parsed.value;
}

function namedResolver(name: string): NamespaceResolver {
  return () => engineOk(stringValue(name));
}

function resolverName(
  registry: FunctionRegistry,
  source: string
): string | null {
  const resolver = registry.expressionResolver(expression(source));
  if (resolver === null) {
    return null;
  }
  const result = resolver(expression(source), {
    evaluate: () => engineOk(NULL_VALUE),
  });
  return result.ok && result.value.type === "string"
    ? result.value.value
    : null;
}

test("the root call looks only through member and index selections", () => {
  assert.equal(expressionRootCall(expression("ta.ema(9)[1].value")), "ta.ema");
  assert.equal(expressionRootCall(expression("ta.ema(9)")), "ta.ema");
  assert.equal(expressionRootCall(expression("ta.ema(9).value + 1")), null);
  assert.equal(expressionRootCall(expression("[ta.ema(9)][0]")), null);
  assert.equal(expressionRootCall(expression("price")), null);
});

test("a namespace resolves calls below it unless an exact function exists", () => {
  const registry = new FunctionRegistry();
  registry.registerNamespace("ta", namedResolver("ta"));
  registry.register("ta.exact", () => ok(NULL_VALUE));
  assert.equal(resolverName(registry, "ta.ema(9).value"), "ta");
  assert.equal(resolverName(registry, "ta.exact(9)"), null);
  assert.equal(resolverName(registry, "ta(9)"), null);
  assert.equal(resolverName(registry, "tax.ema(9)"), null);
  assert.equal(resolverName(registry, "math.abs(9)"), null);
});

test("the longest matching namespace wins, also across parents", () => {
  const parent = new FunctionRegistry();
  parent.registerNamespace("a", namedResolver("parent a"));
  parent.registerNamespace("a.b", namedResolver("parent a.b"));
  const child = parent.extend();
  child.registerNamespace("a", namedResolver("child a"));
  assert.equal(resolverName(child, "a.b.c(1)"), "parent a.b");
  assert.equal(resolverName(child, "a.c(1)"), "child a");
  assert.equal(resolverName(parent, "a.c(1)"), "parent a");
  child.registerNamespace("a.b", namedResolver("child a.b"));
  assert.equal(resolverName(child, "a.b.c(1)"), "child a.b");
  child.register("a.b.c", () => ok(NULL_VALUE));
  assert.equal(resolverName(child, "a.b.c(1)"), null);
  assert.equal(resolverName(parent, "a.b.c(1)"), "parent a.b");
});

test("a child registry overrides and extends its parent", () => {
  const parent = new FunctionRegistry();
  parent.register("b.second", () => ok(stringValue("parent")));
  parent.register("a.first", () => ok(stringValue("parent")));
  const child = parent.extend();
  child.register("b.second", () => ok(stringValue("child")));
  child.register("c.third", () => ok(stringValue("child")));
  assert.deepEqual(child.call("b.second", []), ok(stringValue("child")));
  assert.deepEqual(child.call("a.first", []), ok(stringValue("parent")));
  assert.deepEqual(parent.call("b.second", []), ok(stringValue("parent")));
  assert.equal(parent.has("c.third"), false);
  assert.deepEqual(child.functionNames(), ["a.first", "b.second", "c.third"]);
  assert.deepEqual(child.call("missing.fn", []), {
    ok: false,
    message: "function is not registered: missing.fn",
  });
});
