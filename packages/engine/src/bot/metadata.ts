/**
 * Bot program metadata (Rust `strategy_program::metadata::compile`), in the
 * live order:
 * 1. `// @program(timeframe=<seconds>)` and `// @secure_timeframes(...)`.
 * 2. Input declarations (`let x = input...(...)`); runs use their defaults.
 * 3. TA dependencies of the module declarations and of every function
 *    reachable from `main` or an annotated function.
 * 4. The `@on_indicator(<seconds>)` handlers.
 *
 * The requirements list the closed bars a run keeps per timeframe: for each
 * TA read `offset + max(period, whole-number parameters)` bars of its
 * timeframe, and at least one bar for every `@on_indicator` timeframe.
 */
import { inputDeclarations } from "../functions/inputs";
import { compileTaMetadata, taDirectives } from "../ta/resolver";
import { engineOk } from "../runtime/errors";
import type { InputDeclaration } from "../functions/inputs";
import type { EngineResult } from "../runtime/errors";
import type { Program } from "../syntax/ast";
import type { TaDependency, TaRequirement } from "../ta/context";
import type { TaIndicatorHandler } from "../ta/resolver";

export type BotProgramMetadata = {
  /** Timeframe of direct `ta.*` calls in seconds, or null without `@program`. */
  readonly timeframe: number | null;
  /** Timeframes a variable `ta.secure` timeframe may take. */
  readonly secureTimeframes: readonly number[];
  /** Input declarations in source order. */
  readonly inputs: readonly InputDeclaration[];
  /** Unique TA reads of the program. */
  readonly dependencies: readonly TaDependency[];
  /** `@on_indicator` handlers in source order. */
  readonly indicatorHandlers: readonly TaIndicatorHandler[];
  /** Closed bars to keep per timeframe, ascending by timeframe. */
  readonly requirements: readonly TaRequirement[];
};

/** The metadata of a parsed bot program; errors are `compile` errors. */
export function compileBotMetadata(
  program: Program
): EngineResult<BotProgramMetadata> {
  const directives = taDirectives(program);
  if (!directives.ok) {
    return directives;
  }
  const inputs = inputDeclarations(program);
  if (!inputs.ok) {
    return inputs;
  }
  const ta = compileTaMetadata(program);
  if (!ta.ok) {
    return ta;
  }
  return engineOk({
    timeframe: ta.value.timeframe,
    secureTimeframes: ta.value.secureTimeframes,
    inputs: inputs.value,
    dependencies: ta.value.dependencies,
    indicatorHandlers: ta.value.indicatorHandlers,
    requirements: ta.value.requirements,
  });
}
