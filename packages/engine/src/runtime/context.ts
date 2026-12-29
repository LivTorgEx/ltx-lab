/**
 * The host context a program reads through `$` paths, and the targets of
 * `runtime.set` / `cursor.set` (Rust `quantflow::ProgramContext` and its
 * implementation for `ApiValue`).
 *
 * `runtime.set(path, value)` writes `run_context.<path>` and
 * `cursor.set(path, value)` writes `cursor_context.<path>` inside the context
 * value; the three-argument forms set one key of the object at `path`. Bot
 * hosts build a fresh context per evaluation, so these writes have no lasting
 * effect there, as in live bots.
 */
import { assignNested, resolvePath } from "../value/path";
import { fail, ok } from "../value/result";
import { emptyObject } from "../value/value";
import type { ValueResult } from "../value/result";
import type { ObjectValue, Value } from "../value/value";

export type ContextScope = "run_context" | "cursor_context";

export interface ProgramContext {
  /** Resolves a context path (`$`, `$.a.b`, or a bare `a.b`). */
  resolvePath(path: string): ValueResult<Value>;
  /** Sets `<scope>.<path>` (dot-separated), creating objects on the way. */
  setValue(scope: ContextScope, path: string, value: Value): ValueResult<null>;
  /** Sets `key` in the object at `<scope>.<path>`; `key` is kept opaque. */
  setEntry(
    scope: ContextScope,
    path: string,
    key: string,
    value: Value
  ): ValueResult<null>;
}

/** A context held as one value; setters replace it with an updated copy. */
export class ValueProgramContext implements ProgramContext {
  private root: Value;

  constructor(root: Value) {
    this.root = root;
  }

  /** The current context value, including `runtime.set` writes. */
  get value(): Value {
    return this.root;
  }

  resolvePath(path: string): ValueResult<Value> {
    return resolvePath(this.root, path);
  }

  setValue(scope: ContextScope, path: string, value: Value): ValueResult<null> {
    const target = this.scopeObject(scope);
    if (!target.ok) {
      return target;
    }
    const updated = assignNested(target.value, path.split("."), value);
    return updated.ok ? this.replaceScope(scope, updated.value) : updated;
  }

  setEntry(
    scope: ContextScope,
    path: string,
    key: string,
    value: Value
  ): ValueResult<null> {
    const target = this.scopeObject(scope);
    if (!target.ok) {
      return target;
    }
    const updated = setObjectEntry(
      target.value,
      path,
      path.split("."),
      key,
      value
    );
    return updated.ok ? this.replaceScope(scope, updated.value) : updated;
  }

  /** The scope object, or an empty object when the scope is missing. */
  private scopeObject(scope: ContextScope): ValueResult<ObjectValue> {
    const setter = setterName(scope);
    if (this.root.type !== "object") {
      return fail(`${setter} requires a context object`);
    }
    const current = this.root.entries.get(scope);
    if (current === undefined) {
      return ok(emptyObject());
    }
    return current.type === "object"
      ? ok(current)
      : fail(`${setter} requires ${scope} to be an object`);
  }

  private replaceScope(scope: ContextScope, value: Value): ValueResult<null> {
    if (this.root.type !== "object") {
      return fail(`${setterName(scope)} requires a context object`);
    }
    const entries = new Map(this.root.entries);
    entries.set(scope, value);
    this.root = { type: "object", entries };
    return ok(null);
  }
}

/** The program function that writes `scope`. */
export function setterName(scope: ContextScope): "runtime.set" | "cursor.set" {
  return scope === "run_context" ? "runtime.set" : "cursor.set";
}

/**
 * Rust `context_path`: strips a leading `$.<scope>.` or `<scope>.` and
 * requires non-empty segments of ASCII letters, digits, `_` and `-`.
 */
export function contextPath(
  scope: ContextScope,
  path: string
): ValueResult<string> {
  const stripped =
    stripPrefix(path, `$.${scope}.`) ?? stripPrefix(path, `${scope}.`) ?? path;
  const valid =
    stripped !== "" &&
    stripped.split(".").every((part) => /^[A-Za-z0-9_-]+$/.test(part));
  return valid
    ? ok(stripped)
    : fail(`${setterName(scope)} path must be a valid path inside ${scope}`);
}

function stripPrefix(text: string, prefix: string): string | null {
  return text.startsWith(prefix) ? text.slice(prefix.length) : null;
}

/** Rust `set_object_entry` on an immutable value. */
function setObjectEntry(
  current: Value,
  path: string,
  parts: readonly string[],
  key: string,
  replacement: Value
): ValueResult<Value> {
  const [part, ...rest] = parts;
  if (part === undefined) {
    if (current.type !== "object") {
      return fail(`runtime.set target '${path}' must be an object`);
    }
    const entries = new Map(current.entries);
    entries.set(key, replacement);
    return ok({ type: "object", entries });
  }
  if (current.type !== "object") {
    return fail(`cannot set object entry through non-object field '${part}'`);
  }
  const child = current.entries.get(part) ?? emptyObject();
  const updated = setObjectEntry(child, path, rest, key, replacement);
  if (!updated.ok) {
    return updated;
  }
  const entries = new Map(current.entries);
  entries.set(part, updated.value);
  return ok({ type: "object", entries });
}
