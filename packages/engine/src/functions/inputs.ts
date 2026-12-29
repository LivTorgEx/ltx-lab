/**
 * Program inputs (Rust `quantflow/src/declarations.rs`, input part).
 *
 * Inputs are module-level `let`/`const` initializers:
 *
 *     let length = input.number("length", 14, title="Length", min=1, max=500, step=1)
 *     let mode = input.string("mode", "close", options=["close", "wick"])
 *     let period = input("period", 14)   # kind of the default value
 *
 * - `inputDeclarations(program)` reads and validates them without running the
 *   program, with the live rules and messages.
 * - `registerInputFunctions` registers `input`, `input.number`,
 *   `input.decimal`, `input.bool` and `input.string`. Each returns the host
 *   value for its name, or the declared default, converted to its kind.
 *   Browser runs pass no values, so programs always see their defaults, as
 *   live bots do.
 */
import { NAMED_ARGUMENTS_TYPE } from "../syntax/ast";
import { trimRust } from "../syntax/text";
import { compileError, engineFail, engineOk } from "../runtime/errors";
import { assertNever } from "../assertNever";
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import {
  NULL_VALUE,
  booleanValue,
  decimalValue,
  stringValue,
  typeName,
} from "../value/value";
import { parseDecimalText, rustDebugString } from "./arguments";
import type { EngineResult } from "../runtime/errors";
import type { FunctionRegistry } from "../runtime/registry";
import type {
  Expression,
  Program,
  Statement,
  StructLiteralField,
} from "../syntax/ast";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

/** `input` infers its kind from the default; a null default stays open. */
export type InputKind = "inferred" | "number" | "decimal" | "bool" | "string";

const INPUT_FUNCTIONS: ReadonlyArray<readonly [string, InputKind]> = [
  ["input", "inferred"],
  ["input.number", "number"],
  ["input.decimal", "decimal"],
  ["input.bool", "bool"],
  ["input.string", "string"],
];

/** The input kind declared by a function name, or null. */
export function inputKindForFunction(name: string): InputKind | null {
  for (const [functionName, kind] of INPUT_FUNCTIONS) {
    if (functionName === name) {
      return kind;
    }
  }
  return null;
}

type InputText = {
  readonly title: string | null;
  readonly description: string | null;
};

/** The schema of an input: its type, labels, options and range. */
export type InputSchema =
  | (InputText & {
      readonly type: "number";
      readonly options: readonly number[];
      readonly minimum: number | null;
      readonly maximum: number | null;
      readonly step: number | null;
    })
  | (InputText & {
      readonly type: "decimal";
      readonly options: readonly Decimal[];
      readonly minimum: Decimal | null;
      readonly maximum: Decimal | null;
      readonly step: Decimal | null;
    })
  | (InputText & { readonly type: "boolean" })
  | (InputText & {
      readonly type: "string";
      readonly options: readonly string[];
    })
  /** Plain `input` with a null default: null or any scalar kind. */
  | (InputText & { readonly type: "any" });

/** One `let name = input...(...)` declaration, in source order. */
export type InputDeclaration = {
  /** The input name (first argument). */
  readonly name: string;
  /** The module variable that receives the value. */
  readonly variableName: string;
  readonly kind: InputKind;
  readonly defaultValue: Value;
  readonly schema: InputSchema;
};

const NESTED_INPUT_ERROR =
  "input(...) must initialize a module-level let or const";

/** Reads the input declarations of a program (Rust `input_declarations`). */
export function inputDeclarations(
  program: Program
): EngineResult<readonly InputDeclaration[]> {
  const declarations: InputDeclaration[] = [];
  const names = new Set<string>();
  for (const statement of program.statements) {
    const call = inputCall(statement);
    if (call === null) {
      if (statementCallsInput(statement)) {
        return engineFail(compileError(NESTED_INPUT_ERROR));
      }
      continue;
    }
    if (call.args.some(expressionCallsInput)) {
      return engineFail(compileError(NESTED_INPUT_ERROR));
    }
    const declaration = inputDeclaration(
      call.kind,
      call.variableName,
      call.args
    );
    if (!declaration.ok) {
      return engineFail(compileError(declaration.message));
    }
    if (names.has(declaration.value.name)) {
      return engineFail(
        compileError(
          `input name \`${declaration.value.name}\` is declared more than once`
        )
      );
    }
    names.add(declaration.value.name);
    declarations.push(declaration.value);
  }
  for (const definition of program.functions) {
    if (definition.body.some(statementCallsInput)) {
      return engineFail(
        compileError(
          "input(...) may only initialize a module-level let or const"
        )
      );
    }
  }
  return engineOk(declarations);
}

type InputCall = {
  readonly kind: InputKind;
  readonly variableName: string;
  readonly args: readonly Expression[];
};

/** `let`/`const` whose whole initializer is an input call. */
function inputCall(statement: Statement): InputCall | null {
  if (statement.kind !== "declare" || statement.value.kind !== "call") {
    return null;
  }
  const kind = inputKindForFunction(statement.value.function);
  return kind === null
    ? null
    : { kind, variableName: statement.name, args: statement.value.arguments };
}

/**
 * Registers the input functions. `values` are host overrides by input name;
 * browser runs leave them empty so every input is its declared default.
 */
export function registerInputFunctions(
  registry: FunctionRegistry,
  values: ReadonlyMap<string, Value> = new Map()
): void {
  for (const [name, kind] of INPUT_FUNCTIONS) {
    registry.register(name, (args) => {
      const [nameArgument, defaultValue] = args;
      if (
        (args.length !== 2 && args.length !== 3) ||
        nameArgument === undefined ||
        defaultValue === undefined
      ) {
        return fail("input expects a name and default value");
      }
      if (nameArgument.type !== "string") {
        return fail("input name must be a string");
      }
      const inputName = nameArgument.value;
      const coerced = coerceInput(kind, values.get(inputName) ?? defaultValue);
      return coerced.ok
        ? coerced
        : fail(`input \`${inputName}\` must be a ${coerced.message}`);
    });
  }
}

function inputDeclaration(
  declaredKind: InputKind,
  variableName: string,
  args: readonly Expression[]
): ValueResult<InputDeclaration> {
  const last = args[args.length - 1];
  const hasNamed =
    last !== undefined &&
    last.kind === "struct" &&
    last.typeName === NAMED_ARGUMENTS_TYPE;
  const named: readonly StructLiteralField[] =
    hasNamed && last.kind === "struct" ? last.fields : [];
  const positional = hasNamed ? args.slice(0, -1) : args;
  const [nameExpression, defaultExpression] = positional;
  if (
    positional.length !== 2 ||
    nameExpression === undefined ||
    defaultExpression === undefined
  ) {
    return fail(
      `input for \`${variableName}\` expects a name and a default value`
    );
  }
  if (
    nameExpression.kind !== "literal" ||
    nameExpression.literal.kind !== "string"
  ) {
    return fail(`input name for \`${variableName}\` must be a string literal`);
  }
  const name = nameExpression.literal.value;
  if (trimRust(name).length === 0) {
    return fail(`input name for \`${variableName}\` must not be empty`);
  }
  const literalDefault = literalValue(defaultExpression);
  if (literalDefault === null) {
    return fail(`input default for \`${name}\` must be a literal`);
  }
  const kind = inferredKind(declaredKind, literalDefault);
  const defaultValue = typedValue(kind, name, literalDefault);
  if (!defaultValue.ok) {
    return defaultValue;
  }

  let title: string | null = null;
  let description: string | null = null;
  let options: Value[] = [];
  let minimum: Value | null = null;
  let maximum: Value | null = null;
  let step: Value | null = null;
  for (const { name: argument, value } of named) {
    switch (argument) {
      case "title":
      case "description": {
        if (value.kind !== "literal" || value.literal.kind !== "string") {
          return fail(`input \`${name}\` ${argument} must be a string literal`);
        }
        if (argument === "title") {
          title = value.literal.value;
        } else {
          description = value.literal.value;
        }
        break;
      }
      case "options": {
        if (kind === "inferred") {
          return fail(
            `input \`${name}\` has a null default, so options need input.number, input.decimal, or input.string`
          );
        }
        if (value.kind !== "array") {
          return fail(`input \`${name}\` options must be an array of literals`);
        }
        const typed: Value[] = [];
        for (const item of value.items) {
          const option = literalValue(item);
          if (option === null) {
            return fail(`input \`${name}\` options must be literals`);
          }
          const converted = typedValue(kind, name, option);
          if (!converted.ok) {
            return converted;
          }
          typed.push(converted.value);
        }
        options = typed;
        break;
      }
      case "min":
      case "max":
      case "step": {
        if (kind !== "number" && kind !== "decimal") {
          return fail(
            `input \`${name}\` is not numeric, so \`${argument}\` does not apply`
          );
        }
        const literal = literalValue(value);
        if (literal === null) {
          return fail(`input \`${name}\` ${argument} must be a literal`);
        }
        const bound = typedValue(kind, name, literal);
        if (!bound.ok) {
          return bound;
        }
        if (argument === "min") {
          minimum = bound.value;
        } else if (argument === "max") {
          maximum = bound.value;
        } else {
          step = bound.value;
        }
        break;
      }
      default:
        return fail(
          `input \`${name}\` has unknown argument \`${argument}\`; use title, description, options, min, max, or step`
        );
    }
  }

  const schema = inputSchema(kind, { title, description }, options, {
    minimum,
    maximum,
    step,
  });
  const definitionProblem = validateInputDefinition(schema);
  if (definitionProblem !== null) {
    return fail(`input \`${name}\` is invalid: ${definitionProblem}`);
  }
  const valueProblem = validateInputValue(schema, defaultValue.value);
  if (valueProblem !== null) {
    return fail(`input \`${name}\` default is invalid: ${valueProblem}`);
  }
  return ok({
    name,
    variableName,
    kind,
    defaultValue: defaultValue.value,
    schema,
  });
}

function inferredKind(kind: InputKind, value: Value): InputKind {
  if (kind !== "inferred") {
    return kind;
  }
  switch (value.type) {
    case "number":
      return "number";
    case "boolean":
      return "bool";
    case "string":
      return "string";
    default:
      return "inferred";
  }
}

function typedValue(
  kind: InputKind,
  name: string,
  value: Value
): ValueResult<Value> {
  const coerced = coerceInput(kind, value);
  return coerced.ok
    ? coerced
    : fail(`input \`${name}\` expects ${coerced.message} values`);
}

/**
 * Converts a value to the input kind (Rust `coerce_input`). The failure
 * message is the expected type name.
 */
function coerceInput(kind: InputKind, value: Value): ValueResult<Value> {
  switch (kind) {
    case "inferred":
      return ok(value);
    case "number":
      return value.type === "number" || value.type === "bigint"
        ? ok(value)
        : fail("number");
    case "decimal": {
      const decimal = decimalInput(value);
      return decimal === null ? fail("decimal") : ok(decimalValue(decimal));
    }
    case "bool":
      return value.type === "boolean" ? ok(value) : fail("boolean");
    case "string":
      return value.type === "string" ? ok(value) : fail("string");
    default:
      return assertNever(kind);
  }
}

function decimalInput(value: Value): Decimal | null {
  switch (value.type) {
    case "decimal":
      return value.value;
    case "number":
      return textDecimal(formatF64(value.value));
    case "bigint":
      return Decimal.fromBigInt(value.value);
    case "string":
      return textDecimal(value.value);
    default:
      return null;
  }
}

/** `from_str_exact`, then `from_scientific` (Rust `decimal_from_text`). */
function textDecimal(text: string): Decimal | null {
  const parsed = parseDecimalText(text);
  return parsed.ok ? parsed.value : null;
}

/** A literal, including a negated number literal such as `-1`. */
function literalValue(expression: Expression): Value | null {
  if (expression.kind === "literal") {
    const literal = expression.literal;
    switch (literal.kind) {
      case "null":
        return NULL_VALUE;
      case "boolean":
        return booleanValue(literal.value);
      case "number":
        return Number.isFinite(literal.value)
          ? { type: "number", value: literal.value }
          : null;
      case "string":
        return stringValue(literal.value);
      default:
        return assertNever(literal);
    }
  }
  if (
    expression.kind === "unary" &&
    expression.operator === "negate" &&
    expression.operand.kind === "literal" &&
    expression.operand.literal.kind === "number"
  ) {
    return { type: "number", value: -expression.operand.literal.value };
  }
  return null;
}

type RangeValues = {
  readonly minimum: Value | null;
  readonly maximum: Value | null;
  readonly step: Value | null;
};

function inputSchema(
  kind: InputKind,
  text: InputText,
  options: readonly Value[],
  range: RangeValues
): InputSchema {
  switch (kind) {
    case "inferred":
      return { type: "any", ...text };
    case "number":
      return {
        type: "number",
        ...text,
        options: options.flatMap((option) =>
          option.type === "number" ? [option.value] : []
        ),
        minimum: rangeNumber(range.minimum),
        maximum: rangeNumber(range.maximum),
        step: rangeNumber(range.step),
      };
    case "decimal":
      return {
        type: "decimal",
        ...text,
        options: options.flatMap((option) =>
          option.type === "decimal" ? [option.value] : []
        ),
        minimum: rangeDecimal(range.minimum),
        maximum: rangeDecimal(range.maximum),
        step: rangeDecimal(range.step),
      };
    case "bool":
      return { type: "boolean", ...text };
    case "string":
      return {
        type: "string",
        ...text,
        options: options.flatMap((option) =>
          option.type === "string" ? [option.value] : []
        ),
      };
    default:
      return assertNever(kind);
  }
}

function rangeNumber(value: Value | null): number | null {
  return value !== null && value.type === "number" ? value.value : null;
}

function rangeDecimal(value: Value | null): Decimal | null {
  return value !== null && value.type === "decimal" ? value.value : null;
}

/**
 * A number as a decimal through its shortest text (api_schema
 * `number_to_decimal`), so `0.1` stays `0.1`.
 */
function numberToDecimal(value: number): Decimal | null {
  return textDecimal(formatF64(value));
}

/** Rust `ApiSchema::validate_definition` for input schemas. */
export function validateInputDefinition(schema: InputSchema): string | null {
  switch (schema.type) {
    case "number": {
      const bounds: (Decimal | null)[] = [];
      for (const bound of [schema.minimum, schema.maximum, schema.step]) {
        if (bound === null) {
          bounds.push(null);
          continue;
        }
        const decimal = numberToDecimal(bound);
        if (decimal === null) {
          return `schema range value ${formatF64(bound)} is outside the decimal range`;
        }
        bounds.push(decimal);
      }
      const [minimum = null, maximum = null, step = null] = bounds;
      return rangeDefinitionProblem(minimum, maximum, step);
    }
    case "decimal":
      return rangeDefinitionProblem(
        schema.minimum,
        schema.maximum,
        schema.step
      );
    case "boolean":
    case "string":
    case "any":
      return null;
    default:
      return assertNever(schema);
  }
}

function rangeDefinitionProblem(
  minimum: Decimal | null,
  maximum: Decimal | null,
  step: Decimal | null
): string | null {
  if (minimum !== null && maximum !== null && minimum.cmp(maximum) > 0) {
    return "schema minimum must not be greater than maximum";
  }
  if (step !== null && !step.isPositive()) {
    return "schema multiple_of must be positive";
  }
  return null;
}

/**
 * Rust `ApiSchema::validate_value` at path `$` for input schemas; null when
 * the value is valid, otherwise the problem.
 */
export function validateInputValue(
  schema: InputSchema,
  value: Value
): string | null {
  if (value.type === "null") {
    return schema.type === "any" ? null : "$ cannot be null";
  }
  switch (schema.type) {
    case "any":
      return value.type === "number" ||
        value.type === "bigint" ||
        value.type === "boolean" ||
        value.type === "string" ||
        schemaDecimal(value) !== null
        ? null
        : "$ does not match any allowed schema variant";
    case "number": {
      if (value.type !== "number" && value.type !== "bigint") {
        return wrongType("number", value);
      }
      if (
        schema.options.length > 0 &&
        !(
          value.type === "number" &&
          schema.options.some((option) => option === value.value)
        )
      ) {
        return enumProblem(schema.options.map(formatF64), enumText(value));
      }
      return rangeProblem(
        value.type === "number"
          ? numberToDecimal(value.value)
          : Decimal.fromBigInt(value.value),
        decimalBound(schema.minimum),
        decimalBound(schema.maximum),
        decimalBound(schema.step),
        schema.minimum === null &&
          schema.maximum === null &&
          schema.step === null
      );
    }
    case "decimal": {
      const actual = schemaDecimal(value);
      if (actual === null) {
        return wrongType("decimal", value);
      }
      if (
        schema.options.length > 0 &&
        !schema.options.some((option) => option.equals(actual))
      ) {
        return enumProblem(
          schema.options.map((option) => option.toString()),
          enumText(value)
        );
      }
      return rangeProblem(
        actual,
        schema.minimum,
        schema.maximum,
        schema.step,
        schema.minimum === null &&
          schema.maximum === null &&
          schema.step === null
      );
    }
    case "boolean":
      return value.type === "boolean" ? null : wrongType("boolean", value);
    case "string": {
      if (value.type !== "string") {
        return wrongType("string", value);
      }
      if (schema.options.length > 0 && !schema.options.includes(value.value)) {
        return enumProblem(
          schema.options.map(rustDebugString),
          enumText(value)
        );
      }
      return null;
    }
    default:
      return assertNever(schema);
  }
}

function decimalBound(value: number | null): Decimal | null {
  return value === null ? null : numberToDecimal(value);
}

/** A decimal or decimal text (api_schema `decimal_from_value`). */
function schemaDecimal(value: Value): Decimal | null {
  switch (value.type) {
    case "decimal":
      return value.value;
    case "string":
      return textDecimal(value.value);
    default:
      return null;
  }
}

function wrongType(expected: string, value: Value): string {
  return `$ has the wrong type: expected ${expected}, got ${typeName(value)}`;
}

function enumProblem(allowed: readonly string[], actual: string): string {
  return `$ is not an approved enum value: expected one of [${allowed.join(", ")}], got ${actual}`;
}

/** api_schema `display_enum_value`. */
function enumText(value: Value): string {
  switch (value.type) {
    case "string":
      return rustDebugString(value.value);
    case "number":
      return formatF64(value.value);
    case "bigint":
      return value.value.toString();
    case "decimal":
      return value.value.toString();
    case "boolean":
      return value.value ? "true" : "false";
    case "null":
      return "null";
    case "array":
    case "object":
      return value.type;
    default:
      return assertNever(value);
  }
}

function rangeProblem(
  actual: Decimal | null,
  minimum: Decimal | null,
  maximum: Decimal | null,
  step: Decimal | null,
  unconstrained: boolean
): string | null {
  if (unconstrained) {
    return null;
  }
  if (actual === null) {
    return "$ cannot be compared with the schema range";
  }
  if (minimum !== null && actual.cmp(minimum) < 0) {
    return `$ is below the minimum ${minimum.toString()}`;
  }
  if (maximum !== null && actual.cmp(maximum) > 0) {
    return `$ is above the maximum ${maximum.toString()}`;
  }
  if (step !== null && step.isPositive()) {
    const remainder = actual.checkedRem(step);
    if (remainder !== null && !remainder.isZero()) {
      return `$ is not a multiple of ${step.toString()}`;
    }
  }
  return null;
}

/** Whether a statement calls an input function anywhere (ast `analysis`). */
function statementCallsInput(statement: Statement): boolean {
  switch (statement.kind) {
    case "declare":
    case "assign":
    case "return":
      return expressionCallsInput(statement.value);
    case "expression":
      return expressionCallsInput(statement.expression);
    case "if":
      return (
        expressionCallsInput(statement.condition) ||
        statement.thenBranch.some(statementCallsInput) ||
        (statement.elseBranch !== null &&
          statement.elseBranch.some(statementCallsInput))
      );
    case "for_each":
      return (
        expressionCallsInput(statement.iterable) ||
        statement.body.some(statementCallsInput)
      );
    default:
      return assertNever(statement);
  }
}

function expressionCallsInput(expression: Expression): boolean {
  switch (expression.kind) {
    case "call":
      return (
        inputKindForFunction(expression.function) !== null ||
        expression.arguments.some(expressionCallsInput)
      );
    case "struct":
      return expression.fields.some((field) =>
        expressionCallsInput(field.value)
      );
    case "array":
      return expression.items.some(expressionCallsInput);
    case "index":
      return (
        expressionCallsInput(expression.value) ||
        expressionCallsInput(expression.index)
      );
    case "member":
      return expressionCallsInput(expression.value);
    case "unary":
      return expressionCallsInput(expression.operand);
    case "binary":
      return (
        expressionCallsInput(expression.left) ||
        expressionCallsInput(expression.right)
      );
    case "conditional":
      return (
        expressionCallsInput(expression.valueIfTrue) ||
        expressionCallsInput(expression.condition) ||
        expressionCallsInput(expression.valueIfFalse)
      );
    case "literal":
    case "path":
      return false;
    default:
      return assertNever(expression);
  }
}
