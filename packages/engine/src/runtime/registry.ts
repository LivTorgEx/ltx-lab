/**
 * Function registry (Rust `quantflow::FunctionRegistry`).
 *
 * - Native functions are registered under their full dotted name
 *   (`math.abs`) and receive evaluated argument values.
 * - Namespace resolvers (`ta`) handle every call `ta.<name>(...)` that has no
 *   exact native function. A resolver receives the raw syntax tree rooted at
 *   that call, including any surrounding member and index selection
 *   (`ta.ema(9)[1].value`), before any argument is evaluated, plus an
 *   evaluator for the subexpressions it chooses to evaluate.
 * - A registry may extend a parent: lookups check the registry first, then its
 *   parents. Hosts register the built-ins once and add per-run host functions
 *   in a child registry.
 */
import { compareCodePoints } from "../value/compare";
import { fail } from "../value/result";
import type { Expression } from "../syntax/ast";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type { EngineResult } from "./errors";

/** A host function; its error message becomes a runtime error. */
export type NativeFunction = (args: readonly Value[]) => ValueResult<Value>;

/** Evaluates subexpressions in the runtime that called a resolver. */
export interface ExpressionEvaluator {
  evaluate(expression: Expression): EngineResult<Value>;
}

/** Host resolver for a namespace such as `ta`; see the module comment. */
export type NamespaceResolver = (
  expression: Expression,
  evaluator: ExpressionEvaluator
) => EngineResult<Value>;

/**
 * The function called at the root of an expression, looking only through the
 * member and index selections around it: `ta.ema(9)[1].value` → `ta.ema`.
 */
export function expressionRootCall(expression: Expression): string | null {
  switch (expression.kind) {
    case "member":
    case "index":
      return expressionRootCall(expression.value);
    case "call":
      return expression.function;
    default:
      return null;
  }
}

export class FunctionRegistry {
  private readonly parent: FunctionRegistry | null;
  /** This registry followed by its parents, nearest first. */
  private readonly chain: readonly FunctionRegistry[];
  private readonly functions = new Map<string, NativeFunction>();
  private readonly namespaces = new Map<string, NamespaceResolver>();

  constructor(parent: FunctionRegistry | null = null) {
    this.parent = parent;
    this.chain = parent === null ? [this] : [this, ...parent.chain];
  }

  /** A child registry whose own entries take precedence over this one. */
  extend(): FunctionRegistry {
    return new FunctionRegistry(this);
  }

  /** Registers (or replaces) a native function. */
  register(name: string, fn: NativeFunction): void {
    this.functions.set(name, fn);
  }

  /** Registers (or replaces) the resolver for calls `<namespace>.<name>`. */
  registerNamespace(namespace: string, resolver: NamespaceResolver): void {
    this.namespaces.set(namespace, resolver);
  }

  /** The native function registered under `name`, here or in a parent. */
  get(name: string): NativeFunction | undefined {
    return this.functions.get(name) ?? this.parent?.get(name);
  }

  has(name: string): boolean {
    return this.get(name) !== undefined;
  }

  /**
   * The resolver for the call at the root of `expression`. An exact native
   * function takes precedence; otherwise the longest namespace that prefixes
   * the function name followed by `.` and at least one character wins.
   */
  expressionResolver(expression: Expression): NamespaceResolver | null {
    const name = expressionRootCall(expression);
    if (name === null || this.has(name)) {
      return null;
    }
    let best: NamespaceResolver | null = null;
    let bestLength = -1;
    for (const registry of this.chain) {
      for (const [namespace, resolver] of registry.namespaces) {
        if (
          namespace.length > bestLength &&
          name.length > namespace.length + 1 &&
          name.startsWith(namespace) &&
          name.charAt(namespace.length) === "."
        ) {
          best = resolver;
          bestLength = namespace.length;
        }
      }
    }
    return best;
  }

  /** Every registered function name, in code-point order. */
  functionNames(): string[] {
    const names = new Set<string>();
    for (const registry of this.chain) {
      for (const name of registry.functions.keys()) {
        names.add(name);
      }
    }
    return [...names].sort(compareCodePoints);
  }

  call(name: string, args: readonly Value[]): ValueResult<Value> {
    const fn = this.get(name);
    return fn === undefined
      ? fail(`function is not registered: ${name}`)
      : fn(args);
  }
}
