/**
 * `str.*` built-ins (Rust `quantflow/src/functions/string.rs`).
 *
 * Rust strings are sequences of Unicode scalar values, so lengths and
 * indexes count code points (`[...text]`), not UTF-16 units. Whitespace is
 * the Unicode `White_Space` property (Rust `char::is_whitespace`).
 */
import { isRustWhitespace, trimRust } from "../syntax/text";
import { fail, ok } from "../value/result";
import { arrayValue, booleanValue, stringValue } from "../value/value";
import { asciiLowercase, oneArgument, scalarText } from "./arguments";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

type StripSide = "both" | "start" | "end";

export function registerStringFunctions(registry: FunctionRegistry): void {
  registry.register("str.to_text", (args) => {
    const value = oneArgument("str.to_text", args);
    if (!value.ok) {
      return value;
    }
    const text = scalarText(value.value);
    return text.ok ? ok(stringValue(text.value)) : text;
  });
  registry.register("str.lower_ascii", (args) =>
    mapString("str.lower_ascii", args, asciiLowercase)
  );
  registry.register("str.trim", (args) =>
    mapString("str.trim", args, trimRust)
  );
  registry.register("str.concat", (args) => {
    let result = "";
    for (const argument of args) {
      const text = stringValueOf(argument, "str.concat");
      if (!text.ok) {
        return text;
      }
      result += text.value;
    }
    return ok(stringValue(result));
  });
  registry.register("str.upper", (args) =>
    mapString("str.upper", args, (text) => text.toUpperCase())
  );
  registry.register("str.lower", (args) =>
    mapString("str.lower", args, (text) => text.toLowerCase())
  );
  registry.register("str.capitalize", (args) =>
    mapString("str.capitalize", args, capitalize)
  );
  registry.register("str.strip", (args) => strip("str.strip", args, "both"));
  registry.register("str.lstrip", (args) => strip("str.lstrip", args, "start"));
  registry.register("str.rstrip", (args) => strip("str.rstrip", args, "end"));
  registry.register("str.replace", (args) => {
    const [value, old, replacement] = args;
    if (
      args.length !== 3 ||
      value === undefined ||
      old === undefined ||
      replacement === undefined
    ) {
      return fail("str.replace expects three arguments");
    }
    const texts = stringValues([value, old, replacement], "str.replace");
    if (!texts.ok) {
      return texts;
    }
    const [text = "", from = "", to = ""] = texts.value;
    return ok(stringValue(replaceAll(text, from, to)));
  });
  registry.register("str.split", (args) => {
    const [value, separator] = args;
    if (args.length < 1 || args.length > 2 || value === undefined) {
      return fail("str.split expects one or two arguments");
    }
    const text = stringValueOf(value, "str.split");
    if (!text.ok) {
      return text;
    }
    if (separator === undefined || separator.type === "null") {
      return ok(arrayValue(splitWhitespace(text.value).map(stringValue)));
    }
    if (separator.type !== "string") {
      return fail("str.split separator must be text or null");
    }
    if (separator.value.length === 0) {
      return fail("str.split separator must not be empty");
    }
    return ok(arrayValue(text.value.split(separator.value).map(stringValue)));
  });
  registry.register("str.join", (args) => {
    const [separator, values] = args;
    if (args.length !== 2 || separator === undefined || values === undefined) {
      return fail("str.join expects a separator and an array");
    }
    const glue = stringValueOf(separator, "str.join");
    if (!glue.ok) {
      return glue;
    }
    if (values.type !== "array") {
      return fail("str.join expects an array of strings");
    }
    const texts = stringValues(values.items, "str.join");
    return texts.ok ? ok(stringValue(texts.value.join(glue.value))) : texts;
  });
  registry.register("str.startswith", (args) =>
    twoStrings("str.startswith", args, (text, part) =>
      booleanValue(text.startsWith(part))
    )
  );
  registry.register("str.endswith", (args) =>
    twoStrings("str.endswith", args, (text, part) =>
      booleanValue(text.endsWith(part))
    )
  );
  registry.register("str.contains", (args) =>
    twoStrings("str.contains", args, (text, part) =>
      booleanValue(text.includes(part))
    )
  );
  registry.register("str.find", (args) =>
    twoStrings("str.find", args, (text, part) => {
      const index = text.indexOf(part);
      return {
        type: "number",
        value: index < 0 ? -1 : codePointCount(text.slice(0, index)),
      };
    })
  );
  registry.register("str.len", (args) =>
    stringArgument("str.len", args, (text) => ({
      type: "number",
      value: codePointCount(text),
    }))
  );
  registry.register("str.is_empty", (args) =>
    stringArgument("str.is_empty", args, (text) =>
      booleanValue(text.length === 0)
    )
  );
}

/** Rust `string.rs` `string_value`: `<name> expects string arguments`. */
function stringValueOf(value: Value, name: string): ValueResult<string> {
  return value.type === "string"
    ? ok(value.value)
    : fail(`${name} expects string arguments`);
}

function stringValues(
  values: readonly Value[],
  name: string
): ValueResult<string[]> {
  const texts: string[] = [];
  for (const value of values) {
    const text = stringValueOf(value, name);
    if (!text.ok) {
      return text;
    }
    texts.push(text.value);
  }
  return ok(texts);
}

/** Rust `string.rs` `string_argument`: exactly one string argument. */
function stringArgument(
  name: string,
  args: readonly Value[],
  read: (text: string) => Value
): ValueResult<Value> {
  const [value] = args;
  if (args.length !== 1 || value === undefined) {
    return fail(`${name} expects one argument`);
  }
  const text = stringValueOf(value, name);
  return text.ok ? ok(read(text.value)) : text;
}

function mapString(
  name: string,
  args: readonly Value[],
  map: (text: string) => string
): ValueResult<Value> {
  return stringArgument(name, args, (text) => stringValue(map(text)));
}

function twoStrings(
  name: string,
  args: readonly Value[],
  read: (text: string, part: string) => Value
): ValueResult<Value> {
  const [first, second] = args;
  if (args.length !== 2 || first === undefined || second === undefined) {
    return fail(`${name} expects two arguments`);
  }
  const text = stringValueOf(first, name);
  if (!text.ok) {
    return text;
  }
  const part = stringValueOf(second, name);
  return part.ok ? ok(read(text.value, part.value)) : part;
}

/** Number of Unicode code points (Rust `chars().count()`). */
export function codePointCount(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index += 1;
      }
    }
    count += 1;
  }
  return count;
}

/** First character upper-cased, the rest lower-cased, one character at a time. */
function capitalize(text: string): string {
  let result = "";
  let first = true;
  for (const char of text) {
    result += first ? char.toUpperCase() : char.toLowerCase();
    first = false;
  }
  return result;
}

/**
 * Rust `str::replace`: every non-overlapping match, left to right. An empty
 * pattern matches at every character boundary.
 */
function replaceAll(text: string, from: string, to: string): string {
  if (from.length > 0) {
    return text.split(from).join(to);
  }
  let result = to;
  for (const char of text) {
    result += char + to;
  }
  return result;
}

/** Rust `str::split_whitespace`: no empty parts. */
function splitWhitespace(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (const char of text) {
    if (isRustWhitespace(char.codePointAt(0) ?? 0)) {
      if (current.length > 0) {
        parts.push(current);
        current = "";
      }
    } else {
      current += char;
    }
  }
  if (current.length > 0) {
    parts.push(current);
  }
  return parts;
}

function strip(
  name: string,
  args: readonly Value[],
  side: StripSide
): ValueResult<Value> {
  const [value, characters] = args;
  if (args.length < 1 || args.length > 2 || value === undefined) {
    return fail(`${name} expects one or two arguments`);
  }
  const text = stringValueOf(value, name);
  if (!text.ok) {
    return text;
  }
  let matches: (char: string) => boolean;
  if (characters === undefined || characters.type === "null") {
    matches = (char) => isRustWhitespace(char.codePointAt(0) ?? 0);
  } else if (characters.type === "string") {
    const set = new Set(Array.from(characters.value));
    matches = (char) => set.has(char);
  } else {
    return fail(`${name} characters must be text or null`);
  }
  const chars = Array.from(text.value);
  let start = 0;
  let end = chars.length;
  if (side !== "end") {
    while (start < end && matches(chars[start] ?? "")) {
      start += 1;
    }
  }
  if (side !== "start") {
    while (end > start && matches(chars[end - 1] ?? "")) {
      end -= 1;
    }
  }
  return ok(stringValue(chars.slice(start, end).join("")));
}
