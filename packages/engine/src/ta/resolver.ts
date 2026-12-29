/**
 * `ta.*` calls of QuantFlow programs (Rust `indicators::ta` resolver and the
 * TA part of `strategy_program::metadata`).
 *
 * Runtime (`createTaResolver`, `registerTaNamespace`):
 * - `ta.<name>(parameters)[offset].<output>` reads the context of the
 *   `// @program(timeframe=<seconds>)` timeframe. This holds in every
 *   handler, also inside `@on_indicator(tf)` for another timeframe.
 * - `ta.secure(timeframe, ta.<name>(...)[offset], [static list]?).<output>`
 *   reads the context of `timeframe`; the offset belongs to the inner call.
 * - The output selection is required. Indicator and output names are
 *   normalized to lowercase letters and digits.
 *
 * Static analysis (`taDirectives`, `compileTaMetadata`):
 * - Direct calls need `@program(timeframe)`, literal parameters (a positive
 *   integer period first, then positive numbers) and a literal offset.
 * - A variable `ta.secure` timeframe needs a static list or
 *   `// @secure_timeframes(...)`; `ta.get` is rejected.
 * - Requirements: every dependency needs `offset + max(parameters)` closed
 *   bars of its timeframe and every `@on_indicator(tf)` at least one.
 */
import { assertNever } from "../assertNever";
import { normalizeIndicatorName } from "./catalog";
import { taRequirements } from "./context";
import {
  compileError,
  engineFail,
  engineOk,
  runtimeFailure,
} from "../runtime/errors";
import type { TaContext, TaDependency, TaRequirement } from "./context";
import type {
  Annotation,
  Expression,
  FunctionDefinition,
  Program,
  Statement,
} from "../syntax/ast";
import type { EngineResult } from "../runtime/errors";
import type {
  ExpressionEvaluator,
  FunctionRegistry,
  NamespaceResolver,
} from "../runtime/registry";
import type { Value } from "../value/value";

/** Finds the TA context of a timeframe (seconds); `TaState` and maps fit. */
export type TaContextLookup = {
  get(timeframe: number): TaContext | undefined;
};

/** TA directives of a program (`// @program`, `// @secure_timeframes`). */
export type TaDirectives = {
  /** Timeframe of direct `ta.*` calls in seconds, or null. */
  readonly timeframe: number | null;
  /** Timeframes a variable `ta.secure` timeframe may take, deduplicated. */
  readonly secureTimeframes: readonly number[];
};

/** An `@on_indicator(timeframe)` handler and the TA reads it reaches. */
export type TaIndicatorHandler = {
  readonly functionName: string;
  /** Timeframe in seconds whose bar closes run the handler. */
  readonly timeframe: number;
  readonly dependencies: readonly TaDependency[];
};

/** Everything a run needs to know about the TA use of a program. */
export type TaMetadata = TaDirectives & {
  /** Unique TA reads of the module declarations and reachable handlers. */
  readonly dependencies: readonly TaDependency[];
  readonly indicatorHandlers: readonly TaIndicatorHandler[];
  /** Closed bars to keep per timeframe, ascending by timeframe. */
  readonly requirements: readonly TaRequirement[];
};

const NAMESPACE = "ta";
const NAMESPACE_PREFIX = "ta.";
/** Largest timeframe in seconds (Rust `i32::MAX`). */
const MAX_TIMEFRAME = 2_147_483_647;
/** Offsets are Rust `u64` values. */
const MAX_INDEX = 2 ** 64;

type TaCall = {
  readonly function: string;
  readonly arguments: readonly Expression[];
  readonly offset: Expression | null;
};

type SelectedTaCall = {
  readonly call: TaCall;
  readonly output: string;
};

/** The indicator name after `ta.`, or null outside the namespace. */
function namespaceMember(name: string): string | null {
  return name.startsWith(NAMESPACE_PREFIX) &&
    name.length > NAMESPACE_PREFIX.length
    ? name.slice(NAMESPACE_PREFIX.length)
    : null;
}

// ---------------------------------------------------------------------------
// Runtime resolver
// ---------------------------------------------------------------------------

/** `ta.x(...).output` or `ta.x(...)[k].output` (Rust `selected_ta_call`). */
function selectedTaCall(expression: Expression): EngineResult<SelectedTaCall> {
  if (expression.kind !== "member") {
    return runtimeFailure(
      "TA calls must select an output property, for example ta.sar(14).value"
    );
  }
  const value = expression.value;
  if (value.kind === "call") {
    return engineOk({
      call: {
        function: value.function,
        arguments: value.arguments,
        offset: null,
      },
      output: expression.name,
    });
  }
  if (value.kind === "index" && value.value.kind === "call") {
    return engineOk({
      call: {
        function: value.value.function,
        arguments: value.value.arguments,
        offset: value.index,
      },
      output: expression.name,
    });
  }
  return runtimeFailure(
    "TA history indexing must select an output property, for example ta.sar(14)[1].value"
  );
}

/** The indicator call inside `ta.secure` (Rust `ta_call_with_offset`). */
function taCallWithOffset(expression: Expression): EngineResult<TaCall> {
  if (expression.kind === "call") {
    return engineOk({
      function: expression.function,
      arguments: expression.arguments,
      offset: null,
    });
  }
  if (expression.kind === "index") {
    const value = expression.value;
    return value.kind === "call"
      ? engineOk({
          function: value.function,
          arguments: value.arguments,
          offset: expression.index,
        })
      : runtimeFailure("TA history index must follow an indicator call");
  }
  return runtimeFailure("expected a TA indicator call");
}

/** A whole, non-negative `number` below 2^64 (Rust `parse_index`). */
function parseIndex(value: Value, label: string): EngineResult<number> {
  return value.type === "number" &&
    Number.isInteger(value.value) &&
    value.value >= 0 &&
    value.value < MAX_INDEX
    ? engineOk(value.value)
    : runtimeFailure(`${label} must be a non-negative integer`);
}

function evaluateOffset(
  expression: Expression | null,
  evaluator: ExpressionEvaluator
): EngineResult<number> {
  if (expression === null) {
    return engineOk(0);
  }
  const value = evaluator.evaluate(expression);
  return value.ok ? parseIndex(value.value, "TA candle offset") : value;
}

function evaluateParameters(
  expressions: readonly Expression[],
  evaluator: ExpressionEvaluator
): EngineResult<Value[]> {
  const values: Value[] = [];
  for (const expression of expressions) {
    const value = evaluator.evaluate(expression);
    if (!value.ok) {
      return value;
    }
    values.push(value.value);
  }
  return engineOk(values);
}

/** Reads one indicator call of `context`. */
function resolveCall(
  context: TaContext,
  indicator: string,
  call: TaCall,
  output: string,
  evaluator: ExpressionEvaluator
): EngineResult<Value> {
  const offset = evaluateOffset(call.offset, evaluator);
  if (!offset.ok) {
    return offset;
  }
  const parameters = evaluateParameters(call.arguments, evaluator);
  if (!parameters.ok) {
    return parameters;
  }
  return context.resolve(indicator, offset.value, output, parameters.value);
}

function contextFor(
  contexts: TaContextLookup,
  timeframe: number
): EngineResult<TaContext> {
  const context = contexts.get(timeframe);
  return context === undefined
    ? runtimeFailure(
        `no worker TA state is available for timeframe ${timeframe}`
      )
    : engineOk(context);
}

/** The optional third `ta.secure` argument (Rust `validate_secure_timeframe_list`). */
function validateSecureTimeframeList(
  expression: Expression
): EngineResult<null> {
  if (expression.kind !== "array") {
    return runtimeFailure(
      "the third ta.secure argument must be a static list, for example [60, 300]"
    );
  }
  if (expression.items.length === 0) {
    return runtimeFailure("the ta.secure timeframe list cannot be empty");
  }
  for (const item of expression.items) {
    if (item.kind !== "literal" || item.literal.kind !== "number") {
      return runtimeFailure(
        "the ta.secure timeframe list must contain positive integer literals"
      );
    }
    const value = item.literal.value;
    if (!Number.isInteger(value) || value <= 0 || value > MAX_TIMEFRAME) {
      return runtimeFailure(
        "the ta.secure timeframe list must contain positive integer literals in range"
      );
    }
  }
  return engineOk(null);
}

function resolveSecure(
  selected: SelectedTaCall,
  evaluator: ExpressionEvaluator,
  contexts: TaContextLookup
): EngineResult<Value> {
  if (selected.call.offset !== null) {
    return runtimeFailure(
      "ta.secure history offset must be applied to its nested indicator call"
    );
  }
  const [timeframeArgument, nestedArgument, listArgument] =
    selected.call.arguments;
  if (
    timeframeArgument === undefined ||
    nestedArgument === undefined ||
    selected.call.arguments.length > 3
  ) {
    return runtimeFailure(
      "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list"
    );
  }
  if (listArgument !== undefined) {
    const list = validateSecureTimeframeList(listArgument);
    if (!list.ok) {
      return list;
    }
  }

  const timeframeValue = evaluator.evaluate(timeframeArgument);
  if (!timeframeValue.ok) {
    return timeframeValue;
  }
  const timeframe = parseIndex(timeframeValue.value, "ta.secure timeframe");
  if (!timeframe.ok) {
    return timeframe;
  }
  if (timeframe.value === 0) {
    return runtimeFailure("ta.secure timeframe must be a positive integer");
  }
  if (timeframe.value > MAX_TIMEFRAME) {
    return runtimeFailure("ta.secure timeframe is outside the supported range");
  }
  const context = contextFor(contexts, timeframe.value);
  if (!context.ok) {
    return context;
  }

  const nested = taCallWithOffset(nestedArgument);
  if (!nested.ok) {
    return nested;
  }
  const indicator = namespaceMember(nested.value.function);
  if (indicator === null || indicator === "secure") {
    return runtimeFailure(
      "ta.secure second argument must be a non-secure ta.* call"
    );
  }
  return resolveCall(
    context.value,
    indicator,
    nested.value,
    selected.output,
    evaluator
  );
}

/** Rust `resolve_ta_expression`. */
function resolveTaExpression(
  expression: Expression,
  evaluator: ExpressionEvaluator,
  contexts: TaContextLookup,
  defaultTimeframe: number | null
): EngineResult<Value> {
  const selected = selectedTaCall(expression);
  if (!selected.ok) {
    return selected;
  }
  const indicator = namespaceMember(selected.value.call.function);
  if (indicator === null) {
    return runtimeFailure(
      "TA resolver received a call outside the `ta.*` namespace"
    );
  }
  if (indicator === "secure") {
    return resolveSecure(selected.value, evaluator, contexts);
  }
  if (defaultTimeframe === null) {
    return runtimeFailure(
      "direct TA calls require // @program(timeframe=<seconds>)"
    );
  }
  const context = contextFor(contexts, defaultTimeframe);
  if (!context.ok) {
    return context;
  }
  return resolveCall(
    context.value,
    indicator,
    selected.value.call,
    selected.value.output,
    evaluator
  );
}

/**
 * The `ta` namespace resolver over `contexts`. `defaultTimeframe` is the
 * program's `@program(timeframe)` in seconds (null when it declares none).
 * The lookup is read on every call, so a `TaState` can be registered once
 * per run.
 */
export function createTaResolver(
  contexts: TaContextLookup,
  defaultTimeframe: number | null
): NamespaceResolver {
  return (expression, evaluator) =>
    resolveTaExpression(expression, evaluator, contexts, defaultTimeframe);
}

/** Registers the `ta` namespace resolver in `registry`. */
export function registerTaNamespace(
  registry: FunctionRegistry,
  contexts: TaContextLookup,
  defaultTimeframe: number | null
): void {
  registry.registerNamespace(
    NAMESPACE,
    createTaResolver(contexts, defaultTimeframe)
  );
}

// ---------------------------------------------------------------------------
// Static analysis
// ---------------------------------------------------------------------------

/** A literal `number` that is a whole number in 1..=i32::MAX. */
function positiveIntegerLiteral(
  expression: Expression,
  label: string
): EngineResult<number> {
  if (expression.kind === "literal" && expression.literal.kind === "number") {
    const value = expression.literal.value;
    if (Number.isInteger(value) && value > 0 && value <= MAX_TIMEFRAME) {
      return engineOk(value);
    }
  }
  return engineFail(
    compileError(`${label} must be a positive integer literal`)
  );
}

/** A literal `number` that is a whole number in 0..=2^64. */
function nonNegativeIntegerLiteral(
  expression: Expression,
  label: string
): EngineResult<number> {
  if (expression.kind === "literal" && expression.literal.kind === "number") {
    const value = expression.literal.value;
    if (Number.isInteger(value) && value >= 0 && value <= MAX_INDEX) {
      return engineOk(value);
    }
  }
  return engineFail(
    compileError(`${label} must be a non-negative integer literal`)
  );
}

function metadataAnnotations(program: Program, name: string): Annotation[] {
  return program.metadata.filter((metadata) => metadata.name === name);
}

/** `// @program(timeframe=<seconds>)` (Rust `default_timeframe_seconds`). */
function programTimeframe(program: Program): EngineResult<number | null> {
  const [directive, duplicate] = metadataAnnotations(program, "program");
  if (directive === undefined) {
    return engineOk(null);
  }
  if (duplicate !== undefined) {
    return engineFail(
      compileError("program can declare only one // @program directive")
    );
  }
  const [argument, extra] = directive.arguments;
  if (
    argument === undefined ||
    extra !== undefined ||
    argument.name !== "timeframe"
  ) {
    return engineFail(
      compileError(
        "program directive must use // @program(timeframe=<seconds>)"
      )
    );
  }
  return positiveIntegerLiteral(argument.value, "program timeframe");
}

/** `// @secure_timeframes(60, 300)` (Rust `declared_secure_timeframes`). */
function secureTimeframes(program: Program): EngineResult<number[]> {
  const [declaration, duplicate] = metadataAnnotations(
    program,
    "secure_timeframes"
  );
  if (declaration === undefined) {
    return engineOk([]);
  }
  if (duplicate !== undefined) {
    return engineFail(
      compileError(
        "program can declare only one // @secure_timeframes(...) directive"
      )
    );
  }
  if (declaration.arguments.length === 0) {
    return engineFail(
      compileError(
        "// @secure_timeframes must list at least one timeframe in seconds"
      )
    );
  }
  const timeframes: number[] = [];
  for (const argument of declaration.arguments) {
    if (argument.name !== null) {
      return engineFail(
        compileError("// @secure_timeframes must use positional integer values")
      );
    }
    const timeframe = positiveIntegerLiteral(
      argument.value,
      "secure timeframe declaration"
    );
    if (!timeframe.ok) {
      return timeframe;
    }
    if (!timeframes.includes(timeframe.value)) {
      timeframes.push(timeframe.value);
    }
  }
  return engineOk(timeframes);
}

/** The TA directives of a program, validated as live. */
export function taDirectives(program: Program): EngineResult<TaDirectives> {
  const timeframe = programTimeframe(program);
  if (!timeframe.ok) {
    return timeframe;
  }
  const secure = secureTimeframes(program);
  if (!secure.ok) {
    return secure;
  }
  return engineOk({
    timeframe: timeframe.value,
    secureTimeframes: secure.value,
  });
}

/** A call, possibly indexed and/or member-selected (Rust `TaSelection`). */
type TaSelection = {
  readonly function: string;
  readonly arguments: readonly Expression[];
  readonly output: string | null;
  readonly offset: Expression | null;
};

/** Rust `metadata::selected_ta_call`: the shapes a TA read can take. */
function taSelection(expression: Expression): TaSelection | null {
  switch (expression.kind) {
    case "call":
      return {
        function: expression.function,
        arguments: expression.arguments,
        output: null,
        offset: null,
      };
    case "index":
      return expression.value.kind === "call"
        ? {
            function: expression.value.function,
            arguments: expression.value.arguments,
            output: null,
            offset: expression.index,
          }
        : null;
    case "member": {
      const value = expression.value;
      if (value.kind === "call") {
        return {
          function: value.function,
          arguments: value.arguments,
          output: expression.name,
          offset: null,
        };
      }
      if (value.kind === "index" && value.value.kind === "call") {
        return {
          function: value.value.function,
          arguments: value.value.arguments,
          output: expression.name,
          offset: value.index,
        };
      }
      return null;
    }
    default:
      return null;
  }
}

/** Rust `push_ta_dependency`: validates literal parameters. */
function taDependency(
  indicator: string,
  output: string,
  timeframe: number,
  offset: number,
  args: readonly Expression[]
): EngineResult<TaDependency> {
  const normalized = normalizeIndicatorName(indicator);
  if (normalized === "candle" || normalized === "ntps") {
    return args.length > 0
      ? engineFail(compileError(`ta.${indicator} does not accept parameters`))
      : engineOk({ indicator, output, timeframe, parameters: [], offset });
  }
  const [periodExpression, ...extra] = args;
  if (periodExpression === undefined) {
    return engineFail(
      compileError(
        `TA indicator \`${indicator}\` requires a period as its first argument`
      )
    );
  }
  const period = positiveIntegerLiteral(periodExpression, "TA period");
  if (!period.ok) {
    return period;
  }
  const parameters = [period.value];
  for (const parameter of extra) {
    const value =
      parameter.kind === "literal" && parameter.literal.kind === "number"
        ? parameter.literal.value
        : null;
    if (value === null || !Number.isFinite(value) || value <= 0) {
      return engineFail(
        compileError(
          `TA parameters for \`${indicator}\` must be positive numeric literals in an annotated handler`
        )
      );
    }
    parameters.push(value);
  }
  return engineOk({ indicator, output, timeframe, parameters, offset });
}

/** Rust `static_timeframe_list`. */
function staticTimeframeList(
  expression: Expression,
  label: string
): EngineResult<number[]> {
  if (expression.kind !== "array") {
    return engineFail(
      compileError(`${label} must be a static list, for example [60, 300]`)
    );
  }
  if (expression.items.length === 0) {
    return engineFail(compileError(`${label} cannot be empty`));
  }
  const timeframes: number[] = [];
  for (const item of expression.items) {
    const timeframe = positiveIntegerLiteral(item, label);
    if (!timeframe.ok) {
      return timeframe;
    }
    if (!timeframes.includes(timeframe.value)) {
      timeframes.push(timeframe.value);
    }
  }
  return engineOk(timeframes);
}

/** The inner call of `ta.secure` (Rust `nested_ta_call`). */
function nestedTaCall(expression: Expression): EngineResult<TaCall> {
  if (expression.kind === "call") {
    return engineOk({
      function: expression.function,
      arguments: expression.arguments,
      offset: null,
    });
  }
  if (expression.kind === "index" && expression.value.kind === "call") {
    return engineOk({
      function: expression.value.function,
      arguments: expression.value.arguments,
      offset: expression.index,
    });
  }
  return engineFail(
    compileError("ta.secure second argument must be an indicator call")
  );
}

/** Rust `collect_secure_ta_dependency`. */
function collectSecure(
  selection: TaSelection,
  declaredTimeframes: readonly number[],
  dependencies: TaDependency[]
): EngineResult<null> {
  const output = selection.output;
  if (output === null) {
    return engineFail(
      compileError(
        "ta.secure must select an output property, for example ta.secure(60, ta.sar(14)).value"
      )
    );
  }
  if (selection.offset !== null) {
    return engineFail(
      compileError(
        "ta.secure history offset must be applied to its nested indicator call"
      )
    );
  }
  const [timeframeArgument, nestedArgument, listArgument] = selection.arguments;
  if (
    timeframeArgument === undefined ||
    nestedArgument === undefined ||
    selection.arguments.length > 3
  ) {
    return engineFail(
      compileError(
        "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list"
      )
    );
  }

  let timeframes: EngineResult<readonly number[]>;
  if (listArgument !== undefined) {
    timeframes = staticTimeframeList(listArgument, "ta.secure timeframe list");
  } else if (
    timeframeArgument.kind === "literal" &&
    timeframeArgument.literal.kind === "number"
  ) {
    const timeframe = positiveIntegerLiteral(
      timeframeArgument,
      "ta.secure timeframe"
    );
    timeframes = timeframe.ok ? engineOk([timeframe.value]) : timeframe;
  } else if (declaredTimeframes.length > 0) {
    timeframes = engineOk(declaredTimeframes);
  } else {
    timeframes = engineFail(
      compileError(
        "a variable ta.secure timeframe requires // @secure_timeframes(<seconds>, ...) so the worker can subscribe to its candles"
      )
    );
  }
  if (!timeframes.ok) {
    return timeframes;
  }

  const nested = nestedTaCall(nestedArgument);
  if (!nested.ok) {
    return nested;
  }
  const indicator = namespaceMember(nested.value.function);
  if (indicator === null || indicator === "secure") {
    return engineFail(
      compileError("ta.secure second argument must be a non-secure ta.* call")
    );
  }
  const offset =
    nested.value.offset === null
      ? engineOk(0)
      : nonNegativeIntegerLiteral(nested.value.offset, "TA candle offset");
  if (!offset.ok) {
    return offset;
  }
  for (const timeframe of timeframes.value) {
    const dependency = taDependency(
      indicator,
      output,
      timeframe,
      offset.value,
      nested.value.arguments
    );
    if (!dependency.ok) {
      return dependency;
    }
    dependencies.push(dependency.value);
  }
  return engineOk(null);
}

/** Rust `collect_ta_dependencies_from_expression`. */
function collectExpression(
  expression: Expression,
  directives: TaDirectives,
  dependencies: TaDependency[]
): EngineResult<null> {
  const selection = taSelection(expression);
  const indicator =
    selection === null ? null : namespaceMember(selection.function);
  if (selection !== null && indicator !== null) {
    if (indicator === "get") {
      return engineFail(
        compileError(
          "use ta.secure(timeframe, ta.indicator(...)) for a specific timeframe"
        )
      );
    }
    if (indicator === "secure") {
      return collectSecure(
        selection,
        directives.secureTimeframes,
        dependencies
      );
    }
    if (directives.timeframe === null) {
      return engineFail(
        compileError("direct TA calls require // @program(timeframe=<seconds>)")
      );
    }
    if (selection.output === null) {
      return engineFail(
        compileError(
          `${selection.function} must select an output property, for example ${selection.function}(...).value`
        )
      );
    }
    const offset =
      selection.offset === null
        ? engineOk(0)
        : nonNegativeIntegerLiteral(selection.offset, "TA candle offset");
    if (!offset.ok) {
      return offset;
    }
    const dependency = taDependency(
      indicator,
      selection.output,
      directives.timeframe,
      offset.value,
      selection.arguments
    );
    if (!dependency.ok) {
      return dependency;
    }
    dependencies.push(dependency.value);
    return engineOk(null);
  }
  return collectExpressions(
    subexpressions(expression),
    directives,
    dependencies
  );
}

/** The direct child expressions of `expression`, in Rust visiting order. */
function subexpressions(expression: Expression): readonly Expression[] {
  switch (expression.kind) {
    case "call":
      return expression.arguments;
    case "struct":
      return expression.fields.map((field) => field.value);
    case "array":
      return expression.items;
    case "index":
      return [expression.value, expression.index];
    case "member":
      return [expression.value];
    case "unary":
      return [expression.operand];
    case "binary":
      return [expression.left, expression.right];
    case "conditional":
      return [
        expression.condition,
        expression.valueIfTrue,
        expression.valueIfFalse,
      ];
    case "literal":
    case "path":
      return [];
    default:
      return assertNever(expression);
  }
}

function collectExpressions(
  expressions: readonly Expression[],
  directives: TaDirectives,
  dependencies: TaDependency[]
): EngineResult<null> {
  for (const expression of expressions) {
    const collected = collectExpression(expression, directives, dependencies);
    if (!collected.ok) {
      return collected;
    }
  }
  return engineOk(null);
}

/** Rust `collect_ta_dependencies_from_statement`. */
function collectStatements(
  statements: readonly Statement[],
  directives: TaDirectives,
  dependencies: TaDependency[]
): EngineResult<null> {
  for (const statement of statements) {
    const collected = collectStatement(statement, directives, dependencies);
    if (!collected.ok) {
      return collected;
    }
  }
  return engineOk(null);
}

function collectStatement(
  statement: Statement,
  directives: TaDirectives,
  dependencies: TaDependency[]
): EngineResult<null> {
  switch (statement.kind) {
    case "declare":
    case "return":
    case "assign":
      return collectExpression(statement.value, directives, dependencies);
    case "expression":
      return collectExpression(statement.expression, directives, dependencies);
    case "if": {
      const condition = collectExpression(
        statement.condition,
        directives,
        dependencies
      );
      if (!condition.ok) {
        return condition;
      }
      const thenBranch = collectStatements(
        statement.thenBranch,
        directives,
        dependencies
      );
      if (!thenBranch.ok || statement.elseBranch === null) {
        return thenBranch;
      }
      return collectStatements(statement.elseBranch, directives, dependencies);
    }
    case "for_each": {
      const iterable = collectExpression(
        statement.iterable,
        directives,
        dependencies
      );
      return iterable.ok
        ? collectStatements(statement.body, directives, dependencies)
        : iterable;
    }
    default:
      return assertNever(statement);
  }
}

/** Adds the user functions `expression` calls, at any depth, to `callees`. */
function addUserCalls(
  expression: Expression,
  userFunctions: ReadonlySet<string>,
  callees: Set<string>
): void {
  if (expression.kind === "call" && userFunctions.has(expression.function)) {
    callees.add(expression.function);
  }
  for (const child of subexpressions(expression)) {
    addUserCalls(child, userFunctions, callees);
  }
}

function addStatementUserCalls(
  statement: Statement,
  userFunctions: ReadonlySet<string>,
  callees: Set<string>
): void {
  switch (statement.kind) {
    case "declare":
    case "return":
    case "assign":
      addUserCalls(statement.value, userFunctions, callees);
      return;
    case "expression":
      addUserCalls(statement.expression, userFunctions, callees);
      return;
    case "if":
      addUserCalls(statement.condition, userFunctions, callees);
      for (const inner of statement.thenBranch) {
        addStatementUserCalls(inner, userFunctions, callees);
      }
      for (const inner of statement.elseBranch ?? []) {
        addStatementUserCalls(inner, userFunctions, callees);
      }
      return;
    case "for_each":
      addUserCalls(statement.iterable, userFunctions, callees);
      for (const inner of statement.body) {
        addStatementUserCalls(inner, userFunctions, callees);
      }
      return;
    default:
      assertNever(statement);
  }
}

/**
 * `root` first, then every user function it calls, recursively (Rust
 * `reachable_functions`).
 */
function reachableFunctions(
  program: Program,
  root: string
): FunctionDefinition[] {
  const userFunctions = new Set(program.functions.map((fn) => fn.name));
  const pending = [root];
  const visited = new Set<string>();
  const reachable: FunctionDefinition[] = [];
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (visited.has(name)) {
      continue;
    }
    visited.add(name);
    const definition = program.functions.find((fn) => fn.name === name);
    if (definition === undefined) {
      continue;
    }
    const callees = new Set<string>();
    for (const statement of definition.body) {
      addStatementUserCalls(statement, userFunctions, callees);
    }
    pending.push(...callees);
    reachable.push(definition);
  }
  return reachable;
}

function collectReachable(
  program: Program,
  root: string,
  directives: TaDirectives,
  dependencies: TaDependency[]
): EngineResult<null> {
  for (const definition of reachableFunctions(program, root)) {
    const collected = collectStatements(
      definition.body,
      directives,
      dependencies
    );
    if (!collected.ok) {
      return collected;
    }
  }
  return engineOk(null);
}

function sameDependency(left: TaDependency, right: TaDependency): boolean {
  return (
    left.indicator === right.indicator &&
    left.output === right.output &&
    left.timeframe === right.timeframe &&
    left.offset === right.offset &&
    left.parameters.length === right.parameters.length &&
    left.parameters.every((value, index) => value === right.parameters[index])
  );
}

function uniqueDependencies(
  dependencies: readonly TaDependency[]
): TaDependency[] {
  const unique: TaDependency[] = [];
  for (const dependency of dependencies) {
    if (!unique.some((existing) => sameDependency(existing, dependency))) {
      unique.push(dependency);
    }
  }
  return unique;
}

/** Rust `compile_indicator_handlers`. */
function indicatorHandlers(
  program: Program,
  directives: TaDirectives,
  all: readonly TaDependency[]
): EngineResult<TaIndicatorHandler[]> {
  const handlers: TaIndicatorHandler[] = [];
  for (const definition of program.functions) {
    const annotation = definition.annotations.find(
      (candidate) => candidate.name === "on_indicator"
    );
    if (annotation === undefined) {
      continue;
    }
    const [argument, extra] = annotation.arguments;
    if (
      definition.parameters.length > 0 ||
      argument === undefined ||
      extra !== undefined ||
      argument.name !== null
    ) {
      return engineFail(
        compileError(
          "@on_indicator must use one positional timeframe argument and declare no function parameters"
        )
      );
    }
    const timeframe = positiveIntegerLiteral(
      argument.value,
      "@on_indicator timeframe"
    );
    if (!timeframe.ok) {
      return timeframe;
    }
    const used: TaDependency[] = [];
    const collected = collectReachable(
      program,
      definition.name,
      directives,
      used
    );
    if (!collected.ok) {
      return collected;
    }
    handlers.push({
      functionName: definition.name,
      timeframe: timeframe.value,
      dependencies: all.filter((dependency) =>
        used.some((candidate) => sameDependency(candidate, dependency))
      ),
    });
  }
  return engineOk(handlers);
}

/**
 * The TA metadata of a parsed bot program (the TA part of Rust
 * `strategy_program::metadata::compile`): directives, the TA reads of the
 * module declarations and of every function reachable from `main` or an
 * annotated function, the `@on_indicator` handlers and the closed bars to
 * keep per timeframe. Errors are `compile` errors with the live texts.
 */
export function compileTaMetadata(program: Program): EngineResult<TaMetadata> {
  const declared = taDirectives(program);
  if (!declared.ok) {
    return declared;
  }
  const directivesValue = declared.value;
  const collected: TaDependency[] = [];
  for (const statement of program.statements) {
    if (statement.kind !== "declare") {
      continue;
    }
    const result = collectStatement(statement, directivesValue, collected);
    if (!result.ok) {
      return result;
    }
  }
  for (const definition of program.functions) {
    if (definition.name !== "main" && definition.annotations.length === 0) {
      continue;
    }
    const result = collectReachable(
      program,
      definition.name,
      directivesValue,
      collected
    );
    if (!result.ok) {
      return result;
    }
  }
  const dependencies = uniqueDependencies(collected);
  const handlers = indicatorHandlers(program, directivesValue, dependencies);
  if (!handlers.ok) {
    return handlers;
  }
  return engineOk({
    timeframe: directivesValue.timeframe,
    secureTimeframes: directivesValue.secureTimeframes,
    dependencies,
    indicatorHandlers: handlers.value,
    requirements: taRequirements(
      dependencies,
      handlers.value.map((handler) => handler.timeframe)
    ),
  });
}
