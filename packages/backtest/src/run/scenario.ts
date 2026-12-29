/**
 * The scenario timeline of a run: leg actions and signals at
 * chosen times, replacing the server's signal triggers.
 *
 * - An `action` event runs `@on_action(code)` with its values; a `signal`
 *   event runs `@on_signal(signal)` on the persistent variables `main()`
 *   set. A program without `@on_signal` does not evaluate a signal (live):
 *   the event is not applied, has no marker and is reported as
 *   `scenario_skipped`, as the start signal is.
 * - Events apply in time order at the close of the first bar whose close
 *   time is at or after `time_ms`; events with the same time keep their list
 *   order. An event before the range start applies at the first bar close.
 * - An event no bar close reaches is reported as `scenario_skipped`.
 * - A signal event with `repeat: "after_position_close"` (the server
 *   backtest's `Infinity` trigger) runs again at every later bar close that
 *   comes after a position closed since its previous run, after the events
 *   due at that close; closes its own run causes do not count. A skipped run
 *   ends its repeats.
 * - An action code must be one of the leg actions (live: "bot action code
 *   `x` is not configured"); signal codes are free.
 * - The start signal of a run (a trade-page Start) is not on the timeline:
 *   it runs right after `main()`, before bar 1. Its marker carries the
 *   signal event `start` (`startSignalEvent`), so no scenario event may use
 *   that id.
 */
import { assertNever } from "../assertNever";
import type { BotSignal } from "@ltx-lab/engine";
import type {
  BacktestActionDefinition,
  BacktestActionValues,
  BacktestBotConfig,
  BacktestStartSignal,
  ScenarioEvent,
  ScenarioSignalEvent,
} from "../protocol";
import type { BacktestDiagnosticDraft } from "../result";

/** Why the scenario is unusable; null when it is valid. */
export function scenarioError(
  scenario: readonly ScenarioEvent[],
  actions: readonly BacktestActionDefinition[]
): string | null {
  const ids = new Set<string>();
  for (const [index, event] of scenario.entries()) {
    const label = `scenario event ${index + 1}`;
    if (event.id.length === 0) {
      return `${label} needs an id`;
    }
    if (ids.has(event.id)) {
      return `${label} repeats the id \`${event.id}\``;
    }
    ids.add(event.id);
    if (!Number.isFinite(event.time_ms)) {
      return `${label} needs a finite time`;
    }
    if (event.code.length === 0) {
      return `${label} needs a code`;
    }
    const valuesError = scenarioValuesError(event.values);
    if (valuesError !== null) {
      return `${label}: ${valuesError}`;
    }
    switch (event.kind) {
      case "action":
        if (!actions.some((action) => action.code === event.code)) {
          return `${label}: bot action code \`${event.code}\` is not configured`;
        }
        break;
      case "signal":
        break;
      default:
        return assertNever(event);
    }
  }
  return null;
}

function scenarioValuesError(values: BacktestActionValues): string | null {
  for (const [code, value] of Object.entries(values)) {
    if (typeof value === "number" && !Number.isFinite(value)) {
      return `value \`${code}\` must be a finite number`;
    }
  }
  return null;
}

/** Event id of the start signal's marker. */
export const START_SIGNAL_EVENT_ID = "start";

/** Why the start signal is unusable; null when it is valid. */
export function startSignalError(
  signal: BacktestStartSignal,
  scenario: readonly ScenarioEvent[]
): string | null {
  if (signal.code.length === 0) {
    return "the start signal needs a code";
  }
  const valuesError = scenarioValuesError(signal.values);
  if (valuesError !== null) {
    return `the start signal: ${valuesError}`;
  }
  const index = scenario.findIndex(
    (event) => event.id === START_SIGNAL_EVENT_ID
  );
  return index < 0
    ? null
    : `scenario event ${index + 1} uses the id \`${START_SIGNAL_EVENT_ID}\` of the start signal`;
}

/** The start signal as the signal event of its marker, at `time` (ms). */
export function startSignalEvent(
  signal: BacktestStartSignal,
  time: number
): ScenarioSignalEvent {
  return {
    id: START_SIGNAL_EVENT_ID,
    time_ms: time,
    kind: "signal",
    code: signal.code,
    direction: signal.direction,
    values: signal.values,
  };
}

/** The events in apply order: by time, list order for equal times. */
export function orderedScenario(
  scenario: readonly ScenarioEvent[]
): ScenarioEvent[] {
  return scenario
    .map((event, index) => ({ event, index }))
    .sort(
      (left, right) =>
        left.event.time_ms - right.event.time_ms || left.index - right.index
    )
    .map(({ event }) => event);
}

/** A repeating signal event that ran, and the closed positions after its run. */
type RepeatingSignal = {
  readonly event: ScenarioSignalEvent;
  closedPositions: number;
};

/**
 * Hands out the scenario events as bar closes reach them, and the repeating
 * signal events as positions close.
 */
export class ScenarioTimeline {
  private readonly events: readonly ScenarioEvent[];
  private next = 0;
  /** Repeating signal events after their first run, in apply order. */
  private readonly repeating: RepeatingSignal[] = [];

  constructor(scenario: readonly ScenarioEvent[]) {
    this.events = orderedScenario(scenario);
  }

  /** The events due at a bar close at `closeTime`, in apply order. */
  due(closeTime: number): ScenarioEvent[] {
    const due: ScenarioEvent[] = [];
    let event = this.events[this.next];
    while (event !== undefined && event.time_ms <= closeTime) {
      due.push(event);
      this.next += 1;
      event = this.events[this.next];
    }
    return due;
  }

  /** Events not handed out yet, in apply order. */
  remaining(): ScenarioEvent[] {
    return this.events.slice(this.next);
  }

  /**
   * `event` ran; `closedPositions` positions are closed after its run and
   * the events it caused. A repeating signal runs again once more positions
   * are closed.
   */
  recordRun(event: ScenarioEvent, closedPositions: number): void {
    if (event.kind !== "signal" || event.repeat === undefined) {
      return;
    }
    const repeating = this.repeating.find((entry) => entry.event === event);
    if (repeating === undefined) {
      this.repeating.push({ event, closedPositions });
    } else {
      repeating.closedPositions = closedPositions;
    }
  }

  /** `event` was skipped: it does not repeat any more. */
  recordSkip(event: ScenarioEvent): void {
    const index = this.repeating.findIndex((entry) => entry.event === event);
    if (index >= 0) {
      this.repeating.splice(index, 1);
    }
  }

  /**
   * The repeating signals due again with `closedPositions` positions closed:
   * those after whose previous run a position closed, in apply order.
   */
  repeatsDue(closedPositions: number): ScenarioSignalEvent[] {
    return this.repeating
      .filter((entry) => closedPositions > entry.closedPositions)
      .map((entry) => entry.event);
  }
}

/** A short name of an event for messages: `action set_amount` or `signal open_long`. */
export function scenarioEventLabel(event: ScenarioEvent): string {
  return `${event.kind} ${event.code}`;
}

/**
 * The diagnostic of an event that was not applied at `time` (by default its
 * own time; a repeat's bar close).
 */
export function skippedScenarioDiagnostic(
  event: ScenarioEvent,
  reason: string,
  time: number = event.time_ms
): BacktestDiagnosticDraft {
  return {
    time,
    kind: "scenario_skipped",
    message: `scenario event ${event.id} (${scenarioEventLabel(event)}) was not applied: ${reason}`,
  };
}

/**
 * The signal of a signal event at `price`: the bar close for a scenario
 * event, the first open for the start signal. The bot margin and leverage
 * are the signal's (as the server backtest builds its signal); pass the
 * request's bot settings: in cash mode the signal keeps the request
 * leverage, as live and the server preview pass it, while the run sizes
 * with leverage 1.
 */
export function scenarioSignal(
  event: ScenarioSignalEvent,
  symbolKey: string,
  price: number,
  bot: Pick<BacktestBotConfig, "margin" | "leverage">
): BotSignal {
  return {
    symbolKey,
    direction: event.direction,
    code: event.code,
    price,
    leverage: bot.leverage,
    margin: bot.margin,
    values: { ...event.values },
  };
}
