import type { MappingDocument, MappingRule } from "../types/catalog";
import type { JsonValue } from "../types/json";
import type { SymbolMetadataResolver } from "../types/symbol";
import {
  capturedMatches,
  emptyWildcardMatches,
  instantiateTarget,
  targetArrayPrefix,
  wildcardCount,
  writeConcrete,
} from "./captured-paths";
import { isProgram, parseProgram, type ProgramStatement } from "./program";

export type MappingContext = {
  input: JsonValue;
  provider_code: string;
  state: JsonValue;
  /**
   * The provider requests of the subscription's before-lifecycle operations, in sequence order,
   * as sent. Match conditions read them as `$.context.lifecycle`; output mappings do not.
   */
  lifecycle?: JsonValue[];
  /** Symbol metadata for symbol functions such as symbol.contract_to_quantity. */
  symbolMetadata?: SymbolMetadataResolver;
};

/** What the caller supplies to mappings; functions that need missing data are unsupported. */
export type MappingSupport = Pick<MappingContext, "symbolMetadata">;

type Variables = ReadonlyMap<string, JsonValue>;

const NO_VARIABLES: Variables = new Map();

const SUPPORTED_FUNCTIONS = new Set([
  "datetime.now",
  "datetime.to_timestamp",
  "decimal.from",
  "math.abs",
  "math.round",
  "math.to_decimal",
  "math.to_integer",
  "number.from",
  "str.concat",
  "str.contains",
  "str.lower_ascii",
  "str.to_text",
  "str.upper",
  "symbol.contract_to_quantity",
  "symbol.key",
  "symbol.exchange_symbol",
]);

const SYMBOL_METADATA_FUNCTIONS = new Set(["symbol.contract_to_quantity"]);

export function assertMappingSupported(
  document: MappingDocument,
  support: MappingSupport = {}
): void {
  if (document.context?.length) {
    throw new Error(
      "Catalog mappings with context requests are not supported by this client version"
    );
  }
  for (const rule of document.rules) {
    if (rule.operation === undefined) continue;
    if (isProgram(rule.operation))
      assertProgramSupported(parseProgram(rule.operation), support);
    else assertExpressionFunctionsSupported(rule.operation, support);
  }
}

export function assertConditionSupported(
  condition: string,
  support: MappingSupport = {}
): void {
  assertExpressionFunctionsSupported(condition, support);
}

export function matchesCondition(
  condition: string,
  source: JsonValue,
  context: MappingContext
): boolean {
  return evaluateCondition(condition, source, context, NO_VARIABLES);
}

export function applyMapping<Output = JsonValue>(
  document: MappingDocument | null | undefined,
  source: JsonValue,
  context: MappingContext
): Output {
  if (!document || document.rules.length === 0) return source as Output;
  assertMappingSupported(document, context);

  let result: JsonValue = {};
  for (const rule of document.rules) {
    const hasSource = typeof rule.source === "string";
    const hasValue = Object.hasOwn(rule, "value");
    if (hasSource === hasValue) {
      throw new Error(
        "Each catalog mapping rule must have exactly one of source or value"
      );
    }

    const sourcePath = rule.source ?? "";
    if (hasSource && wildcardCount(parsePath(sourcePath)) > 1) {
      result = applyCapturedRule(result, rule, sourcePath, source, context);
      continue;
    }
    const values = hasSource
      ? resolvePathValues(source, sourcePath, context)
      : [rule.value ?? null];
    const targetHasWildcard = rule.target.includes("*");
    const sourceHasWildcard = hasSource && sourcePath.includes("*");

    if (values.length === 0) {
      if (sourceHasWildcard && targetHasWildcard)
        result = setTarget(result, rule.target, []);
      continue;
    }

    const operation = rule.operation;
    const mappedValues =
      operation === undefined
        ? values
        : values.map((value) => evaluateOperation(operation, value, context));
    const firstValue = mappedValues[0] ?? null;
    const targetValue =
      targetHasWildcard && !sourceHasWildcard && Array.isArray(firstValue)
        ? firstValue
        : targetHasWildcard || sourceHasWildcard
          ? mappedValues
          : firstValue;
    result = setTarget(result, rule.target, targetValue);
  }
  return result as Output;
}

/** Applies a rule whose source has nested wildcards, following the capture semantics. */
function applyCapturedRule(
  result: JsonValue,
  rule: MappingRule,
  sourcePath: string,
  source: JsonValue,
  context: MappingContext
): JsonValue {
  const { root, parts } = sourceRoot(source, parsePath(sourcePath), context);
  const target = parsePath(rule.target);
  let output = cloneJson(result);
  for (const empty of emptyWildcardMatches(root, parts)) {
    const prefix = targetArrayPrefix(
      target,
      empty.wildcardIndex,
      empty.captures,
      rule.target
    );
    output = writeConcrete(output, prefix, [], rule.target);
  }
  const operation = rule.operation;
  for (const match of capturedMatches(root, parts)) {
    const value =
      operation === undefined
        ? cloneJson(match.value)
        : evaluateOperation(operation, match.value, context);
    output = writeConcrete(
      output,
      instantiateTarget(target, match.captures, rule.target),
      value,
      rule.target
    );
  }
  return output;
}

function resolvePathValues(
  source: JsonValue,
  path: string,
  context: MappingContext
): JsonValue[] {
  const { root, parts } = sourceRoot(source, parsePath(path), context);
  return resolvePathParts(root, parts, path);
}

function sourceRoot(
  source: JsonValue,
  parts: string[],
  context: MappingContext
): { root: JsonValue; parts: string[] } {
  const [first, ...remaining] = parts;
  if (first === "input") return { root: context.input, parts: remaining };
  if (first === "provider_code")
    return { root: context.provider_code, parts: remaining };
  if (first === "state") return { root: context.state, parts: remaining };
  return { root: source, parts };
}

function resolvePathParts(
  value: JsonValue,
  parts: string[],
  path: string
): JsonValue[] {
  const [part, ...remaining] = parts;
  if (part === undefined) return [value];
  if (part === "*") {
    if (!Array.isArray(value))
      throw new Error(`Catalog mapping source is not an array: ${path}`);
    return value.flatMap((item) => resolvePathParts(item, remaining, path));
  }

  let next: JsonValue | undefined;
  if (Array.isArray(value) && /^\d+$/.test(part)) next = value[Number(part)];
  else if (isRecord(value)) next = value[part];
  if (next === undefined)
    throw new Error(`Catalog mapping source is missing: ${path}`);
  return resolvePathParts(next, remaining, path);
}

function parsePath(path: string): string[] {
  let value = path.trim();
  if (value.startsWith("$.")) value = value.slice(2);
  if (value === "$" || value === "") return [];
  return value.startsWith("/")
    ? value
        .slice(1)
        .split("/")
        .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    : value.split(".").filter(Boolean);
}

function setTarget(root: JsonValue, path: string, value: JsonValue): JsonValue {
  return setPathValue(root, parsePath(path), value, path);
}

function setPathValue(
  root: JsonValue,
  parts: string[],
  value: JsonValue,
  fullPath: string
): JsonValue {
  const [part, ...remaining] = parts;
  if (part === undefined) return value;

  if (part === "*") {
    const values = Array.isArray(value) ? value : [value];
    const output: JsonValue[] = Array.isArray(root)
      ? (cloneJson(root) as JsonValue[])
      : [];
    values.forEach((item, index) => {
      const child = output[index] ?? createContainer(remaining);
      output[index] = setPathValue(child, remaining, item, fullPath);
    });
    return output;
  }

  if (Array.isArray(root)) {
    if (!/^\d+$/.test(part))
      throw new Error(`Invalid array mapping target: ${fullPath}`);
    const output = cloneJson(root) as JsonValue[];
    const index = Number(part);
    const child =
      remaining.length === 0
        ? value
        : setPathValue(
            output[index] ?? createContainer(remaining),
            remaining,
            value,
            fullPath
          );
    output[index] = child;
    return output;
  }

  const output: Record<string, JsonValue> = isRecord(root)
    ? (cloneJson(root) as Record<string, JsonValue>)
    : {};
  output[part] =
    remaining.length === 0
      ? value
      : setPathValue(
          output[part] ?? createContainer(remaining),
          remaining,
          value,
          fullPath
        );
  return output;
}

function createContainer(
  parts: string[]
): JsonValue[] | Record<string, JsonValue> {
  return parts[0] === "*" || /^\d+$/.test(parts[0] ?? "") ? [] : {};
}

function evaluateOperation(
  expression: string,
  current: JsonValue,
  context: MappingContext
): JsonValue {
  const trimmed = expression.trim();
  if (isProgram(trimmed))
    return runProgram(parseProgram(trimmed), current, context);
  return evaluateValue(
    trimmed.startsWith("return ") ? trimmed.slice(7) : trimmed,
    current,
    context,
    NO_VARIABLES
  );
}

function runProgram(
  statements: ProgramStatement[],
  current: JsonValue,
  context: MappingContext
): JsonValue {
  const returned = runStatements(statements, current, context, new Map());
  return returned === null ? null : returned.value;
}

function runStatements(
  statements: ProgramStatement[],
  current: JsonValue,
  context: MappingContext,
  variables: Map<string, JsonValue>
): { value: JsonValue } | null {
  for (const statement of statements) {
    switch (statement.kind) {
      case "const":
        variables.set(
          statement.name,
          evaluateValue(statement.expression, current, context, variables)
        );
        break;
      case "return":
        return {
          value:
            statement.expression === null
              ? null
              : evaluateValue(
                  statement.expression,
                  current,
                  context,
                  variables
                ),
        };
      case "if": {
        const branch = evaluateCondition(
          statement.condition,
          current,
          context,
          variables
        )
          ? statement.whenTrue
          : statement.whenFalse;
        const returned = runStatements(branch, current, context, variables);
        if (returned !== null) return returned;
        break;
      }
    }
  }
  return null;
}

function evaluateCondition(
  expression: string,
  current: JsonValue,
  context: MappingContext,
  variables: Variables
): boolean {
  const value = stripOuterParentheses(expression.trim());
  const orParts = splitTopLevel(value, "||");
  if (orParts.length > 1)
    return orParts.some((part) =>
      evaluateCondition(part, current, context, variables)
    );
  const andParts = splitTopLevel(value, "&&");
  if (andParts.length > 1)
    return andParts.every((part) =>
      evaluateCondition(part, current, context, variables)
    );
  if (value.startsWith("not "))
    return !evaluateCondition(value.slice(4), current, context, variables);

  const comparison = findComparison(value);
  if (!comparison)
    return Boolean(evaluateValue(value, current, context, variables));
  const left = evaluateConditionOperand(
    value.slice(0, comparison.index),
    current,
    context,
    variables
  );
  const right = evaluateConditionOperand(
    value.slice(comparison.index + comparison.operator.length),
    current,
    context,
    variables
  );
  if (comparison.operator === "==")
    return JSON.stringify(left) === JSON.stringify(right);
  if (comparison.operator === "!=")
    return JSON.stringify(left) !== JSON.stringify(right);
  const leftNumber = numericValue(left);
  const rightNumber = numericValue(right);
  switch (comparison.operator) {
    case ">":
      return leftNumber > rightNumber;
    case ">=":
      return leftNumber >= rightNumber;
    case "<":
      return leftNumber < rightNumber;
    case "<=":
      return leftNumber <= rightNumber;
    default:
      throw new Error(
        `Catalog comparison is not supported: ${comparison.operator}`
      );
  }
}

function evaluateConditionOperand(
  expression: string,
  current: JsonValue,
  context: MappingContext,
  variables: Variables
): JsonValue {
  try {
    return evaluateValue(expression, current, context, variables);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Catalog mapping source is missing:")
    )
      return null;
    throw error;
  }
}

function evaluateValue(
  expression: string,
  current: JsonValue,
  context: MappingContext,
  variables: Variables
): JsonValue {
  const value = stripOuterParentheses(expression.trim());
  if (value.startsWith("return "))
    return evaluateValue(value.slice(7), current, context, variables);
  const conditional = splitConditional(value);
  if (conditional) {
    return evaluateCondition(conditional.condition, current, context, variables)
      ? evaluateValue(conditional.whenTrue, current, context, variables)
      : evaluateValue(conditional.whenFalse, current, context, variables);
  }
  const arithmetic = splitArithmetic(value);
  if (arithmetic) {
    return applyArithmetic(
      arithmetic.operator,
      evaluateValue(arithmetic.left, current, context, variables),
      evaluateValue(arithmetic.right, current, context, variables)
    );
  }
  if (value === "$" || value.startsWith("$."))
    return resolveExpressionPath(value, current, context);
  if (value === "null") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))
    return Number(value);
  if (value.startsWith('"') && value.endsWith('"')) {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "string")
      throw new Error("Catalog mapping string literal is invalid");
    return parsed;
  }
  const variable = variables.get(value);
  if (variable !== undefined) return variable;

  const call = parseFunctionCall(value);
  if (!call)
    throw new Error(
      `Catalog mapping expression is not supported: ${expression}`
    );
  assertSupportedFunction(call.name);
  const args = call.arguments.map((argument) =>
    evaluateValue(argument, current, context, variables)
  );
  return callFunction(call.name, args, context);
}

function resolveExpressionPath(
  path: string,
  source: JsonValue,
  context: MappingContext
): JsonValue {
  if (path === "$") return source;
  if (path.startsWith("$.context.")) {
    const contextValue: JsonValue = {
      input: context.input,
      provider_code: context.provider_code,
      state: context.state,
      ...(context.lifecycle === undefined
        ? {}
        : { lifecycle: context.lifecycle }),
    };
    const values = resolvePathValues(
      contextValue,
      path.slice("$.context.".length),
      context
    );
    return values.length === 1 ? (values[0] ?? null) : values;
  }
  const values = resolvePathValues(source, path, context);
  return values.length === 1 ? (values[0] ?? null) : values;
}

function callFunction(
  name: string,
  args: JsonValue[],
  context: MappingContext
): JsonValue {
  switch (name) {
    case "datetime.now":
      return Date.now();
    case "datetime.to_timestamp":
      return datetimeToTimestamp(args);
    case "decimal.from":
      return numericValue(requireArgument(args, 0, name));
    case "math.abs":
      return Math.abs(numericValue(requireArgument(args, 0, name)));
    case "math.round":
      return Math.round(numericValue(requireArgument(args, 0, name)));
    case "math.to_decimal":
    case "number.from":
      return numericValue(requireArgument(args, 0, name));
    case "math.to_integer":
      return Math.trunc(numericValue(requireArgument(args, 0, name)));
    case "str.concat":
      return args.map(stringValue).join("");
    case "str.contains": {
      if (args.length !== 2)
        throw new Error("str.contains expects two arguments");
      const [value, needle] = args.map(stringValue);
      return (
        value !== undefined && needle !== undefined && value.includes(needle)
      );
    }
    case "str.lower_ascii":
      return stringValue(requireArgument(args, 0, name)).replace(
        /[A-Z]/g,
        (char) => char.toLowerCase()
      );
    case "str.to_text":
      return scalarText(requireArgument(args, 0, name));
    case "str.upper":
      return stringValue(requireArgument(args, 0, name)).toUpperCase();
    case "symbol.key": {
      if (args.length !== 3)
        throw new Error("symbol.key expects three arguments");
      const [provider, symbol, instrumentType] = args.map(stringValue);
      if (!provider || !symbol || !instrumentType) {
        throw new Error("symbol.key arguments must not be empty");
      }
      if (
        [provider, symbol, instrumentType].some((part) => part.includes("#"))
      ) {
        throw new Error("symbol.key arguments must not contain `#`");
      }
      return `${asciiLower(provider)}#${asciiLower(symbol)}#${asciiLower(instrumentType)}`;
    }
    case "symbol.exchange_symbol": {
      const parts = stringValue(requireArgument(args, 0, name)).split("#");
      if (parts.length !== 3 || !parts[1])
        throw new Error("Catalog symbol key is invalid");
      return parts[1];
    }
    case "symbol.contract_to_quantity":
      return contractToQuantity(args, context);
    default:
      throw new Error(`Catalog mapping function is not supported: ${name}`);
  }
}

/** Contracts times the symbol's contract size; fails when the size is missing or not positive. */
function contractToQuantity(
  args: JsonValue[],
  context: MappingContext
): number {
  const name = "symbol.contract_to_quantity";
  if (args.length !== 2)
    throw new Error(`${name} expects a numeric value and a symbol key`);
  const [contracts, symbolKey] = args;
  if (typeof contracts !== "number" || !Number.isFinite(contracts)) {
    throw new Error(`${name} expected a number or decimal`);
  }
  if (typeof symbolKey !== "string")
    throw new Error(`${name} symbol key must be a string`);
  if (symbolKey === "") throw new Error(`${name} symbol key must not be empty`);
  if (context.symbolMetadata === undefined) {
    throw new Error(`${name} requires symbol metadata in the function context`);
  }
  const metadata = context.symbolMetadata(symbolKey);
  if (metadata === undefined)
    throw new Error(`${name} could not find symbol metadata for ${symbolKey}`);
  const size = positiveNumber(metadata.contract_size);
  if (size === null)
    throw new Error(`${name} has no positive contract size for ${symbolKey}`);
  const quantity = contracts * size;
  if (!Number.isFinite(quantity))
    throw new Error(`${name} result is outside the supported range`);
  return quantity;
}

function positiveNumber(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}

function applyArithmetic(
  operator: ArithmeticOperator,
  left: JsonValue,
  right: JsonValue
): number {
  if (
    typeof left !== "number" ||
    typeof right !== "number" ||
    !Number.isFinite(left) ||
    !Number.isFinite(right)
  ) {
    throw new Error("Catalog mapping arithmetic requires numbers");
  }
  if (operator === "/" && right === 0)
    throw new Error("Catalog mapping division by zero");
  const result =
    operator === "+"
      ? left + right
      : operator === "-"
        ? left - right
        : operator === "*"
          ? left * right
          : left / right;
  if (!Number.isFinite(result))
    throw new Error(
      "Catalog mapping arithmetic result is outside the supported range"
    );
  return result;
}

function datetimeToTimestamp(args: JsonValue[]): string {
  if (args.length < 1 || args.length > 2) {
    throw new Error("datetime.to_timestamp expects one or two arguments");
  }
  const input = requireArgument(args, 0, "datetime.to_timestamp");
  let date: Date;
  if (typeof input === "number") {
    date = new Date(input);
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    const numericTimestamp = Number(trimmed);
    date =
      trimmed !== "" && Number.isFinite(numericTimestamp)
        ? new Date(numericTimestamp)
        : new Date(trimmed);
  } else {
    throw new Error("datetime.to_timestamp expects a datetime or timestamp");
  }
  if (!Number.isFinite(date.getTime())) {
    throw new Error(
      "datetime.to_timestamp timestamp is outside the supported range"
    );
  }

  const format = args[1];
  if (
    format === undefined ||
    format === null ||
    format === "" ||
    format === "rfc3339_millis"
  ) {
    return date.toISOString();
  }
  if (format === "rfc3339") return date.toISOString().replace(/\.000Z$/, "Z");
  if (format === "%s") return String(Math.floor(date.getTime() / 1_000));
  throw new Error(
    `datetime.to_timestamp format is not supported: ${String(format)}`
  );
}

function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (character) => character.toLowerCase());
}

type ArithmeticOperator = "+" | "-" | "*" | "/";

/**
 * Splits at the last top-level binary arithmetic operator: `+` / `-` before `*` / `/`, so
 * both levels are left-associative. An operator is binary when it follows an operand (a
 * path, number, string or closing bracket); a `-` directly inside a path token belongs to
 * the path (`$.a-b` is one path). Expressions with a top-level comparison or logical
 * operator are left to the condition evaluator.
 */
function splitArithmetic(
  value: string
): { left: string; operator: ArithmeticOperator; right: string } | null {
  const additive: { index: number; operator: ArithmeticOperator }[] = [];
  const multiplicative: { index: number; operator: ArithmeticOperator }[] = [];
  let depth = 0;
  let operand = false;
  let index = 0;
  while (index < value.length) {
    const char = value[index] ?? "";
    if (char === '"' || char === "'") {
      index = stringLiteralEnd(value, index);
      operand = true;
      continue;
    }
    if (char === "$" || /[A-Za-z_]/.test(char)) {
      const word = /^[A-Za-z0-9_\-.$]+/.exec(value.slice(index))?.[0] ?? char;
      index += word.length;
      if (depth === 0 && ["and", "or", "not", "if", "else"].includes(word))
        return null;
      operand = true;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      index += (
        /^[0-9.]+(?:[eE][+-]?[0-9]*)?/.exec(value.slice(index))?.[0] ?? char
      ).length;
      operand = true;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") {
      depth += 1;
      operand = false;
    } else if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      operand = true;
    } else if (char === "+" || char === "-" || char === "*" || char === "/") {
      if (depth === 0 && operand) {
        (char === "+" || char === "-" ? additive : multiplicative).push({
          index,
          operator: char,
        });
      }
      operand = false;
    } else if (!/\s/.test(char)) {
      if (depth === 0 && /[=!<>&|]/.test(char)) return null;
      operand = false;
    }
    index += 1;
  }
  const split = additive.at(-1) ?? multiplicative.at(-1);
  if (split === undefined) return null;
  return {
    left: value.slice(0, split.index).trim(),
    operator: split.operator,
    right: value.slice(split.index + 1).trim(),
  };
}

function stringLiteralEnd(value: string, start: number): number {
  const quote = value[start];
  let escaped = false;
  for (let index = start + 1; index < value.length; index += 1) {
    const char = value[index];
    if (escaped) escaped = false;
    else if (char === "\\") escaped = true;
    else if (char === quote) return index + 1;
  }
  return value.length;
}

function parseFunctionCall(
  value: string
): { name: string; arguments: string[] } | null {
  const open = value.indexOf("(");
  if (open <= 0 || !value.endsWith(")")) return null;
  const name = value.slice(0, open).trim();
  if (
    !/^[A-Za-z_][\w.]*$/.test(name) ||
    matchingCloseParen(value, open) !== value.length - 1
  )
    return null;
  const body = value.slice(open + 1, -1).trim();
  return { name, arguments: body === "" ? [] : splitTopLevel(body, ",") };
}

function splitConditional(value: string): {
  whenTrue: string;
  condition: string;
  whenFalse: string;
} | null {
  const ifIndex = findTopLevel(value, " if ");
  if (ifIndex <= 0) return null;
  const elseIndex = findTopLevel(value, " else ", ifIndex + 4);
  if (elseIndex < 0) return null;
  return {
    whenTrue: value.slice(0, ifIndex).trim(),
    condition: value.slice(ifIndex + 4, elseIndex).trim(),
    whenFalse: value.slice(elseIndex + 6).trim(),
  };
}

function splitTopLevel(value: string, delimiter: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0 && value.startsWith(delimiter, index)) {
      parts.push(value.slice(start, index).trim());
      start = index + delimiter.length;
      index += delimiter.length - 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function findTopLevel(value: string, token: string, startAt = 0): number {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let index = 0; index <= value.length - token.length; index += 1) {
    const char = value[index];
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0 && index >= startAt && value.startsWith(token, index))
      return index;
  }
  return -1;
}

function findComparison(
  value: string
): { index: number; operator: string } | null {
  for (const operator of ["==", "!=", ">=", "<=", ">", "<"]) {
    const index = findTopLevel(value, operator);
    if (index >= 0) return { index, operator };
  }
  return null;
}

function matchingCloseParen(value: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let index = openIndex; index < value.length; index += 1) {
    const char = value[index];
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth === 0) return index;
  }
  return -1;
}

function stripOuterParentheses(value: string): string {
  let result = value;
  while (
    result.startsWith("(") &&
    matchingCloseParen(result, 0) === result.length - 1
  ) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

function assertExpressionFunctionsSupported(
  expression: string,
  support: MappingSupport
): void {
  const names = [...expression.matchAll(/([A-Za-z_][\w.]*)\s*\(/g)].map(
    (match) => match[1]
  );
  for (const name of names) {
    if (name === undefined || name === "not") continue;
    assertSupportedFunction(name);
    if (
      SYMBOL_METADATA_FUNCTIONS.has(name) &&
      support.symbolMetadata === undefined
    ) {
      throw new Error(
        `Catalog mapping function requires symbol metadata: ${name}`
      );
    }
  }
}

function assertProgramSupported(
  statements: ProgramStatement[],
  support: MappingSupport
): void {
  for (const statement of statements) {
    switch (statement.kind) {
      case "const":
        assertExpressionFunctionsSupported(statement.expression, support);
        break;
      case "return":
        if (statement.expression !== null)
          assertExpressionFunctionsSupported(statement.expression, support);
        break;
      case "if":
        assertExpressionFunctionsSupported(statement.condition, support);
        assertProgramSupported(statement.whenTrue, support);
        assertProgramSupported(statement.whenFalse, support);
        break;
    }
  }
}

function assertSupportedFunction(name: string): void {
  if (!SUPPORTED_FUNCTIONS.has(name)) {
    throw new Error(`Catalog mapping function is not supported: ${name}`);
  }
}

function requireArgument(
  args: JsonValue[],
  index: number,
  name: string
): JsonValue {
  const value = args[index];
  if (value === undefined) throw new Error(`${name} is missing an argument`);
  return value;
}

function numericValue(value: JsonValue): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error("Catalog mapping value cannot be converted to a number");
}

function stringValue(value: JsonValue): string {
  if (typeof value !== "string")
    throw new Error("Catalog mapping value must be a string");
  return value;
}

function scalarText(value: JsonValue): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  throw new Error("Catalog mapping value cannot be converted to text");
}

function cloneJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(cloneJson);
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, cloneJson(child)])
    );
  return value;
}

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
