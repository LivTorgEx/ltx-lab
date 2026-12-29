/**
 * Variable scopes of a running program (the variable half of Rust
 * `quantflow::runtime::ProgramRuntime`).
 *
 * - Module variables are the top-level `let`/`const` declarations. They live
 *   in the caller's map, so they persist between calls; `let` ones are
 *   mutable.
 * - Every user-function call gets its own frame: a stack of scopes whose
 *   first scope holds the parameters. Loops push one scope per iteration
 *   (holding the loop variable) and `if` branches push one scope per branch.
 * - Parameters and loop variables are immutable, as are `const` locals.
 * - A bare path looks in the current frame (innermost scope first), then in
 *   the module variables.
 *
 * Intentional differences from the live engine (not a parity port):
 * - Frames are lexical. Live bots keep one scope stack for all calls, so a
 *   called function could read and assign its caller's locals; here it sees
 *   only its own parameters and locals plus the module variables.
 * - `if` branches are block scopes, matching the static checker. Live bots
 *   declare branch locals in the enclosing scope, so `let x` after an `if`
 *   that declared `x` failed with "already declared".
 */
import { assignNested, followSegments } from "../value/path";
import { fail, ok } from "../value/result";
import type { DeclarationKind } from "../syntax/ast";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

/** Maximum number of active user-function calls. */
export const MAX_CALL_DEPTH = 64;

/** Module variables of one program; hosts keep this map between calls. */
export type ProgramVariables = Map<string, Value>;

type Scope = {
  readonly values: Map<string, Value>;
  readonly mutable: Set<string>;
};

type Frame = Scope[];

export class VariableScopes {
  private readonly moduleValues: ProgramVariables;
  private readonly mutableModuleNames: Set<string>;
  private readonly frames: Frame[] = [];

  constructor(
    moduleValues: ProgramVariables,
    mutableModuleNames: ReadonlySet<string>
  ) {
    this.moduleValues = moduleValues;
    this.mutableModuleNames = new Set(mutableModuleNames);
  }

  hasModuleVariable(name: string): boolean {
    return this.moduleValues.has(name);
  }

  /** Starts a call frame holding the parameters (immutable). */
  enterFunction(parameters: ReadonlyMap<string, Value>): ValueResult<null> {
    if (this.frames.length >= MAX_CALL_DEPTH) {
      return fail(
        `QuantFlow function calls exceed the maximum depth (${MAX_CALL_DEPTH})`
      );
    }
    this.frames.push([{ values: new Map(parameters), mutable: new Set() }]);
    return ok(null);
  }

  leaveFunction(): void {
    this.frames.pop();
  }

  /** Opens a block scope (loop iteration or `if` branch) in the frame. */
  pushScope(): void {
    this.currentFrame()?.push({ values: new Map(), mutable: new Set() });
  }

  popScope(): void {
    this.currentFrame()?.pop();
  }

  /**
   * `let`/`const`: a module variable when no function runs, otherwise a local
   * of the innermost scope, which must not already hold the name.
   */
  declare(
    kind: DeclarationKind,
    name: string,
    value: Value
  ): ValueResult<null> {
    const scope = this.innermostScope();
    if (scope === null) {
      this.moduleValues.set(name, value);
      if (kind === "let") {
        this.mutableModuleNames.add(name);
      }
      return ok(null);
    }
    if (scope.values.has(name)) {
      return fail(`local variable \`${name}\` is already declared`);
    }
    scope.values.set(name, value);
    if (kind === "let") {
      scope.mutable.add(name);
    }
    return ok(null);
  }

  /** Binds a loop variable (immutable) in the innermost scope. */
  bindLoopVariable(name: string, value: Value): void {
    const scope = this.innermostScope();
    if (scope === null) {
      this.moduleValues.set(name, value);
      return;
    }
    scope.values.set(name, value);
  }

  /**
   * `a.b.c = value`: the root is the nearest local holding `a`, otherwise a
   * module variable; nested keys create missing objects.
   */
  assign(path: string, value: Value): ValueResult<null> {
    const [root = "", ...rest] = path.split(".");
    if (root === "") {
      return fail("assignment target cannot be empty");
    }
    const target = this.assignmentTarget(root);
    if (!target.ok) {
      return target;
    }
    const { values, current } = target.value;
    if (rest.length === 0) {
      values.set(root, value);
      return ok(null);
    }
    const updated = assignNested(current, rest, value);
    if (!updated.ok) {
      return updated;
    }
    values.set(root, updated.value);
    return ok(null);
  }

  /**
   * A bare variable path such as `state.levels.0`, or null when its root is
   * not a variable (the caller then reads the host context).
   */
  resolve(path: string): ValueResult<Value> | null {
    const frame = this.currentFrame() ?? [];
    for (let index = frame.length - 1; index >= 0; index -= 1) {
      const scope = frame[index];
      const found = scope === undefined ? null : lookup(scope.values, path);
      if (found !== null) {
        return found;
      }
    }
    return lookup(this.moduleValues, path);
  }

  private currentFrame(): Frame | undefined {
    return this.frames[this.frames.length - 1];
  }

  private innermostScope(): Scope | null {
    const frame = this.currentFrame();
    return frame?.[frame.length - 1] ?? null;
  }

  private assignmentTarget(
    root: string
  ): ValueResult<{ values: Map<string, Value>; current: Value }> {
    const frame = this.currentFrame() ?? [];
    for (let index = frame.length - 1; index >= 0; index -= 1) {
      const scope = frame[index];
      const current = scope?.values.get(root);
      if (scope === undefined || current === undefined) {
        continue;
      }
      return scope.mutable.has(root)
        ? ok({ values: scope.values, current })
        : fail(`const variable \`${root}\` is immutable`);
    }
    const current = this.moduleValues.get(root);
    if (current === undefined) {
      return fail(`assignment root is not defined: ${root}`);
    }
    return this.mutableModuleNames.has(root)
      ? ok({ values: this.moduleValues, current })
      : fail(`const variable \`${root}\` is immutable`);
  }
}

/**
 * `path` in one scope: the exact name, or a path whose first segment names a
 * variable of the scope (`state.levels.0`); null when the scope has neither.
 */
function lookup(
  values: ReadonlyMap<string, Value>,
  path: string
): ValueResult<Value> | null {
  const exact = values.get(path);
  if (exact !== undefined) {
    return ok(exact);
  }
  const separator = path.indexOf(".");
  if (separator < 0) {
    return null;
  }
  const first = path.slice(0, separator);
  const start = values.get(first);
  return start === undefined
    ? null
    : followSegments(start, path, path.slice(separator + 1).split("."), first);
}
