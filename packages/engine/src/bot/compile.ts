/**
 * Bot program compilation (Rust `strategy_program::compile_bot_program`).
 *
 * Steps, in the live order; the first failure is returned:
 * 1. Parse the effect form (bare expressions stay statements).
 * 2. QuantFlow compile checks: unique functions and annotations, `fn main`,
 *    user-function arity, struct declarations and the static type and
 *    function-form rules.
 * 3. Bot annotation rules and the handler table.
 * 4. Metadata: `@program` / `@secure_timeframes`, inputs, TA dependencies,
 *    `@on_indicator` handlers and the closed-bar requirements.
 * 5. The `main` rule (Rust `validate_bot_main`): no `main` parameter.
 *    Browser runs always run `main`, so they use the strict live compile.
 * 6. Browser only: a program that calls `module.start` needs WASM modules,
 *    which the browser engine does not run. It fails with
 *    `{kind: "unsupported", feature: "modules"}`.
 *
 * A failure carries the UTF-8 byte offset of the failing source line when it
 * is known (parse errors, static checks, annotation and `main` rules,
 * `module.start`), and its line and column.
 */
import { assertNever } from "../assertNever";
import { checkProgram } from "../check/program";
import { locateProgram } from "../check/locate";
import {
  compileError,
  engineErrorFromParse,
  unsupportedError,
} from "../runtime/errors";
import { compileEffectsParsed } from "../runtime/execution";
import { lineColumn } from "../syntax/errors";
import { parseEffectProgram } from "../syntax/programParser";
import { fail, ok } from "../value/result";
import {
  BotHandlerTable,
  botAnnotationHandlers,
  botMainRuleError,
} from "./handlers";
import { compileBotMetadata } from "./metadata";
import type { CheckError } from "../check/result";
import type { EngineError } from "../runtime/errors";
import type { CompiledProgram } from "../runtime/execution";
import type { SourceLocation } from "../syntax/errors";
import type { Expression, Program, Statement } from "../syntax/ast";
import type { TaDependency, TaRequirement } from "../ta/context";
import type { BotProgramMetadata } from "./metadata";

/** Information about a program that compiles but runs differently here. */
export type BotCompileNote = {
  /** `@on_market_decision` never runs: candle runs have no market decisions. */
  readonly kind: "market_decision_skipped";
  readonly functionName: string;
  readonly message: string;
};

/** A compiled bot program: the QuantFlow program, handlers and metadata. */
export class BotProgram {
  readonly source: string;
  readonly compiled: CompiledProgram;
  readonly handlers: BotHandlerTable;
  readonly metadata: BotProgramMetadata;
  readonly notes: readonly BotCompileNote[];

  constructor(
    source: string,
    compiled: CompiledProgram,
    handlers: BotHandlerTable,
    metadata: BotProgramMetadata,
    notes: readonly BotCompileNote[]
  ) {
    this.source = source;
    this.compiled = compiled;
    this.handlers = handlers;
    this.metadata = metadata;
    this.notes = notes;
  }

  /** The parsed program. */
  get syntax(): Program {
    return this.compiled.syntaxTree();
  }

  /** Timeframe of direct `ta.*` calls in seconds (`@program`), or null. */
  get timeframe(): number | null {
    return this.metadata.timeframe;
  }

  /** Closed bars to keep per timeframe, ascending by timeframe. */
  get requirements(): readonly TaRequirement[] {
    return this.metadata.requirements;
  }

  /** The unique TA reads of the program (for indicator lines). */
  get dependencies(): readonly TaDependency[] {
    return this.metadata.dependencies;
  }
}

export type BotCompileSuccess = {
  readonly ok: true;
  readonly program: BotProgram;
};

export type BotCompileFailure = {
  readonly ok: false;
  readonly error: EngineError;
  /** UTF-8 byte offset of the failing line or token, when known. */
  readonly offset: number | null;
  /** Line and column of `offset`, when known. */
  readonly location: SourceLocation | null;
};

export type BotCompileResult = BotCompileSuccess | BotCompileFailure;

function failure(
  source: string,
  error: EngineError,
  offset: number | null
): BotCompileFailure {
  return {
    ok: false,
    error,
    offset,
    location: offset === null ? null : lineColumn(source, offset),
  };
}

const MODULE_START = "module.start";

/** Whether `expression` calls `name` anywhere inside it. */
function expressionCalls(expression: Expression, name: string): boolean {
  switch (expression.kind) {
    case "literal":
    case "path":
      return false;
    case "call":
      return (
        expression.function === name ||
        expression.arguments.some((argument) => expressionCalls(argument, name))
      );
    case "array":
      return expression.items.some((item) => expressionCalls(item, name));
    case "index":
      return (
        expressionCalls(expression.value, name) ||
        expressionCalls(expression.index, name)
      );
    case "member":
      return expressionCalls(expression.value, name);
    case "struct":
      return expression.fields.some((field) =>
        expressionCalls(field.value, name)
      );
    case "unary":
      return expressionCalls(expression.operand, name);
    case "binary":
      return (
        expressionCalls(expression.left, name) ||
        expressionCalls(expression.right, name)
      );
    case "conditional":
      return (
        expressionCalls(expression.condition, name) ||
        expressionCalls(expression.valueIfTrue, name) ||
        expressionCalls(expression.valueIfFalse, name)
      );
    default:
      return assertNever(expression);
  }
}

/** The first statement (depth first) that calls `name`, or null. */
function statementCalling(
  statements: readonly Statement[],
  name: string
): Statement | null {
  for (const statement of statements) {
    switch (statement.kind) {
      case "declare":
      case "assign":
      case "return":
        if (expressionCalls(statement.value, name)) {
          return statement;
        }
        break;
      case "expression":
        if (expressionCalls(statement.expression, name)) {
          return statement;
        }
        break;
      case "if": {
        if (expressionCalls(statement.condition, name)) {
          return statement;
        }
        const inner =
          statementCalling(statement.thenBranch, name) ??
          statementCalling(statement.elseBranch ?? [], name);
        if (inner !== null) {
          return inner;
        }
        break;
      }
      case "for_each": {
        if (expressionCalls(statement.iterable, name)) {
          return statement;
        }
        const inner = statementCalling(statement.body, name);
        if (inner !== null) {
          return inner;
        }
        break;
      }
      default:
        return assertNever(statement);
    }
  }
  return null;
}

/** The first statement that starts a WASM module, or null. */
function moduleStartStatement(program: Program): Statement | null {
  const topLevel = statementCalling(program.statements, MODULE_START);
  if (topLevel !== null) {
    return topLevel;
  }
  for (const definition of program.functions) {
    const inner = statementCalling(definition.body, MODULE_START);
    if (inner !== null) {
      return inner;
    }
  }
  return null;
}

function compileNotes(handlers: BotHandlerTable): BotCompileNote[] {
  const marketDecision = handlers.eventHandler("market_decision");
  return marketDecision === null
    ? []
    : [
        {
          kind: "market_decision_skipped",
          functionName: marketDecision.functionName,
          message: `@on_market_decision handler \`${marketDecision.functionName}\` does not run: candle runs have no market decisions`,
        },
      ];
}

/** Compiles a bot program for browser runs. */
export function compileBotProgram(source: string): BotCompileResult {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    return failure(
      source,
      engineErrorFromParse(parsed.error),
      parsed.error.offset
    );
  }
  const syntax = parsed.value;
  const checkErrors: CheckError[] = [];
  const compiled = compileEffectsParsed(syntax, source, {
    analyze: (program) => {
      const checked = checkProgram(program, source);
      if (checked.ok) {
        return ok(checked.value);
      }
      checkErrors.push(checked.error);
      return fail(checked.error.message);
    },
  });
  if (!compiled.ok) {
    const [checkError] = checkErrors;
    return failure(
      source,
      compiled.error,
      checkError === undefined ? null : checkError.offset
    );
  }
  const annotated = botAnnotationHandlers(syntax);
  if (!annotated.ok) {
    return failure(
      source,
      compileError(annotated.error.message),
      locateProgram(source, syntax).offsetOf(annotated.error.node)
    );
  }
  const metadata = compileBotMetadata(syntax);
  if (!metadata.ok) {
    return failure(source, metadata.error, null);
  }
  const mainRule = botMainRuleError(syntax);
  if (mainRule !== null) {
    return failure(
      source,
      compileError(mainRule.message),
      locateProgram(source, syntax).offsetOf(mainRule.node)
    );
  }
  const moduleStart = moduleStartStatement(syntax);
  if (moduleStart !== null) {
    return failure(
      source,
      unsupportedError(
        "modules",
        "module.start needs WASM modules, which browser runs do not support"
      ),
      locateProgram(source, syntax).offsetOf(moduleStart)
    );
  }
  const handlers = new BotHandlerTable(
    annotated.value.main,
    metadata.value.indicatorHandlers,
    annotated.value.events,
    annotated.value.actions
  );
  return {
    ok: true,
    program: new BotProgram(
      source,
      compiled.value,
      handlers,
      metadata.value,
      compileNotes(handlers)
    ),
  };
}
