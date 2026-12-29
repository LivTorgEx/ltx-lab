/**
 * Program-level static checks (Rust `quantflow::validation::program`
 * `validate_types`), plus the entry point that compilation plugs in.
 *
 * Function-form programs (with `fn` definitions, as every bot program):
 * - Outside functions only `let`/`const` declarations and
 *   `module.start("alias")` are allowed; module names are unique.
 * - `current_price` cannot be declared.
 * - Parameters and locals cannot shadow module variables or each other; a
 *   `for` variable cannot shadow any variable.
 * - A path must start at a declared variable, at `$`, or at `bot`,
 *   `market_decision` or `current_price`.
 * - Only `let` variables can be assigned; parameters, `for` variables and
 *   `const` variables are immutable.
 * - `if` branches and loop bodies are block scopes; after an `if`, a variable
 *   keeps its type only when every path gives it the same one.
 * - `fn f() -> Name:` must name a declared struct; each `return` value is
 *   checked against it.
 *
 * Intentional differences from the live checker (live rejects these valid
 * programs; the browser accepts them and stays sound):
 * - `root.field = value` needs an object `root` and keeps it one. Live gives
 *   `root` the type of `value`.
 * - A null sentinel is unknown where code may have replaced it: a function
 *   starts with the initializer types, except that a module `let x = null`
 *   some function stores another value in is unknown; a loop body's first
 *   iteration likewise sees a null the body replaces as unknown. Live keeps
 *   the null type.
 * - Each function and loop body is also checked with the types every call or
 *   iteration keeps (a type some store changes is unknown); after a loop
 *   those hold, since it may run zero times. A call to a program function
 *   resets the module variables it may store to these types. Live keeps the
 *   types from before the loop and ignores calls.
 *
 * Programs without functions (the script form) only get the type rules, the
 * `Err(...)` return rules and the rule that assigned roots are `let`
 * variables. They keep the live behaviour, except that a type a loop body
 * changes is unknown after the loop.
 */
import { assertNever } from "../assertNever";
import { fail, ok } from "../value/result";
import { declaredStructs, structSchema } from "./declarations";
import { NO_LOCATIONS, locateProgram } from "./locate";
import { checkFail, checkOk } from "./result";
import { collectNamedTypes, validateSchemaValue } from "./schema";
import { validateExpression } from "./structs";
import { expressionType } from "./types";
import type { ProgramAnalyzer, ReturnValueCheck } from "../runtime/execution";
import type {
  DeclarationKind,
  Expression,
  ForEachStatement,
  FunctionDefinition,
  Program,
  Statement,
} from "../syntax/ast";
import type { DeclaredStruct } from "./declarations";
import type { LocatedNode, ProgramLocations } from "./locate";
import type { CheckError, CheckResult } from "./result";
import type { FieldSchema, NamedTypes, ObjectSchema } from "./schema";
import type { ExpressionType } from "./types";

/** What the static checks derive from a valid program. */
export type CheckedProgram = {
  /** The struct declarations, with field schemas in source order. */
  readonly structs: readonly DeclaredStruct[];
  /** Result checks per function declared as `fn name(...) -> Struct:`. */
  readonly returnChecks: ReadonlyMap<string, ReturnValueCheck>;
};

/** Roots a function-form program may read without declaring them. */
const HOST_ROOTS: ReadonlySet<string> = new Set([
  "bot",
  "market_decision",
  "current_price",
]);

const CURRENT_PRICE_DECLARED =
  "`current_price` is a read-only runtime variable and cannot be declared";

/**
 * Runs the static checks of Rust `compile_parsed_program` that follow the
 * metadata, `fn main` and call-arity checks: struct declarations, then the
 * type and function-form rules. With `source` (the text `program` was parsed
 * from) an error carries the byte offset of the failing line.
 */
export function checkProgram(
  program: Program,
  source?: string
): CheckResult<CheckedProgram> {
  const locations =
    source === undefined ? NO_LOCATIONS : locateProgram(source, program);
  const structs = declaredStructs(program, locations);
  if (!structs.ok) {
    return structs;
  }
  const typed = validateTypes(program, structs.value, locations);
  if (!typed.ok) {
    return typed;
  }
  const returnChecks = new Map<string, ReturnValueCheck>();
  for (const definition of program.functions) {
    const name = definition.returnType;
    const declared = structs.value.find((candidate) => candidate.name === name);
    if (declared !== undefined) {
      const schema = structSchema(declared);
      returnChecks.set(definition.name, (value) =>
        validateSchemaValue(value, schema)
      );
    }
  }
  return checkOk({ structs: structs.value, returnChecks });
}

/**
 * `checkProgram` as a compile `analyze` hook. The hook has no source, so the
 * error is the message alone.
 */
export const analyzeProgram: ProgramAnalyzer = (program) => {
  const checked = checkProgram(program);
  return checked.ok ? ok(checked.value) : fail(checked.error.message);
};

/** Rust `validate_types`. */
export function validateTypes(
  program: Program,
  structs: readonly DeclaredStruct[],
  locations: ProgramLocations = NO_LOCATIONS
): CheckResult<null> {
  const schemas: { readonly name: string; readonly schema: ObjectSchema }[] =
    [];
  const namedTypes = new Map<string, ObjectSchema>();
  for (const [index, declared] of structs.entries()) {
    const schema = structSchema(declared);
    schemas.push({ name: declared.name, schema });
    const problem = collectNamedTypes(schema, namedTypes);
    if (problem !== null) {
      const definition = program.structs[index];
      return checkFail({
        message: problem,
        offset:
          definition === undefined ? null : locations.offsetOf(definition),
      });
    }
  }
  const checker = new TypeChecker(
    structs.length > 0 ? namedTypes : null,
    locations
  );
  return program.functions.length > 0
    ? checker.functionProgram(program, schemas)
    : checker.scriptStatements(program.statements, new Map(), new Set());
}

/** Rust `merge_variable_types`: keeps the types both sides agree on. */
function mergeVariableTypes(
  left: ReadonlyMap<string, ExpressionType>,
  right: ReadonlyMap<string, ExpressionType>
): Map<string, ExpressionType> {
  const merged = new Map<string, ExpressionType>();
  for (const [name, type] of left) {
    if (right.get(name) === type) {
      merged.set(name, type);
    }
  }
  return merged;
}

function rootOf(path: string): string {
  const dot = path.indexOf(".");
  return dot < 0 ? path : path.slice(0, dot);
}

/** The variables a function body can see, and which of them are mutable. */
type FunctionScope = {
  readonly modules: ReadonlyMap<string, DeclarationKind>;
  readonly variables: Map<string, ExpressionType>;
  readonly locals: Set<string>;
  readonly mutables: Set<string>;
  /** The declared return struct, or null. */
  readonly returns: FieldSchema | null;
  readonly pass: TypePass;
};

/**
 * One walk over function bodies. A strict pass stops at the first problem.
 * A tolerant pass ignores problems and only follows the types; it finds the
 * types that hold across calls and loop iterations.
 */
type TypePass = {
  readonly strict: boolean;
  /** The types module variables have whenever a function can run. */
  readonly moduleTypes: ReadonlyMap<string, ExpressionType>;
  /**
   * For each program function, the module variables it or a function it
   * calls may assign.
   */
  readonly stores: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The type of the values stored in each module variable; null when they
   * differ or one is unknown.
   */
  readonly stored: Map<string, ExpressionType | null>;
  /** The last entry and result of each loop's `loopTypes` in this pass. */
  readonly loops: Map<ForEachStatement, LoopTypes>;
};

type LoopTypes = {
  readonly entry: ReadonlyMap<string, ExpressionType>;
  readonly types: ReadonlyMap<string, ExpressionType>;
};

class TypeChecker {
  private readonly types: NamedTypes | null;
  private readonly locations: ProgramLocations;

  constructor(types: NamedTypes | null, locations: ProgramLocations) {
    this.types = types;
    this.locations = locations;
  }

  /** Rust `validate_function_program`. */
  functionProgram(
    program: Program,
    schemas: readonly { readonly name: string; readonly schema: ObjectSchema }[]
  ): CheckResult<null> {
    const modules = new Map<string, DeclarationKind>();
    const moduleTypes = new Map<string, ExpressionType>();
    for (const statement of program.statements) {
      if (statement.kind !== "declare") {
        if (isModuleStart(statement)) {
          continue;
        }
        return this.failAt(
          statement,
          "function-form programs only allow module-level declarations and module.start outside functions"
        );
      }
      const { name, value } = statement;
      if (name === "current_price") {
        return this.failAt(statement, CURRENT_PRICE_DECLARED);
      }
      const problem =
        undeclaredRootError(value, modules, new Set()) ??
        (modules.has(name)
          ? `module variable \`${name}\` is already declared`
          : null);
      modules.set(name, statement.declaration);
      const typeProblem =
        problem ?? validateExpression(value, null, this.types, moduleTypes);
      if (typeProblem !== null) {
        return this.failAt(statement, typeProblem);
      }
      const valueType = expressionType(value, moduleTypes);
      if (valueType !== null) {
        moduleTypes.set(name, valueType);
      }
    }

    const stores = moduleStores(program, modules);
    const acrossCalls = this.moduleTypesAcrossCalls(
      program,
      modules,
      moduleTypes,
      stores
    );
    // The first call sees the initializer values; a null sentinel some
    // function replaces is unknown (live keeps it null).
    const firstCall = withoutReplacedNulls(moduleTypes, acrossCalls);
    const starts =
      firstCall.size === acrossCalls.size
        ? [firstCall]
        : [firstCall, acrossCalls];
    const pass: TypePass = {
      strict: true,
      moduleTypes: acrossCalls,
      stores,
      stored: new Map(),
      loops: new Map(),
    };
    for (const definition of program.functions) {
      const failure = (message: string): CheckResult<null> =>
        this.failAt(definition, message);
      let returns: FieldSchema | null = null;
      if (definition.returnType !== null) {
        const returnType = definition.returnType;
        const declared = schemas.find((entry) => entry.name === returnType);
        if (declared === undefined) {
          return failure(
            `function \`${definition.name}\` returns unknown struct \`${returnType}\``
          );
        }
        returns = declared.schema;
      }
      const seen = new Set<string>();
      for (const parameter of definition.parameters) {
        if (modules.has(parameter)) {
          return failure(
            `function parameter \`${parameter}\` shadows a module variable`
          );
        }
        if (seen.has(parameter)) {
          return failure(
            `function parameter \`${parameter}\` is declared more than once`
          );
        }
        seen.add(parameter);
      }
      // Checked with the first-call types and with the types every call
      // keeps (differs from live).
      for (const start of starts) {
        const checked = this.functionStatements(
          definition.body,
          bodyScope(definition, modules, returns, pass, start)
        );
        if (!checked.ok) {
          return checked;
        }
      }
    }
    return checkOk(null);
  }

  /**
   * The module types every call of a function starts with (differs from
   * live): a variable keeps its initializer type while every value the
   * functions store in it has that type. Tolerant passes repeat until no
   * type is lost.
   */
  private moduleTypesAcrossCalls(
    program: Program,
    modules: ReadonlyMap<string, DeclarationKind>,
    initial: ReadonlyMap<string, ExpressionType>,
    stores: ReadonlyMap<string, ReadonlySet<string>>
  ): ReadonlyMap<string, ExpressionType> {
    let moduleTypes = initial;
    for (;;) {
      const pass: TypePass = {
        strict: false,
        moduleTypes,
        stores,
        stored: new Map(),
        loops: new Map(),
      };
      for (const definition of program.functions) {
        this.functionStatements(
          definition.body,
          bodyScope(definition, modules, null, pass, moduleTypes)
        );
      }
      const kept = new Map<string, ExpressionType>();
      for (const [name, type] of moduleTypes) {
        const stored = pass.stored.get(name);
        if (stored === undefined || stored === type) {
          kept.set(name, type);
        }
      }
      if (kept.size === moduleTypes.size) {
        return moduleTypes;
      }
      moduleTypes = kept;
    }
  }

  /** Rust `validate_function_statements`. */
  private functionStatements(
    statements: readonly Statement[],
    scope: FunctionScope
  ): CheckResult<null> {
    for (const statement of statements) {
      const checked = this.functionStatement(statement, scope);
      if (!checked.ok) {
        return checked;
      }
    }
    return checkOk(null);
  }

  private functionStatement(
    statement: Statement,
    scope: FunctionScope
  ): CheckResult<null> {
    const { modules, variables, locals, mutables, pass } = scope;
    // A called function may store other values in module variables.
    for (const name of calledStores(statement, pass.stores)) {
      if (variables.get(name) !== pass.moduleTypes.get(name)) {
        variables.delete(name);
      }
    }
    const roots = (expression: Expression): string | null =>
      undeclaredRootError(expression, modules, locals);
    const types = (
      expression: Expression,
      expected: FieldSchema | null
    ): string | null =>
      validateExpression(expression, expected, this.types, variables);
    // A tolerant pass goes on after a problem, so the walk below must keep
    // following the types after every problem it ignores.
    const halt = (problem: string | null): CheckResult<null> | null =>
      problem !== null && pass.strict ? this.failAt(statement, problem) : null;
    switch (statement.kind) {
      case "declare": {
        const { name, value } = statement;
        const halted = halt(
          (name === "current_price" ? CURRENT_PRICE_DECLARED : null) ??
            (modules.has(name) || locals.has(name)
              ? `local variable \`${name}\` is already declared or shadows a module variable`
              : null) ??
            roots(value) ??
            types(value, null)
        );
        if (halted !== null) {
          return halted;
        }
        locals.add(name);
        if (statement.declaration === "let") {
          mutables.add(name);
        }
        setOrDelete(variables, name, expressionType(value, variables));
        return checkOk(null);
      }
      case "expression":
        return (
          halt(
            roots(statement.expression) ?? types(statement.expression, null)
          ) ?? checkOk(null)
        );
      case "return":
        return (
          halt(
            roots(statement.value) ?? types(statement.value, scope.returns)
          ) ?? checkOk(null)
        );
      case "assign": {
        const { path, value } = statement;
        const problem = roots(value) ?? types(value, null);
        if (path.startsWith("$.")) {
          return halt(problem) ?? checkOk(null);
        }
        const root = rootOf(path);
        const moduleKind = modules.get(root);
        const rootType = variables.get(root);
        const halted = halt(
          problem ??
            ((locals.has(root) && !mutables.has(root)) || moduleKind === "const"
              ? `const variable \`${root}\` is immutable and cannot be assigned`
              : null) ??
            (moduleKind === undefined && !locals.has(root)
              ? `assignment target \`${path}\` is not a declared \`let\` variable`
              : null) ??
            (root !== path && rootType !== undefined && rootType !== "object"
              ? `cannot assign through non-object \`${root}\` (${rootType})`
              : null)
        );
        if (halted !== null) {
          return halted;
        }
        if (root !== path) {
          // Assigning through `root.field` only succeeds on an object, which
          // stays one, so it stores no new type (live gives `root` the type
          // of `value`).
          variables.set(root, "object");
          return checkOk(null);
        }
        const stored = expressionType(value, variables);
        setOrDelete(variables, root, stored);
        if (moduleKind !== undefined) {
          const previous = pass.stored.get(root);
          pass.stored.set(
            root,
            previous === undefined || previous === stored ? stored : null
          );
        }
        return checkOk(null);
      }
      case "if": {
        const halted = halt(
          roots(statement.condition) ?? types(statement.condition, null)
        );
        if (halted !== null) {
          return halted;
        }
        const thenScope = branchScope(scope);
        const thenChecked = this.functionStatements(
          statement.thenBranch,
          thenScope
        );
        if (!thenChecked.ok) {
          return thenChecked;
        }
        let merged: Map<string, ExpressionType>;
        if (statement.elseBranch === null) {
          merged = mergeVariableTypes(variables, thenScope.variables);
        } else {
          const elseScope = branchScope(scope);
          const elseChecked = this.functionStatements(
            statement.elseBranch,
            elseScope
          );
          if (!elseChecked.ok) {
            return elseChecked;
          }
          merged = mergeVariableTypes(thenScope.variables, elseScope.variables);
        }
        replaceTypes(variables, merged);
        return checkOk(null);
      }
      case "for_each": {
        const { variable, iterable } = statement;
        const iterableType = expressionType(iterable, variables);
        const halted = halt(
          roots(iterable) ??
            types(iterable, null) ??
            (iterableType !== null && iterableType !== "array"
              ? "for loop iterable must be an array"
              : null) ??
            (modules.has(variable) || locals.has(variable)
              ? `for loop variable \`${variable}\` shadows an existing variable`
              : null)
        );
        if (halted !== null) {
          return halted;
        }
        const everyIteration = this.loopTypes(statement, scope);
        if (pass.strict) {
          // The body is checked with the first iteration's types, where a
          // null sentinel the body replaces is unknown, and with the types
          // every iteration keeps (live checks the first only).
          const firstIteration = withoutReplacedNulls(
            variables,
            everyIteration
          );
          const starts =
            firstIteration.size === everyIteration.size
              ? [firstIteration]
              : [firstIteration, everyIteration];
          for (const start of starts) {
            const checked = this.functionStatements(
              statement.body,
              loopScope(scope, start, variable, pass)
            );
            if (!checked.ok) {
              return checked;
            }
          }
        }
        // The loop may run zero times (live keeps the types from before the
        // loop).
        replaceTypes(variables, everyIteration);
        return checkOk(null);
      }
      default:
        return assertNever(statement);
    }
  }

  /**
   * The types that hold at the start of every iteration and after the loop
   * (differs from live). Tolerant walks drop the types the body changes
   * until the rest is stable; from the third walk on, every variable the
   * body assigns is dropped, so a loop needs at most four walks. A loop met
   * again with fewer known types (an outer loop's later walk) starts from
   * its last result, so nested loops do not multiply their walks.
   */
  private loopTypes(
    statement: ForEachStatement,
    scope: FunctionScope
  ): ReadonlyMap<string, ExpressionType> {
    const { pass, variables } = scope;
    const tolerant: TypePass = pass.strict ? { ...pass, strict: false } : pass;
    const last = pass.loops.get(statement);
    if (last !== undefined && sameTypes(variables, last.entry)) {
      return last.types;
    }
    let entry =
      last !== undefined && withinTypes(variables, last.entry)
        ? mergeVariableTypes(variables, last.types)
        : new Map(variables);
    for (let walk = 1; ; walk += 1) {
      const body = loopScope(scope, entry, statement.variable, tolerant);
      this.functionStatements(statement.body, body);
      const merged = mergeVariableTypes(entry, body.variables);
      if (merged.size === entry.size) {
        pass.loops.set(statement, { entry: new Map(variables), types: entry });
        return entry;
      }
      if (walk >= 2) {
        for (const name of assignedRoots(statement.body)) {
          merged.delete(name);
        }
      }
      entry = merged;
    }
  }

  /** Rust `validate_statements` for programs without functions. */
  scriptStatements(
    statements: readonly Statement[],
    variables: Map<string, ExpressionType>,
    mutables: Set<string>
  ): CheckResult<null> {
    for (const statement of statements) {
      const checked = this.scriptStatement(statement, variables, mutables);
      if (!checked.ok) {
        return checked;
      }
    }
    return checkOk(null);
  }

  private scriptStatement(
    statement: Statement,
    variables: Map<string, ExpressionType>,
    mutables: Set<string>
  ): CheckResult<null> {
    const types = (expression: Expression): string | null =>
      validateExpression(expression, null, this.types, variables);
    switch (statement.kind) {
      case "declare": {
        const { name, value } = statement;
        if (variables.has(name)) {
          return this.failAt(
            statement,
            `local variable \`${name}\` is already declared`
          );
        }
        const problem = types(value);
        if (problem !== null) {
          return this.failAt(statement, problem);
        }
        if (statement.declaration === "let") {
          mutables.add(name);
        } else {
          mutables.delete(name);
        }
        setOrDelete(variables, name, expressionType(value, variables));
        return checkOk(null);
      }
      case "expression":
        return this.passes(statement, types(statement.expression));
      case "assign": {
        const problem = types(statement.value);
        if (problem !== null) {
          return this.failAt(statement, problem);
        }
        const path = statement.path.startsWith("$.")
          ? statement.path.slice(2)
          : statement.path;
        if (!path.startsWith("$")) {
          const root = rootOf(path);
          if (!mutables.has(root)) {
            return this.failAt(
              statement,
              `const variable \`${root}\` is immutable and cannot be assigned`
            );
          }
        }
        setOrDelete(
          variables,
          path,
          expressionType(statement.value, variables)
        );
        return checkOk(null);
      }
      case "return": {
        const value = statement.value;
        if (value.kind === "call" && value.function === "Err") {
          const message = value.arguments[0];
          if (value.arguments.length !== 1 || message === undefined) {
            return this.failAt(
              statement,
              "Err expects exactly one string message"
            );
          }
          const problem = types(message);
          if (problem !== null) {
            return this.failAt(statement, problem);
          }
          const messageType = expressionType(message, variables);
          return this.passes(
            statement,
            messageType !== null && messageType !== "string"
              ? "Err message must be a string"
              : null
          );
        }
        return this.passes(statement, types(value));
      }
      case "if": {
        const problem = types(statement.condition);
        if (problem !== null) {
          return this.failAt(statement, problem);
        }
        const thenVariables = new Map(variables);
        const thenChecked = this.scriptStatements(
          statement.thenBranch,
          thenVariables,
          new Set(mutables)
        );
        if (!thenChecked.ok) {
          return thenChecked;
        }
        let merged: Map<string, ExpressionType>;
        if (statement.elseBranch === null) {
          merged = mergeVariableTypes(variables, thenVariables);
        } else {
          const elseVariables = new Map(variables);
          const elseChecked = this.scriptStatements(
            statement.elseBranch,
            elseVariables,
            new Set(mutables)
          );
          if (!elseChecked.ok) {
            return elseChecked;
          }
          merged = mergeVariableTypes(thenVariables, elseVariables);
        }
        variables.clear();
        for (const [name, type] of merged) {
          variables.set(name, type);
        }
        return checkOk(null);
      }
      case "for_each": {
        const problem = types(statement.iterable);
        if (problem !== null) {
          return this.failAt(statement, problem);
        }
        const iterableType = expressionType(statement.iterable, variables);
        if (iterableType !== null && iterableType !== "array") {
          return this.failAt(statement, "for loop iterable must be an array");
        }
        const bodyVariables = new Map(variables);
        bodyVariables.delete(statement.variable);
        const bodyMutables = new Set(mutables);
        bodyMutables.delete(statement.variable);
        const checked = this.scriptStatements(
          statement.body,
          bodyVariables,
          bodyMutables
        );
        if (!checked.ok) {
          return checked;
        }
        // The loop may run zero times (live keeps the types from before the
        // loop).
        replaceTypes(variables, mergeVariableTypes(variables, bodyVariables));
        return checkOk(null);
      }
      default:
        return assertNever(statement);
    }
  }

  private passes(node: LocatedNode, problem: string | null): CheckResult<null> {
    return problem === null ? checkOk(null) : this.failAt(node, problem);
  }

  private failAt(node: LocatedNode, message: string): CheckResult<null> {
    const error: CheckError = {
      message,
      offset: this.locations.offsetOf(node),
    };
    return checkFail(error);
  }
}

/**
 * The scope a function body starts with: module variables have the `start`
 * types, parameters are unknown.
 */
function bodyScope(
  definition: FunctionDefinition,
  modules: ReadonlyMap<string, DeclarationKind>,
  returns: FieldSchema | null,
  pass: TypePass,
  start: ReadonlyMap<string, ExpressionType>
): FunctionScope {
  const variables = new Map(start);
  for (const parameter of definition.parameters) {
    variables.delete(parameter);
  }
  return {
    modules,
    variables,
    locals: new Set(definition.parameters),
    mutables: new Set(),
    returns,
    pass,
  };
}

/** A copy of the scope for an `if` branch. */
function branchScope(scope: FunctionScope): FunctionScope {
  return {
    modules: scope.modules,
    variables: new Map(scope.variables),
    locals: new Set(scope.locals),
    mutables: new Set(scope.mutables),
    returns: scope.returns,
    pass: scope.pass,
  };
}

/** A loop body scope starting with `types`, with the loop variable bound. */
function loopScope(
  scope: FunctionScope,
  types: ReadonlyMap<string, ExpressionType>,
  variable: string,
  pass: TypePass
): FunctionScope {
  const variables = new Map(types);
  variables.delete(variable);
  const locals = new Set(scope.locals);
  locals.add(variable);
  return {
    modules: scope.modules,
    variables,
    locals,
    mutables: new Set(scope.mutables),
    returns: scope.returns,
    pass,
  };
}

function replaceTypes(
  variables: Map<string, ExpressionType>,
  types: ReadonlyMap<string, ExpressionType>
): void {
  variables.clear();
  for (const [name, type] of types) {
    variables.set(name, type);
  }
}

/** Whether every type in `inner` is the same in `outer`. */
function withinTypes(
  inner: ReadonlyMap<string, ExpressionType>,
  outer: ReadonlyMap<string, ExpressionType>
): boolean {
  for (const [name, type] of inner) {
    if (outer.get(name) !== type) {
      return false;
    }
  }
  return true;
}

function sameTypes(
  left: ReadonlyMap<string, ExpressionType>,
  right: ReadonlyMap<string, ExpressionType>
): boolean {
  return left.size === right.size && withinTypes(left, right);
}

/**
 * `types` without the null entries that `kept` (the types every call or
 * iteration keeps) has dropped: a null sentinel the code replaces.
 */
function withoutReplacedNulls(
  types: ReadonlyMap<string, ExpressionType>,
  kept: ReadonlyMap<string, ExpressionType>
): Map<string, ExpressionType> {
  const result = new Map(types);
  for (const [name, type] of types) {
    if (type === "null" && !kept.has(name)) {
      result.delete(name);
    }
  }
  return result;
}

/**
 * For each function, the module variables that it or a function it calls
 * may assign as a whole (`name = value`).
 */
function moduleStores(
  program: Program,
  modules: ReadonlyMap<string, DeclarationKind>
): Map<string, Set<string>> {
  type Effects = {
    readonly assigned: Set<string>;
    readonly called: Set<string>;
  };
  const effects = new Map<string, Effects>();
  const bodies: {
    readonly own: Effects;
    readonly body: readonly Statement[];
  }[] = [];
  for (const definition of program.functions) {
    const own = effects.get(definition.name) ?? {
      assigned: new Set<string>(),
      called: new Set<string>(),
    };
    effects.set(definition.name, own);
    bodies.push({ own, body: definition.body });
  }
  for (const { own, body } of bodies) {
    for (const statement of allStatements(body)) {
      if (statement.kind === "assign" && modules.has(statement.path)) {
        own.assigned.add(statement.path);
      }
      for (const expression of ownExpressions(statement)) {
        collectCalls(expression, effects, own.called);
      }
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const { assigned, called } of effects.values()) {
      for (const callee of called) {
        for (const variable of effects.get(callee)?.assigned ?? []) {
          if (!assigned.has(variable)) {
            assigned.add(variable);
            changed = true;
          }
        }
      }
    }
  }
  const stores = new Map<string, Set<string>>();
  for (const [name, { assigned }] of effects) {
    stores.set(name, assigned);
  }
  return stores;
}

/** The module variables the functions a statement calls may assign. */
function calledStores(
  statement: Statement,
  stores: ReadonlyMap<string, ReadonlySet<string>>
): Set<string> {
  const called = new Set<string>();
  for (const expression of ownExpressions(statement)) {
    collectCalls(expression, stores, called);
  }
  const assigned = new Set<string>();
  for (const callee of called) {
    for (const variable of stores.get(callee) ?? []) {
      assigned.add(variable);
    }
  }
  return assigned;
}

/** The roots of every assignment in `statements`, nested blocks included. */
function assignedRoots(statements: readonly Statement[]): Set<string> {
  const roots = new Set<string>();
  for (const statement of allStatements(statements)) {
    if (statement.kind === "assign" && !statement.path.startsWith("$")) {
      roots.add(rootOf(statement.path));
    }
  }
  return roots;
}

/** `statements` and the statements of their nested blocks. */
function allStatements(statements: readonly Statement[]): Statement[] {
  const all: Statement[] = [];
  const visit = (block: readonly Statement[]): void => {
    for (const statement of block) {
      all.push(statement);
      switch (statement.kind) {
        case "if":
          visit(statement.thenBranch);
          visit(statement.elseBranch ?? []);
          break;
        case "for_each":
          visit(statement.body);
          break;
        case "declare":
        case "assign":
        case "return":
        case "expression":
          break;
        default:
          assertNever(statement);
      }
    }
  };
  visit(statements);
  return all;
}

/** The expressions a statement evaluates itself (not its nested blocks). */
function ownExpressions(statement: Statement): readonly Expression[] {
  switch (statement.kind) {
    case "declare":
    case "assign":
    case "return":
      return [statement.value];
    case "expression":
      return [statement.expression];
    case "if":
      return [statement.condition];
    case "for_each":
      return [statement.iterable];
    default:
      return assertNever(statement);
  }
}

/** Adds the names of the program functions `expression` calls to `called`. */
function collectCalls(
  expression: Expression,
  functions: { has(name: string): boolean },
  called: Set<string>
): void {
  const visit = (expressions: readonly Expression[]): void => {
    for (const child of expressions) {
      collectCalls(child, functions, called);
    }
  };
  switch (expression.kind) {
    case "call":
      if (functions.has(expression.function)) {
        called.add(expression.function);
      }
      visit(expression.arguments);
      return;
    case "struct":
      visit(expression.fields.map((field) => field.value));
      return;
    case "array":
      visit(expression.items);
      return;
    case "index":
      visit([expression.value, expression.index]);
      return;
    case "member":
      visit([expression.value]);
      return;
    case "unary":
      visit([expression.operand]);
      return;
    case "binary":
      visit([expression.left, expression.right]);
      return;
    case "conditional":
      visit([
        expression.condition,
        expression.valueIfTrue,
        expression.valueIfFalse,
      ]);
      return;
    case "literal":
    case "path":
      return;
    default:
      assertNever(expression);
  }
}

function setOrDelete(
  variables: Map<string, ExpressionType>,
  name: string,
  type: ExpressionType | null
): void {
  if (type === null) {
    variables.delete(name);
  } else {
    variables.set(name, type);
  }
}

/** A top-level `module.start("alias")` call. */
function isModuleStart(statement: Statement): boolean {
  if (statement.kind !== "expression") {
    return false;
  }
  const call = statement.expression;
  const alias = call.kind === "call" ? call.arguments[0] : undefined;
  return (
    call.kind === "call" &&
    call.function === "module.start" &&
    call.arguments.length === 1 &&
    alias !== undefined &&
    alias.kind === "literal" &&
    alias.literal.kind === "string"
  );
}

/**
 * Rust `validate_function_expression_paths`: every path that does not start
 * with `$` must start at a module variable, a visible local or a host root.
 */
function undeclaredRootError(
  expression: Expression,
  modules: ReadonlyMap<string, DeclarationKind>,
  locals: ReadonlySet<string>
): string | null {
  const nested = (expressions: readonly Expression[]): string | null => {
    for (const child of expressions) {
      const problem = undeclaredRootError(child, modules, locals);
      if (problem !== null) {
        return problem;
      }
    }
    return null;
  };
  switch (expression.kind) {
    case "path": {
      if (expression.path.startsWith("$")) {
        return null;
      }
      const root = rootOf(expression.path);
      return modules.has(root) || locals.has(root) || HOST_ROOTS.has(root)
        ? null
        : `function-form expression references undeclared variable \`${root}\``;
    }
    case "call":
      return nested(expression.arguments);
    case "struct":
      return nested(expression.fields.map((field) => field.value));
    case "array":
      return nested(expression.items);
    case "index":
      return nested([expression.value, expression.index]);
    case "member":
      return nested([expression.value]);
    case "unary":
      return nested([expression.operand]);
    case "binary":
      return nested([expression.left, expression.right]);
    case "conditional":
      return nested([
        expression.condition,
        expression.valueIfTrue,
        expression.valueIfFalse,
      ]);
    case "literal":
      return null;
    default:
      return assertNever(expression);
  }
}
