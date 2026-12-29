/**
 * Program compilation and execution (Rust `quantflow::execution` and the
 * function-call half of `quantflow::runtime`).
 *
 * - `compileEffects` parses an effect program (bare expressions stay
 *   statements), requires `fn main`, unique function names and annotations,
 *   and checks the arity of user-function calls. Hosts plug in the static
 *   checker and declared-struct return checks through `analyze`.
 * - `executeFunctionWithState` first initialises every module declaration
 *   that is missing from `variables` (so each initialiser runs once and its
 *   value persists), then calls the function. Module variables are written
 *   back even when the call fails: assignments made before an error persist.
 * - User functions are called before registered functions of the same name.
 * - Each user-function call may run at most 10,000 loop iterations in total,
 *   and one loop may iterate over at most 10,000 items; nested calls get
 *   their own budget. At most 64 calls may be active.
 * - `return Err("message")` raises a `raised` error. It keeps that kind when
 *   it passes through nested calls (live bots turn it into a plain error
 *   text there).
 */
import { assertNever } from "../assertNever";
import { parseEffectProgram } from "../syntax/programParser";
import { NULL_VALUE } from "../value/value";
import { contextPath } from "./context";
import {
  compileError,
  engineErrorFromParse,
  engineFail,
  engineOk,
  fromValueResult,
  raisedError,
  runtimeFailure,
} from "./errors";
import { evaluateExpression } from "./evaluator";
import { VariableScopes } from "./scopes";
import { expressionRootCall } from "./registry";
import type {
  Expression,
  FunctionDefinition,
  Program,
  Statement,
} from "../syntax/ast";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { ContextScope, ProgramContext } from "./context";
import type { EngineResult } from "./errors";
import type { ExpressionRuntime } from "./evaluator";
import type { FunctionRegistry, NamespaceResolver } from "./registry";
import type { ProgramVariables } from "./scopes";

/** Loop limit per iterable and per user-function call. */
export const MAX_PROGRAM_LOOP_ITERATIONS = 10_000;

/** Checks a function result; returns an error text, or null when valid. */
export type ReturnValueCheck = (value: Value) => string | null;

/** What a host analyzer derives from a parsed program. */
export type ProgramAnalysis = {
  /** Result checks per function name (`fn name(...) -> Struct:`). */
  readonly returnChecks: ReadonlyMap<string, ReturnValueCheck>;
};

/**
 * Host checks that run after the built-in compile checks (Rust
 * `declared_structs` + `validate_types`); a failure is a compile error.
 */
export type ProgramAnalyzer = (
  program: Program
) => ValueResult<ProgramAnalysis>;

export type CompileOptions = {
  readonly analyze?: ProgramAnalyzer;
};

const NO_RETURN_CHECKS: ReadonlyMap<string, ReturnValueCheck> = new Map();

const MISSING_MAIN =
  "function-form programs must define an fn main() entry point";

export class CompiledProgram {
  readonly program: Program;
  readonly source: string;
  private readonly returnChecks: ReadonlyMap<string, ReturnValueCheck>;
  private readonly userFunctions: ReadonlyMap<string, FunctionDefinition>;
  private readonly mutableModuleNames: ReadonlySet<string>;

  constructor(
    program: Program,
    source: string,
    returnChecks: ReadonlyMap<string, ReturnValueCheck>
  ) {
    this.program = program;
    this.source = source;
    this.returnChecks = returnChecks;
    const userFunctions = new Map<string, FunctionDefinition>();
    for (const definition of program.functions) {
      if (!userFunctions.has(definition.name)) {
        userFunctions.set(definition.name, definition);
      }
    }
    this.userFunctions = userFunctions;
    const mutableModuleNames = new Set<string>();
    for (const statement of program.statements) {
      if (statement.kind === "declare" && statement.declaration === "let") {
        mutableModuleNames.add(statement.name);
      }
    }
    this.mutableModuleNames = mutableModuleNames;
  }

  /** The parsed program, for host-specific metadata inspection. */
  syntaxTree(): Program {
    return this.program;
  }

  /** Calls `main()` with fresh module variables. */
  execute(
    context: ProgramContext,
    functions: FunctionRegistry
  ): EngineResult<Value> {
    return this.executeFunctionWithState(
      "main",
      [],
      context,
      functions,
      new Map()
    );
  }

  /**
   * Calls function `name` with `args`. Missing module variables are
   * initialised first; `variables` keeps the module state (also after an
   * error) for the next call.
   */
  executeFunctionWithState(
    name: string,
    args: readonly Value[],
    context: ProgramContext,
    functions: FunctionRegistry,
    variables: ProgramVariables
  ): EngineResult<Value> {
    const runtime = new ProgramRuntime(
      context,
      functions,
      this.userFunctions,
      new VariableScopes(variables, this.mutableModuleNames)
    );
    const initialised = this.initializeVariables(runtime);
    if (!initialised.ok) {
      return initialised;
    }
    const result = executeUserFunction(runtime, name, args);
    if (!result.ok) {
      return result;
    }
    const check = this.returnChecks.get(name);
    const problem = check === undefined ? null : check(result.value);
    return problem === null
      ? result
      : runtimeFailure(
          `function \`${name}\` must return its declared struct: ${problem}`
        );
  }

  private initializeVariables(runtime: ProgramRuntime): EngineResult<null> {
    for (const statement of this.program.statements) {
      if (
        statement.kind !== "declare" ||
        runtime.scopes.hasModuleVariable(statement.name)
      ) {
        continue;
      }
      const value = runtime.evaluate(statement.value);
      if (!value.ok) {
        return value;
      }
      const declared = runtime.scopes.declare(
        statement.declaration,
        statement.name,
        value.value
      );
      if (!declared.ok) {
        return runtimeFailure(declared.message);
      }
    }
    return engineOk(null);
  }
}

/** Parses and compiles an effect program (Rust `compile_effects`). */
export function compileEffects(
  source: string,
  options: CompileOptions = {}
): EngineResult<CompiledProgram> {
  const parsed = parseEffectProgram(source);
  return parsed.ok
    ? compileEffectsParsed(parsed.value, source, options)
    : engineFail(engineErrorFromParse(parsed.error));
}

/** Compiles an already parsed effect program (Rust `compile_effects_parsed`). */
export function compileEffectsParsed(
  program: Program,
  source: string,
  options: CompileOptions = {}
): EngineResult<CompiledProgram> {
  const problem =
    functionMetadataError(program) ??
    (program.functions.some((definition) => definition.name === "main")
      ? null
      : MISSING_MAIN) ??
    userFunctionCallError(program);
  if (problem !== null) {
    return engineFail(compileError(problem));
  }
  let returnChecks = NO_RETURN_CHECKS;
  if (options.analyze !== undefined) {
    const analysis = options.analyze(program);
    if (!analysis.ok) {
      return engineFail(compileError(analysis.message));
    }
    returnChecks = analysis.value.returnChecks;
  }
  return engineOk(new CompiledProgram(program, source, returnChecks));
}

/** Rust `validate_function_metadata`. */
function functionMetadataError(program: Program): string | null {
  if (program.functions.length === 0) {
    return null;
  }
  const names = new Set<string>();
  for (const definition of program.functions) {
    if (names.has(definition.name)) {
      return `function \`${definition.name}\` is defined more than once`;
    }
    names.add(definition.name);
    const annotations = new Set<string>();
    for (const annotation of definition.annotations) {
      if (annotations.has(annotation.name)) {
        return `annotation @${annotation.name} appears more than once on function \`${definition.name}\``;
      }
      annotations.add(annotation.name);
    }
  }
  return names.has("main") ? null : MISSING_MAIN;
}

/** Rust `validate_user_function_calls`: arity of calls to user functions. */
function userFunctionCallError(program: Program): string | null {
  const signatures = new Map<string, number>();
  for (const definition of program.functions) {
    signatures.set(definition.name, definition.parameters.length);
  }
  const bodies = [
    program.statements,
    ...program.functions.map((definition) => definition.body),
  ];
  for (const body of bodies) {
    for (const statement of body) {
      const problem = statementCallError(statement, signatures);
      if (problem !== null) {
        return problem;
      }
    }
  }
  return null;
}

function statementCallError(
  statement: Statement,
  signatures: ReadonlyMap<string, number>
): string | null {
  switch (statement.kind) {
    case "declare":
    case "assign":
    case "return":
      return expressionCallError(statement.value, signatures);
    case "expression":
      return expressionCallError(statement.expression, signatures);
    case "if":
      return (
        expressionCallError(statement.condition, signatures) ??
        statementsCallError(statement.thenBranch, signatures) ??
        statementsCallError(statement.elseBranch ?? [], signatures)
      );
    case "for_each":
      return (
        expressionCallError(statement.iterable, signatures) ??
        statementsCallError(statement.body, signatures)
      );
    default:
      return assertNever(statement);
  }
}

function statementsCallError(
  statements: readonly Statement[],
  signatures: ReadonlyMap<string, number>
): string | null {
  for (const statement of statements) {
    const problem = statementCallError(statement, signatures);
    if (problem !== null) {
      return problem;
    }
  }
  return null;
}

function expressionCallError(
  expression: Expression,
  signatures: ReadonlyMap<string, number>
): string | null {
  switch (expression.kind) {
    case "call": {
      const expected = signatures.get(expression.function);
      if (expected !== undefined && expression.arguments.length !== expected) {
        return `function \`${expression.function}\` expects ${expected} arguments, received ${expression.arguments.length}`;
      }
      return expressionsCallError(expression.arguments, signatures);
    }
    case "struct":
      return expressionsCallError(
        expression.fields.map((field) => field.value),
        signatures
      );
    case "array":
      return expressionsCallError(expression.items, signatures);
    case "index":
      return expressionsCallError(
        [expression.value, expression.index],
        signatures
      );
    case "member":
      return expressionCallError(expression.value, signatures);
    case "unary":
      return expressionCallError(expression.operand, signatures);
    case "binary":
      return expressionsCallError(
        [expression.left, expression.right],
        signatures
      );
    case "conditional":
      return expressionsCallError(
        [expression.condition, expression.valueIfTrue, expression.valueIfFalse],
        signatures
      );
    case "literal":
    case "path":
      return null;
    default:
      return assertNever(expression);
  }
}

function expressionsCallError(
  expressions: readonly Expression[],
  signatures: ReadonlyMap<string, number>
): string | null {
  for (const expression of expressions) {
    const problem = expressionCallError(expression, signatures);
    if (problem !== null) {
      return problem;
    }
  }
  return null;
}

/** Loop iterations used by one user-function call. */
type LoopBudget = { iterations: number };

/** Statement outcome: the returned value, or null to continue. */
type Flow = EngineResult<Value | null>;

const CONTINUE: Flow = engineOk(null);

/** Expression runtime of one program execution. */
class ProgramRuntime implements ExpressionRuntime {
  readonly scopes: VariableScopes;
  private readonly context: ProgramContext;
  private readonly functions: FunctionRegistry;
  private readonly userFunctions: ReadonlyMap<string, FunctionDefinition>;

  constructor(
    context: ProgramContext,
    functions: FunctionRegistry,
    userFunctions: ReadonlyMap<string, FunctionDefinition>,
    scopes: VariableScopes
  ) {
    this.context = context;
    this.functions = functions;
    this.userFunctions = userFunctions;
    this.scopes = scopes;
  }

  userFunction(name: string): FunctionDefinition | undefined {
    return this.userFunctions.get(name);
  }

  resolvePath(path: string): EngineResult<Value> {
    if (path !== "$" && !path.startsWith("$.")) {
      const variable = this.scopes.resolve(path);
      if (variable !== null) {
        return fromValueResult(variable);
      }
    }
    return fromValueResult(this.context.resolvePath(path));
  }

  expressionResolver(expression: Expression): NamespaceResolver | null {
    const resolver = this.functions.expressionResolver(expression);
    if (resolver === null) {
      return null;
    }
    const root = expressionRootCall(expression);
    return root === null || this.userFunctions.has(root) ? null : resolver;
  }

  call(name: string, args: readonly Value[]): EngineResult<Value> {
    if (this.userFunctions.has(name)) {
      return executeUserFunction(this, name, args);
    }
    if (name === "runtime.set" || name === "cursor.set") {
      return runtimeFailure(`${name} requires mutable Program execution`);
    }
    return fromValueResult(this.functions.call(name, args));
  }

  /**
   * Statement-level evaluation: a statement whose whole expression is a
   * `runtime.set` / `cursor.set` call writes the context; anywhere else
   * those calls are errors.
   */
  evaluate(expression: Expression): EngineResult<Value> {
    if (expression.kind === "call") {
      const scope = contextScope(expression.function);
      if (scope !== null) {
        const args: Value[] = [];
        for (const argument of expression.arguments) {
          const value = evaluateExpression(argument, this);
          if (!value.ok) {
            return value;
          }
          args.push(value.value);
        }
        return this.setContext(expression.function, scope, args);
      }
    }
    return evaluateExpression(expression, this);
  }

  private setContext(
    name: string,
    scope: ContextScope,
    args: readonly Value[]
  ): EngineResult<Value> {
    const [pathValue, second, third] = args;
    if (pathValue === undefined || second === undefined || args.length > 3) {
      return runtimeFailure(
        `${name} expects a path and value, or a path, key, and value`
      );
    }
    if (pathValue.type !== "string") {
      return runtimeFailure("runtime.set path must be a string");
    }
    const path = contextPath(scope, pathValue.value);
    if (!path.ok) {
      return runtimeFailure(path.message);
    }
    if (third === undefined) {
      const written = this.context.setValue(scope, path.value, second);
      return written.ok
        ? engineOk(NULL_VALUE)
        : runtimeFailure(written.message);
    }
    if (second.type !== "string") {
      return runtimeFailure("runtime.set object key must be a string");
    }
    const written = this.context.setEntry(
      scope,
      path.value,
      second.value,
      third
    );
    return written.ok ? engineOk(NULL_VALUE) : runtimeFailure(written.message);
  }
}

function contextScope(name: string): ContextScope | null {
  switch (name) {
    case "runtime.set":
      return "run_context";
    case "cursor.set":
      return "cursor_context";
    default:
      return null;
  }
}

/** Rust `execute_user_function`. */
function executeUserFunction(
  runtime: ProgramRuntime,
  name: string,
  args: readonly Value[]
): EngineResult<Value> {
  const definition = runtime.userFunction(name);
  if (definition === undefined) {
    return runtimeFailure(`function is not defined: ${name}`);
  }
  if (args.length !== definition.parameters.length) {
    return runtimeFailure(
      `function \`${name}\` expects ${definition.parameters.length} arguments, received ${args.length}`
    );
  }
  const parameters = new Map<string, Value>();
  definition.parameters.forEach((parameter, index) => {
    parameters.set(parameter, args[index] ?? NULL_VALUE);
  });
  const entered = runtime.scopes.enterFunction(parameters);
  if (!entered.ok) {
    return runtimeFailure(entered.message);
  }
  const result = executeStatements(definition.body, runtime, { iterations: 0 });
  runtime.scopes.leaveFunction();
  if (!result.ok) {
    return result;
  }
  return engineOk(result.value ?? NULL_VALUE);
}

function executeStatements(
  statements: readonly Statement[],
  runtime: ProgramRuntime,
  budget: LoopBudget
): Flow {
  for (const statement of statements) {
    const flow = executeStatement(statement, runtime, budget);
    if (!flow.ok || flow.value !== null) {
      return flow;
    }
  }
  return CONTINUE;
}

function executeStatement(
  statement: Statement,
  runtime: ProgramRuntime,
  budget: LoopBudget
): Flow {
  switch (statement.kind) {
    case "declare": {
      const value = runtime.evaluate(statement.value);
      if (!value.ok) {
        return value;
      }
      return continueOrFail(
        runtime.scopes.declare(
          statement.declaration,
          statement.name,
          value.value
        )
      );
    }
    case "expression": {
      const value = runtime.evaluate(statement.expression);
      return value.ok ? CONTINUE : value;
    }
    case "assign": {
      const value = runtime.evaluate(statement.value);
      if (!value.ok) {
        return value;
      }
      return continueOrFail(runtime.scopes.assign(statement.path, value.value));
    }
    case "return":
      return executeReturn(statement.value, runtime);
    case "if": {
      const condition = runtime.evaluate(statement.condition);
      if (!condition.ok) {
        return condition;
      }
      if (condition.value.type !== "boolean") {
        return runtimeFailure("if condition must be boolean");
      }
      const branch = condition.value.value
        ? statement.thenBranch
        : statement.elseBranch;
      if (branch === null) {
        return CONTINUE;
      }
      runtime.scopes.pushScope();
      const flow = executeStatements(branch, runtime, budget);
      runtime.scopes.popScope();
      return flow;
    }
    case "for_each":
      return executeForEach(
        statement.variable,
        statement.iterable,
        statement.body,
        runtime,
        budget
      );
    default:
      return assertNever(statement);
  }
}

/** `return value`, or `return Err("message")` which raises. */
function executeReturn(expression: Expression, runtime: ProgramRuntime): Flow {
  if (expression.kind === "call" && expression.function === "Err") {
    const [argument] = expression.arguments;
    if (argument === undefined || expression.arguments.length !== 1) {
      return runtimeFailure("Err expects exactly one string message");
    }
    const message = runtime.evaluate(argument);
    if (!message.ok) {
      return message;
    }
    if (message.value.type !== "string") {
      return runtimeFailure("Err message must be a string");
    }
    return engineFail(raisedError(message.value.value));
  }
  return runtime.evaluate(expression);
}

function executeForEach(
  variable: string,
  iterableExpression: Expression,
  body: readonly Statement[],
  runtime: ProgramRuntime,
  budget: LoopBudget
): Flow {
  const iterable = runtime.evaluate(iterableExpression);
  if (!iterable.ok) {
    return iterable;
  }
  if (iterable.value.type !== "array") {
    return runtimeFailure("for loop iterable must be an array");
  }
  const items = iterable.value.items;
  if (items.length > MAX_PROGRAM_LOOP_ITERATIONS) {
    return runtimeFailure(
      `for loop input has ${items.length} items; maximum is ${MAX_PROGRAM_LOOP_ITERATIONS}`
    );
  }
  for (const item of items) {
    if (budget.iterations >= MAX_PROGRAM_LOOP_ITERATIONS) {
      return runtimeFailure(
        `program exceeded the maximum total for loop iterations (${MAX_PROGRAM_LOOP_ITERATIONS})`
      );
    }
    budget.iterations += 1;
    runtime.scopes.pushScope();
    runtime.scopes.bindLoopVariable(variable, item);
    const flow = executeStatements(body, runtime, budget);
    runtime.scopes.popScope();
    if (!flow.ok || flow.value !== null) {
      return flow;
    }
  }
  return CONTINUE;
}

function continueOrFail(result: ValueResult<null>): Flow {
  return result.ok ? CONTINUE : runtimeFailure(result.message);
}
