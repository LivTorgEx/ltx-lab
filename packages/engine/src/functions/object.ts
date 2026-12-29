/**
 * `object.*` built-ins (Rust `quantflow/src/functions/object.rs`).
 *
 * Values are immutable, so `object.clone` and `object.set` return new
 * objects and never change the argument. `object.values` follows insertion
 * order; Rust uses a HashMap, whose order is undefined.
 */
import { trimRust } from "../syntax/text";
import { fail, ok } from "../value/result";
import {
  NULL_VALUE,
  arrayValue,
  emptyObject,
  objectValue,
} from "../value/value";
import { rustDebugString, stringArgument } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";

export function registerObjectFunctions(registry: FunctionRegistry): void {
  registry.register("object.create", (args) =>
    args.length === 0
      ? ok(emptyObject())
      : fail("object.create expects no arguments")
  );
  registry.register("object.clone", (args) => {
    const [object] = args;
    if (args.length !== 1 || object === undefined || object.type !== "object") {
      return fail("object.clone expects one object");
    }
    return ok(objectValue(object.entries));
  });
  registry.register("object.get", (args) => {
    const [object, key] = args;
    if (args.length !== 2 || object === undefined || key === undefined) {
      return fail("object.get expects an object and key");
    }
    if (object.type !== "object") {
      return fail("object.get expects an object");
    }
    const name = stringArgument(key, "object.get key");
    if (!name.ok) {
      return name;
    }
    return ok(object.entries.get(name.value) ?? NULL_VALUE);
  });
  registry.register("object.get_or_error", (args) => {
    const [object, key, message] = args;
    if (
      args.length < 2 ||
      args.length > 3 ||
      object === undefined ||
      key === undefined
    ) {
      return fail(
        "object.get_or_error expects an object, key, and optional error message"
      );
    }
    if (object.type !== "object") {
      return fail("object.get_or_error expects an object");
    }
    const name = stringArgument(key, "object.get_or_error key");
    if (!name.ok) {
      return name;
    }
    let customError: string | null = null;
    if (message !== undefined) {
      const text = stringArgument(message, "object.get_or_error error");
      if (!text.ok) {
        return text;
      }
      if (trimRust(text.value).length === 0) {
        return fail("object.get_or_error error must be a non-empty string");
      }
      customError = text.value;
    }
    const value = object.entries.get(name.value);
    if (value !== undefined) {
      return ok(value);
    }
    return fail(
      customError ??
        `object.get_or_error key ${rustDebugString(name.value)} is missing`
    );
  });
  registry.register("object.set", (args) => {
    const [object, key, value] = args;
    if (
      args.length !== 3 ||
      object === undefined ||
      key === undefined ||
      value === undefined
    ) {
      return fail("object.set expects an object, key, and value");
    }
    if (object.type !== "object") {
      return fail("object.set expects an object");
    }
    const name = stringArgument(key, "object.set key");
    if (!name.ok) {
      return name;
    }
    const entries = new Map(object.entries);
    entries.set(name.value, value);
    return ok({ type: "object", entries });
  });
  registry.register("object.values", (args) => {
    const [object] = args;
    if (args.length !== 1 || object === undefined || object.type !== "object") {
      return fail("object.values expects one object");
    }
    return ok(arrayValue([...object.entries.values()]));
  });
}
