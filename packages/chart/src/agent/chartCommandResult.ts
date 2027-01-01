import type {
  ChartCommandDone,
  ChartCommandError,
  ChartCommandResult,
} from "./chartCommandTypes";

/** A command that did its work, with its value. */
export function commandOk<T>(value: T): ChartCommandResult<T> {
  return { ok: true, value };
}

/** A command that did nothing, and why. */
export function commandFailed<T>(
  code: ChartCommandError
): ChartCommandResult<T> {
  return { ok: false, code };
}

const DONE: ChartCommandDone = {};

/** A command that did its work and returns nothing else. */
export function commandDone(): ChartCommandResult<ChartCommandDone> {
  return commandOk(DONE);
}

/** The chart time of an ISO-8601 `time` (ms), or `null` when it is not a date. */
export function agentTimeMs(time: string): number | null {
  const ms = Date.parse(time);
  return Number.isFinite(ms) ? ms : null;
}

/** `ms` as ISO-8601 (UTC). */
export function agentTime(ms: number): string {
  return new Date(ms).toISOString();
}
