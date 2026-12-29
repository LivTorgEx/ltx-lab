/**
 * Runs the handlers of a compiled bot program against a host (Rust
 * `evaluate_bot_program`, `evaluate_bot_signal_handler`,
 * `evaluate_bot_indicator_handler`, `evaluate_bot_event_handler`,
 * `evaluate_bot_action_handler` and the live bot dispatch around them).
 *
 * Every run builds a fresh `$` context from the host (configuration and
 * current price), registers the bot host functions for that run, calls the
 * handler with its event data, if any, as the argument and collects its
 * effects. The runner never changes the host: the caller applies the returned
 * actions, grid effects and margins.
 *
 * Live rules kept:
 * - `main()` is the bot's initialization: the host runs it once when the
 *   bot starts, with no argument. Every signal runs `@on_signal(signal)`.
 * - Module variables persist across runs (`main`, `@on_signal`, indicator,
 *   event and action handlers share them) and keep the assignments made
 *   before a handler failed.
 * - A failed run returns no actions: its effects are discarded.
 * - Grid actions and `position.set_margin` are allowed only in `main`,
 *   `@on_signal` and `@on_action`; elsewhere they make the run fail.
 * - `@on_signal` only keeps grid starts on the sides allowed by both the bot
 *   direction and the signal direction.
 * - Direct `ta.*` calls read the `@program(timeframe)` context in every
 *   handler. The caller advances the TA contexts (all timeframes of a bar
 *   close first) and then runs the indicator handlers in ascending timeframe
 *   order.
 * - `$.market_decision` is None: candle runs have no market decisions.
 */
import { createBuiltinRegistry } from "../functions";
import { rustDebugString } from "../functions/arguments";
import { ValueProgramContext } from "../runtime/context";
import { runtimeError } from "../runtime/errors";
import { registerTaNamespace } from "../ta/resolver";
import { toJson } from "../value/json";
import { ok } from "../value/result";
import { NULL_VALUE } from "../value/value";
import { assertNever } from "../assertNever";
import { ProgramEffectsCollector } from "./actions";
import { buildBotContext, hostSymbolResolver } from "./context";
import { executionDirections } from "./grid";
import { eventAnnotationName } from "./handlers";
import {
  actionValuesValue,
  orderUpdateValue,
  positionEventValue,
  signalValue,
} from "./payloads";
import type { DatetimeClock } from "../functions/datetime";
import type { SymbolMetadataResolver } from "../functions/symbol";
import type { EngineError } from "../runtime/errors";
import type { FunctionRegistry } from "../runtime/registry";
import type { ProgramVariables } from "../runtime/scopes";
import type { TaContextLookup, TaIndicatorHandler } from "../ta/resolver";
import type { JsonObject, JsonValue } from "../value/json";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  BotAction,
  EvaluationScope,
  ProgramAlertSeverity,
  ProgramEffects,
} from "./actions";
import type { BotProgram } from "./compile";
import type { GridAction, GridUpdateAction } from "./grid";
import type {
  BotHost,
  BotPositionSnapshot,
  PositionMarginAction,
  PositionSide,
} from "./host";
import type { BotOrderUpdate, BotSignal } from "./payloads";

export type BotRunnerOptions = {
  /** The bot state the programs read; the runner never changes it. */
  readonly host: BotHost;
  /** The current TA context per timeframe (a `TaState` fits). */
  readonly ta: TaContextLookup;
  /** Milliseconds of `datetime.now()`: the simulated bar time. */
  readonly now: DatetimeClock;
  /**
   * Metadata for the `symbol.*` functions. Defaults to the host symbol
   * (`hostSymbolResolver`); null keeps the "requires symbol metadata" error.
   */
  readonly symbols?: SymbolMetadataResolver | null;
};

/** Which handler a run evaluated. */
export type BotHandlerRef =
  | { readonly kind: "main"; readonly functionName: "main" }
  | {
      readonly kind: "signal";
      /** Null when the program has no `@on_signal` handler. */
      readonly functionName: string | null;
    }
  | {
      readonly kind: "indicator";
      readonly functionName: string;
      readonly timeframe: number;
    }
  | {
      readonly kind: "event";
      readonly event: BotEventInput["kind"];
      /** Null when the program has no handler for the event. */
      readonly functionName: string | null;
    }
  | {
      readonly kind: "action";
      readonly code: string;
      /** Null when the program has no `@on_action(code)` handler. */
      readonly functionName: string | null;
    };

/** Alerts and reports of a successful run, ready for `postMessage`. */
export type BotRunNote =
  | {
      readonly kind: "alert";
      readonly severity: ProgramAlertSeverity;
      readonly message: string;
    }
  | { readonly kind: "report"; readonly payload: JsonValue };

export type BotRunSuccess = {
  readonly kind: "ok";
  readonly handler: BotHandlerRef;
  /** Trading actions in live apply order; apply them and stop at the first error. */
  readonly actions: readonly BotAction[];
  /** Sized grid starts (only from `main`, `@on_signal` and `@on_action`). */
  readonly grid: readonly GridAction[];
  readonly gridUpdates: readonly GridUpdateAction[];
  /** Margins to keep in the bot configuration (`applyPositionMargins`). */
  readonly positionMargins: readonly PositionMarginAction[];
  /** Alerts first, then reports, each in call order. */
  readonly notes: readonly BotRunNote[];
};

export type BotRunFailure = {
  readonly kind: "error";
  readonly handler: BotHandlerRef;
  readonly error: EngineError;
};

export type BotRunOutcome = BotRunSuccess | BotRunFailure;

/** An event and its payload; the event names the handler that runs. */
export type BotEventInput =
  | { readonly kind: "order_update"; readonly order: BotOrderUpdate }
  | { readonly kind: "position_opened"; readonly position: BotPositionSnapshot }
  | { readonly kind: "position_closed"; readonly position: BotPositionSnapshot }
  | { readonly kind: "position_update" }
  | { readonly kind: "market_decision" };

type Evaluation = {
  readonly handler: BotHandlerRef;
  readonly functionName: string;
  readonly args: readonly Value[];
  readonly scope: EvaluationScope;
  readonly variables: ProgramVariables;
  /** Sides a grid may start on; null keeps every start. */
  readonly gridSides: readonly PositionSide[] | null;
};

function failure(handler: BotHandlerRef, error: EngineError): BotRunFailure {
  return { kind: "error", handler, error };
}

function notesOf(effects: ProgramEffects): BotRunNote[] {
  return [
    ...effects.alerts.map(
      (alert): BotRunNote => ({
        kind: "alert",
        severity: alert.severity,
        message: alert.message,
      })
    ),
    ...effects.reports.map(
      (report): BotRunNote => ({ kind: "report", payload: toJson(report) })
    ),
  ];
}

export class BotProgramRunner {
  readonly program: BotProgram;
  private readonly host: BotHost;
  private readonly functions: FunctionRegistry;
  private readonly moduleVariables: ProgramVariables = new Map();

  constructor(program: BotProgram, options: BotRunnerOptions) {
    this.program = program;
    this.host = options.host;
    const symbols =
      options.symbols === undefined
        ? hostSymbolResolver(options.host.symbol)
        : options.symbols;
    this.functions = createBuiltinRegistry({ now: options.now, symbols });
    registerTaNamespace(this.functions, options.ta, program.timeframe);
  }

  /** The persistent module variables (live `quantflow_variables`). */
  get variables(): ReadonlyMap<string, Value> {
    return this.moduleVariables;
  }

  /**
   * `main()`, the bot's initialization, on the persistent variables, with no
   * argument. The host runs it once when the bot starts.
   */
  runMain(): BotRunOutcome {
    return this.evaluate({
      handler: { kind: "main", functionName: "main" },
      functionName: "main",
      args: [],
      scope: "main",
      variables: this.moduleVariables,
      gridSides: null,
    });
  }

  /**
   * Runs `@on_signal(signal)` on the persistent variables, with the signal as
   * the argument only. Grid starts are kept only on the sides allowed by
   * both the bot direction and the signal direction. Check
   * `program.handlers.eventHandler("signal")` first: live does not evaluate
   * the program for a signal without the handler, and this fails with the
   * live "does not define" error.
   */
  runSignal(signal: BotSignal): BotRunOutcome {
    const definition = this.program.handlers.eventHandler("signal");
    const handler: BotHandlerRef = {
      kind: "signal",
      functionName: definition === null ? null : definition.functionName,
    };
    if (definition === null) {
      return failure(
        handler,
        runtimeError("bot program does not define an @on_signal handler")
      );
    }
    const argument = signalValue(signal);
    if (!argument.ok) {
      return failure(handler, runtimeError(argument.message));
    }
    return this.evaluate({
      handler,
      functionName: definition.functionName,
      args: [argument.value],
      scope: "signal",
      variables: this.moduleVariables,
      gridSides: executionDirections(
        this.host.config().direction,
        signal.direction
      ),
    });
  }

  /**
   * Runs the `@on_indicator(timeframe)` handlers one at a time, in source
   * order. Each run starts when the next outcome is requested, so apply an
   * outcome before requesting the next: later handlers then see its effects
   * on positions and orders, as live.
   */
  *runIndicator(timeframe: number): Generator<BotRunOutcome, void, undefined> {
    for (const handler of this.program.handlers.indicatorHandlers(timeframe)) {
      yield this.runIndicatorHandler(handler);
    }
  }

  /** Runs one `@on_indicator` handler; it takes no argument. */
  runIndicatorHandler(handler: TaIndicatorHandler): BotRunOutcome {
    return this.evaluate({
      handler: {
        kind: "indicator",
        functionName: handler.functionName,
        timeframe: handler.timeframe,
      },
      functionName: handler.functionName,
      args: [],
      scope: "indicator",
      variables: this.moduleVariables,
      gridSides: null,
    });
  }

  /**
   * Runs the handler of an event with its payload, if any, as the argument.
   * Check `program.handlers.eventHandler(kind)` first: live skips events
   * without a handler, and this fails with the live "does not define" error.
   */
  runEvent(event: BotEventInput): BotRunOutcome {
    const definition = this.program.handlers.eventHandler(event.kind);
    const handler: BotHandlerRef = {
      kind: "event",
      event: event.kind,
      functionName: definition === null ? null : definition.functionName,
    };
    if (definition === null) {
      return failure(
        handler,
        runtimeError(
          `bot program does not define the ${eventAnnotationName(event.kind)} handler`
        )
      );
    }
    const args = this.eventArguments(event);
    if (!args.ok) {
      return failure(handler, runtimeError(args.message));
    }
    return this.evaluate({
      handler,
      functionName: definition.functionName,
      args: args.value,
      scope: "event",
      variables: this.moduleVariables,
      gridSides: null,
    });
  }

  /**
   * Runs `@on_action(code)` with the action values (an object, or None
   * for null) as the argument.
   */
  runAction(code: string, values: JsonObject | null): BotRunOutcome {
    const definition = this.program.handlers.actionHandler(code);
    const handler: BotHandlerRef = {
      kind: "action",
      code,
      functionName: definition === null ? null : definition.functionName,
    };
    if (definition === null) {
      return failure(
        handler,
        runtimeError(
          `bot program does not define an @on_action(${rustDebugString(code)}) handler`
        )
      );
    }
    const argument = actionValuesValue(values);
    return this.evaluate({
      handler,
      functionName: definition.functionName,
      args: [argument],
      scope: "action",
      variables: this.moduleVariables,
      gridSides: null,
    });
  }

  private eventArguments(event: BotEventInput): ValueResult<Value[]> {
    switch (event.kind) {
      case "order_update": {
        const order = orderUpdateValue(event.order);
        return order.ok ? ok([order.value]) : order;
      }
      case "position_opened":
      case "position_closed":
        return ok([positionEventValue(event.position)]);
      case "position_update":
      case "market_decision":
        return ok([]);
      default:
        return assertNever(event);
    }
  }

  private evaluate(evaluation: Evaluation): BotRunOutcome {
    const { handler } = evaluation;
    const built = buildBotContext({
      symbolKey: this.host.symbol.symbolKey,
      config: this.host.config(),
      currentPrice: this.host.currentPrice(),
      marketDecision: NULL_VALUE,
    });
    if (!built.ok) {
      return failure(handler, runtimeError(built.message));
    }
    const registry = this.functions.extend();
    const collector = new ProgramEffectsCollector();
    collector.register(registry, this.host.positions());
    const result = this.program.compiled.executeFunctionWithState(
      evaluation.functionName,
      evaluation.args,
      new ValueProgramContext(built.value.context),
      registry,
      evaluation.variables
    );
    if (!result.ok) {
      return failure(handler, result.error);
    }
    const effects = collector.finish(evaluation.scope, built.value.sizing);
    if (!effects.ok) {
      return failure(handler, runtimeError(effects.message));
    }
    const sides = evaluation.gridSides;
    return {
      kind: "ok",
      handler,
      actions: effects.value.actions,
      grid:
        sides === null
          ? effects.value.grid
          : effects.value.grid.filter((start) => sides.includes(start.side)),
      gridUpdates: effects.value.gridUpdates,
      positionMargins: effects.value.positionMargins,
      notes: notesOf(effects.value),
    };
  }
}
