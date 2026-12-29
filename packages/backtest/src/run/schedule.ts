/**
 * The bar schedule of a run and the cooperative pauses that keep the worker
 * responsive.
 *
 * - The simulation steps over the candles of the quality timeframe whose
 *   open time lies in `[start, end)`. A bar opening at `t` closes at
 *   `t + timeframe`; candles of the warm-up (before `start`) are not
 *   simulated.
 * - A run is synchronous JavaScript. To let a `cancel` message reach the
 *   worker, the loop yields to the event loop when `intervalMs` passed since
 *   the last pause, and checks the abort signal at every bar.
 * - Progress is reported only when the whole percent changes.
 */
import type { Candle } from "@ltx-lab/ta";
import type { BacktestProgressPhase, BacktestRange } from "../protocol";

/** Milliseconds between two pauses of a running simulation. */
export const DEFAULT_YIELD_INTERVAL_MS = 50;

/** One simulated bar: the candle and its close time (ms). */
export type ScheduledBar = {
  readonly candle: Candle;
  readonly close: number;
};

/**
 * The simulated bars: candles opening in `[range.start, range.end)`, in time
 * order, with their close times.
 */
export function scheduleBars(
  candles: readonly Candle[],
  range: BacktestRange,
  timeframeSeconds: number
): ScheduledBar[] {
  const duration = timeframeSeconds * 1000;
  return candles
    .filter(
      (candle) =>
        candle.timestamp >= range.start && candle.timestamp < range.end
    )
    .map((candle) => ({ candle, close: candle.timestamp + duration }));
}

/** Gives the event loop a turn. */
export type YieldControl = () => Promise<void>;

/** The default pause: a zero-delay timer. */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Pauses a long loop every `intervalMs` of wall-clock time. */
export class CooperativeClock {
  private readonly intervalMs: number;
  private readonly yieldControl: YieldControl;
  private readonly now: () => number;
  private last: number;

  constructor(
    intervalMs: number,
    yieldControl: YieldControl,
    now: () => number
  ) {
    this.intervalMs = intervalMs;
    this.yieldControl = yieldControl;
    this.now = now;
    this.last = now();
  }

  /** Whether the loop should pause now. */
  due(): boolean {
    return this.now() - this.last >= this.intervalMs;
  }

  /** Pauses and restarts the interval. */
  async pause(): Promise<void> {
    await this.yieldControl();
    this.last = this.now();
  }
}

/**
 * Reports a phase's progress whenever its whole percent changes, and once
 * more after `repeat()` (another phase was reported in between).
 */
export class ProgressReporter {
  private readonly phase: BacktestProgressPhase;
  private readonly report: (
    phase: BacktestProgressPhase,
    percent: number
  ) => void;
  private lastPercent = -1;
  private repeatNext = false;

  constructor(
    phase: BacktestProgressPhase,
    report: (phase: BacktestProgressPhase, percent: number) => void
  ) {
    this.phase = phase;
    this.report = report;
  }

  /** The last reported percent; 0 before the first report. */
  get percent(): number {
    return Math.max(this.lastPercent, 0);
  }

  /** The next update reports even an unchanged percent. */
  repeat(): void {
    this.repeatNext = true;
  }

  /** `done` of `total` steps are finished; `total` 0 counts as complete. */
  update(done: number, total: number): void {
    const percent =
      total <= 0 ? 100 : Math.min(100, Math.floor((done / total) * 100));
    if (percent !== this.lastPercent || this.repeatNext) {
      this.lastPercent = percent;
      this.repeatNext = false;
      this.report(this.phase, percent);
    }
  }
}
