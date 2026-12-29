/**
 * Main-thread client of the backtest worker.
 *
 * ```ts
 * const worker = new Worker(new URL("./backtest.worker.ts", import.meta.url), { type: "module" });
 * const client = createBacktestClient(worker);
 * const outcome = await client.run(request, (update) => setProgress(update));
 * if (outcome.ok) show(outcome.result); else explain(outcome.error);
 * ```
 *
 * - One run at a time: `run` while a run is active cancels that run first.
 * - `run` never rejects: it resolves with the result or the run error.
 * - `cancel()` resolves the active run with `{kind: "cancelled"}` at once
 *   and tells the worker to stop; later messages of that run are ignored.
 * - `dispose()` cancels the active run and stops listening. The caller owns
 *   the worker and terminates it.
 */
import { assertNever } from "./assertNever";
import type {
  BacktestRunRequest,
  BacktestWorkerEvent,
  BacktestWorkerRequest,
} from "./protocol";
import type { BacktestRunOutcome, BacktestRunUpdate } from "./run/runner";
import type { BacktestWorkerMessage } from "./worker/start";

/** The worker as the client uses it; a DOM `Worker` fits. */
export type BacktestWorkerPort = {
  postMessage(message: BacktestWorkerRequest): void;
  addEventListener(
    type: "message",
    listener: (event: BacktestWorkerMessage<BacktestWorkerEvent>) => void
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: BacktestWorkerMessage<BacktestWorkerEvent>) => void
  ): void;
};

export type BacktestClient = {
  /** Runs `request`; `onUpdate` gets the requirements and progress. */
  run(
    request: BacktestRunRequest,
    onUpdate?: (update: BacktestRunUpdate) => void
  ): Promise<BacktestRunOutcome>;
  /** Cancels the active run, if any. */
  cancel(): void;
  /** Cancels the active run and stops listening to the worker. */
  dispose(): void;
};

export type BacktestClientOptions = {
  /** Run ids; unique per worker. Defaults to a time-based counter. */
  readonly createRunId?: () => string;
};

type ActiveRun = {
  readonly runId: string;
  readonly resolve: (outcome: BacktestRunOutcome) => void;
  readonly onUpdate: ((update: BacktestRunUpdate) => void) | undefined;
};

const DISPOSED: BacktestRunOutcome = {
  ok: false,
  error: { kind: "internal", message: "the backtest client is disposed" },
};

const CANCELLED: BacktestRunOutcome = {
  ok: false,
  error: { kind: "cancelled" },
};

class WorkerBacktestClient implements BacktestClient {
  private readonly port: BacktestWorkerPort;
  private readonly createRunId: () => string;
  private active: ActiveRun | null = null;
  private disposed = false;
  private readonly listener = (
    event: BacktestWorkerMessage<BacktestWorkerEvent>
  ) => {
    this.receive(event.data);
  };

  constructor(port: BacktestWorkerPort, createRunId: () => string) {
    this.port = port;
    this.createRunId = createRunId;
    port.addEventListener("message", this.listener);
  }

  run(
    request: BacktestRunRequest,
    onUpdate?: (update: BacktestRunUpdate) => void
  ): Promise<BacktestRunOutcome> {
    if (this.disposed) {
      return Promise.resolve(DISPOSED);
    }
    this.cancel();
    const runId = this.createRunId();
    return new Promise((resolve) => {
      this.active = { runId, resolve, onUpdate };
      this.port.postMessage({ type: "run", runId, request });
    });
  }

  cancel(): void {
    const active = this.active;
    if (active === null) {
      return;
    }
    this.port.postMessage({ type: "cancel", runId: active.runId });
    this.finish(CANCELLED);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.cancel();
    this.port.removeEventListener("message", this.listener);
    this.disposed = true;
  }

  private receive(message: BacktestWorkerEvent): void {
    const active = this.active;
    if (active === null || message.runId !== active.runId) {
      return;
    }
    switch (message.type) {
      case "compiled":
        if (active.onUpdate !== undefined) {
          active.onUpdate({
            type: "compiled",
            requirements: message.requirements,
          });
        }
        return;
      case "progress":
        if (active.onUpdate !== undefined) {
          active.onUpdate({
            type: "progress",
            phase: message.phase,
            percent: message.percent,
          });
        }
        return;
      case "result":
        this.finish({ ok: true, result: message.result });
        return;
      case "failed":
        this.finish({ ok: false, error: message.error });
        return;
      default:
        assertNever(message);
    }
  }

  private finish(outcome: BacktestRunOutcome): void {
    const active = this.active;
    this.active = null;
    if (active !== null) {
      active.resolve(outcome);
    }
  }
}

/** A client of the backtest worker `port`. */
export function createBacktestClient(
  port: BacktestWorkerPort,
  options: BacktestClientOptions = {}
): BacktestClient {
  let counter = 0;
  const prefix = Date.now().toString(36);
  const createRunId =
    options.createRunId ??
    (() => {
      counter += 1;
      return `backtest-${prefix}-${counter}`;
    });
  return new WorkerBacktestClient(port, createRunId);
}
