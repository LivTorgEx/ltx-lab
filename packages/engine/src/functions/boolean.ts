/**
 * `boolean.to_boolean` (Rust `quantflow/src/functions/boolean.rs`): a
 * boolean, or the text `true`/`false` in any ASCII case with surrounding
 * Unicode whitespace ignored.
 */
import { trimRust } from "../syntax/text";
import { fail, ok } from "../value/result";
import { booleanValue } from "../value/value";
import { asciiLowercase, oneArgument } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";

export function registerBooleanFunctions(registry: FunctionRegistry): void {
  registry.register("boolean.to_boolean", (args) => {
    const argument = oneArgument("boolean.to_boolean", args);
    if (!argument.ok) {
      return argument;
    }
    const value = argument.value;
    switch (value.type) {
      case "boolean":
        return ok(value);
      case "string":
        switch (asciiLowercase(trimRust(value.value))) {
          case "true":
            return ok(booleanValue(true));
          case "false":
            return ok(booleanValue(false));
          default:
            return fail("invalid boolean");
        }
      default:
        return fail("value is not a boolean");
    }
  });
}
