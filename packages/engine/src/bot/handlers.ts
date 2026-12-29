/**
 * The handler table of a bot program, the annotation rules and the `main`
 * rules (Rust `strategy_program::program::validate_bot_program_annotations`,
 * `validate_bot_main`, `bot_event_handler`, `bot_action_handler` and
 * `BotProgramEvent`).
 *
 * Handlers:
 * - `fn main()`: the bot's initialization; it runs once when the bot starts
 *   and receives no signal. No annotation and no parameters.
 * - `@on_indicator(<seconds>)`: no parameters; built by the TA metadata
 *   (`compileTaMetadata`), possibly several per timeframe.
 * - `@on_market_decision()`, `@on_position_update()`: no parameters.
 * - `@on_position_opened()`, `@on_position_closed()`: one `position`.
 * - `@on_order_update()`: one `order`.
 * - `@on_signal()`: one `signal`; it runs for every strategy signal.
 * - `@on_action("code")`: one `values`; one handler per code.
 *
 * Rules (live texts): at most one handler per event, one `@on_action` per
 * code, and at most one action or event annotation per function
 * (`@on_indicator` does not count). Unknown annotations are ignored.
 */
import { assertNever } from "../assertNever";
import { trimRust } from "../syntax/text";
import type { TaIndicatorHandler } from "../ta/resolver";
import type { Annotation, FunctionDefinition, Program } from "../syntax/ast";
import type { LocatedNode } from "../check/locate";

/** Bot events with a handler annotation (Rust `BotProgramEvent`). */
export type BotEventKind =
  | "market_decision"
  | "position_opened"
  | "position_closed"
  | "position_update"
  | "order_update"
  | "signal";

/** Every event kind, in the live check order. */
export const BOT_EVENT_KINDS: readonly BotEventKind[] = [
  "market_decision",
  "position_opened",
  "position_closed",
  "position_update",
  "order_update",
  "signal",
];

/** The annotation name of an event handler, without `@`. */
export function eventAnnotationName(kind: BotEventKind): string {
  switch (kind) {
    case "market_decision":
      return "on_market_decision";
    case "position_opened":
      return "on_position_opened";
    case "position_closed":
      return "on_position_closed";
    case "position_update":
      return "on_position_update";
    case "order_update":
      return "on_order_update";
    case "signal":
      return "on_signal";
    default:
      return assertNever(kind);
  }
}

/** The parameter list an event handler must declare. */
export function eventParameters(kind: BotEventKind): readonly string[] {
  switch (kind) {
    case "position_opened":
    case "position_closed":
      return ["position"];
    case "order_update":
      return ["order"];
    case "signal":
      return ["signal"];
    case "market_decision":
    case "position_update":
      return [];
    default:
      return assertNever(kind);
  }
}

function eventKindOf(annotationName: string): BotEventKind | null {
  return (
    BOT_EVENT_KINDS.find(
      (kind) => eventAnnotationName(kind) === annotationName
    ) ?? null
  );
}

/** `fn main`, the bot's initialization; it takes no arguments. */
export type BotMainHandler = {
  readonly functionName: "main";
};

export type BotEventHandler = {
  readonly kind: BotEventKind;
  readonly functionName: string;
};

export type BotActionHandler = {
  readonly code: string;
  readonly functionName: string;
};

/** Every handler of a compiled bot program. */
export class BotHandlerTable {
  readonly main: BotMainHandler;
  /** `@on_indicator` handlers in source order. */
  readonly indicators: readonly TaIndicatorHandler[];
  /** Event handlers in source order. */
  readonly events: readonly BotEventHandler[];
  /** `@on_action` handlers in source order. */
  readonly actions: readonly BotActionHandler[];

  constructor(
    main: BotMainHandler,
    indicators: readonly TaIndicatorHandler[],
    events: readonly BotEventHandler[],
    actions: readonly BotActionHandler[]
  ) {
    this.main = main;
    this.indicators = indicators;
    this.events = events;
    this.actions = actions;
  }

  /** The `@on_indicator` handlers of `timeframe` (seconds), in source order. */
  indicatorHandlers(timeframe: number): readonly TaIndicatorHandler[] {
    return this.indicators.filter((handler) => handler.timeframe === timeframe);
  }

  /** The timeframes (seconds) that have `@on_indicator` handlers, ascending. */
  indicatorTimeframes(): number[] {
    const timeframes = new Set(
      this.indicators.map((handler) => handler.timeframe)
    );
    return [...timeframes].sort((left, right) => left - right);
  }

  /** The handler of an event, or null (live `has_bot_event_handler`). */
  eventHandler(kind: BotEventKind): BotEventHandler | null {
    return this.events.find((handler) => handler.kind === kind) ?? null;
  }

  /** The `@on_action(code)` handler, or null. Codes compare exactly. */
  actionHandler(code: string): BotActionHandler | null {
    return this.actions.find((handler) => handler.code === code) ?? null;
  }
}

/** A bot rule violation (annotation or `main` rule) and the node it belongs to. */
export type AnnotationRuleError = {
  readonly message: string;
  readonly node: LocatedNode;
};

/** The handlers the annotation rules accept (indicators come from TA metadata). */
export type AnnotatedHandlers = {
  readonly main: BotMainHandler;
  readonly events: readonly BotEventHandler[];
  readonly actions: readonly BotActionHandler[];
};

export type AnnotationRulesResult =
  | { readonly ok: true; readonly value: AnnotatedHandlers }
  | { readonly ok: false; readonly error: AnnotationRuleError };

/** Why `main` takes no signal; ends every `main` rule error (live text). */
const MAIN_RECEIVES_NO_SIGNAL =
  'main runs once when the bot starts and receives no signal; handle signals in "@on_signal() fn on_signal(signal)"';

const MAIN_PARAMETERS = `bot fn main must not declare parameters: ${MAIN_RECEIVES_NO_SIGNAL}`;

const ON_ACTION_ARGUMENT =
  '@on_action must use one code string argument, for example @on_action("start")';

function ruleError(message: string, node: LocatedNode): AnnotationRulesResult {
  return { ok: false, error: { message, node } };
}

function sameParameters(
  actual: readonly string[],
  expected: readonly string[]
): boolean {
  return (
    actual.length === expected.length &&
    actual.every((parameter, index) => parameter === expected[index])
  );
}

function eventParameterRequirement(kind: BotEventKind): string {
  const [parameter] = eventParameters(kind);
  return parameter === undefined
    ? "must not declare parameters"
    : `must declare exactly one parameter: ${parameter}`;
}

/** Rules of one `@on_action`; returns its code or a rule error. */
function actionCode(
  definition: FunctionDefinition,
  annotation: Annotation,
  codes: ReadonlySet<string>
): { readonly code: string } | AnnotationRuleError {
  const [argument, extra] = annotation.arguments;
  if (argument === undefined || extra !== undefined) {
    return { message: ON_ACTION_ARGUMENT, node: annotation };
  }
  const value = argument.value;
  if (value.kind !== "literal" || value.literal.kind !== "string") {
    return {
      message: "@on_action argument must be a non-empty code string literal",
      node: annotation,
    };
  }
  const code = value.literal.value;
  if (argument.name !== null || trimRust(code) === "") {
    return {
      message:
        '@on_action must use a non-empty positional code string, for example @on_action("start")',
      node: annotation,
    };
  }
  if (codes.has(code)) {
    return {
      message: `@on_action("${code}") is defined more than once`,
      node: annotation,
    };
  }
  if (!sameParameters(definition.parameters, ["values"])) {
    return {
      message: "@on_action handler must declare exactly one parameter: values",
      node: definition,
    };
  }
  return { code };
}

/**
 * Checks the bot annotation rules of a compiled program and lists its main,
 * event and action handlers. Errors carry the live texts and the function or
 * annotation they belong to.
 */
export function botAnnotationHandlers(program: Program): AnnotationRulesResult {
  const codes = new Set<string>();
  const seenEvents = new Set<BotEventKind>();
  const events: BotEventHandler[] = [];
  const actions: BotActionHandler[] = [];
  for (const definition of program.functions) {
    if (definition.name === "main") {
      // As live: the annotation rules reject two or more `main` parameters,
      // and `botMainRuleError` (after the metadata) rejects every one. The
      // split keeps the live error order.
      if (definition.parameters.length > 1) {
        return ruleError(MAIN_PARAMETERS, definition);
      }
      if (definition.annotations.length > 0) {
        return ruleError(
          "fn main is the program entry point and must not have an annotation",
          definition
        );
      }
    }
    let handlerAnnotations = 0;
    for (const annotation of definition.annotations) {
      if (annotation.name === "on_action") {
        handlerAnnotations += 1;
        const action = actionCode(definition, annotation, codes);
        if ("message" in action) {
          return { ok: false, error: action };
        }
        codes.add(action.code);
        actions.push({ code: action.code, functionName: definition.name });
        continue;
      }
      const kind = eventKindOf(annotation.name);
      if (kind === null) {
        continue;
      }
      handlerAnnotations += 1;
      if (annotation.arguments.length > 0) {
        return ruleError(
          `@${annotation.name} handler \`${definition.name}\` must not declare annotation arguments`,
          annotation
        );
      }
      if (!sameParameters(definition.parameters, eventParameters(kind))) {
        return ruleError(
          `@${annotation.name} handler \`${definition.name}\` ${eventParameterRequirement(kind)}`,
          definition
        );
      }
      if (seenEvents.has(kind)) {
        return ruleError(
          `bot programs can define only one @${annotation.name} handler`,
          annotation
        );
      }
      seenEvents.add(kind);
      events.push({ kind, functionName: definition.name });
    }
    if (handlerAnnotations > 1) {
      return ruleError(
        `function \`${definition.name}\` can have only one bot handler annotation`,
        definition
      );
    }
  }
  return {
    ok: true,
    value: { main: { functionName: "main" }, events, actions },
  };
}

/**
 * The `main` rule (Rust `validate_bot_main`): `main` declares no
 * parameters. Returns the violation with the live text, or null; the error
 * points at `main`.
 */
export function botMainRuleError(program: Program): AnnotationRuleError | null {
  const main = program.functions.find(
    (definition) => definition.name === "main"
  );
  if (main !== undefined && main.parameters.length > 0) {
    return { message: MAIN_PARAMETERS, node: main };
  }
  return null;
}
