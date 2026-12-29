/**
 * The message loop of the backtest worker.
 *
 * The app owns the worker file and starts the loop on its global scope:
 *
 * ```ts
 * import { startBacktestWorker } from "@ltx-lab/backtest/worker";
 * startBacktestWorker(self);
 * ```
 *
 * Messages (`protocol.ts`):
 * - `run` starts a run under its `runId`; the worker answers with
 *   `compiled`, `progress` events and finally `result` or `failed`.
 * - `cancel` aborts the run of that `runId`; it ends with
 *   `failed {kind: "cancelled"}`. A cancel for an unknown run is ignored.
 * - A second `run` with the id of a running run fails at once
 *   (`invalid_request`); the running one goes on.
 * - An unexpected exception ends the run with `failed {kind: "internal"}`.
 * - The column buffers of a result (candles, equity, open positions) are
 *   transferred, not copied.
 * - The loop keeps the candles of its last fetch: a run with the same
 *   symbol, start, history end and requirements reuses them
 *   (`KlineFetchCache`).
 *
 * `BacktestWorkerScope` is structural, so the worker global scope fits under the
 * `dom` lib (`Window`) as well as the `webworker` lib.
 */
import { assertNever } from "../assertNever";
import { KlineFetchCache } from "../data/klines";
import { runBacktest } from "../run/runner";
import type { KlineFetch, KlineWait } from "../data/klines";
import type {
  BacktestRunError,
  BacktestRunRequest,
  BacktestWorkerEvent,
  BacktestWorkerRequest,
} from "../protocol";
import type { BacktestResult } from "../result";
import type { BacktestRunUpdate } from "../run/runner";
import type { YieldControl } from "../run/schedule";

/** The part of a message event the loop reads; `MessageEvent` fits. */
export type BacktestWorkerMessage<T> = { readonly data: T };

/** `postMessage` options the loop passes: the buffers that move to the receiver. */
export type BacktestWorkerPostOptions = { readonly transfer?: ArrayBuffer[] };

/** The worker global scope as the loop uses it. */
export type BacktestWorkerScope = {
  postMessage(
    message: BacktestWorkerEvent,
    options?: BacktestWorkerPostOptions
  ): void;
  addEventListener(
    type: "message",
    listener: (event: BacktestWorkerMessage<BacktestWorkerRequest>) => void
  ): void;
};

/** Test and embedding hooks; every field defaults to the browser global. */
export type BacktestWorkerOptions = {
  readonly fetch?: KlineFetch;
  readonly wait?: KlineWait;
  readonly yieldControl?: YieldControl;
  readonly yieldIntervalMs?: number;
};

const INTERNAL_ERROR: BacktestRunError = {
  kind: "internal",
  message: "the browser backtest stopped on an unexpected error",
};

function workerEvent(
  runId: string,
  update: BacktestRunUpdate
): BacktestWorkerEvent {
  switch (update.type) {
    case "compiled":
      return { type: "compiled", runId, requirements: update.requirements };
    case "progress":
      return {
        type: "progress",
        runId,
        phase: update.phase,
        percent: update.percent,
      };
    default:
      return assertNever(update);
  }
}

/** The buffers of the result's columns, each once. */
function columnBuffers(result: BacktestResult): ArrayBuffer[] {
  const { candles, equity, open_positions: open } = result;
  const columns = [
    ...Object.values(candles),
    ...Object.values(equity),
    ...Object.values(open.long),
    ...Object.values(open.short),
  ];
  return Array.from(new Set(columns.map((column) => column.buffer)));
}

/** Starts the message loop on `scope`. */
export function startBacktestWorker(
  scope: BacktestWorkerScope,
  options: BacktestWorkerOptions = {}
): void {
  const running = new Map<string, AbortController>();
  const klineCache = new KlineFetchCache();

  const run = async (
    runId: string,
    request: BacktestRunRequest
  ): Promise<void> => {
    if (running.has(runId)) {
      scope.postMessage({
        type: "failed",
        runId,
        error: {
          kind: "invalid_request",
          message: `run ${runId} is already running`,
        },
      });
      return;
    }
    const controller = new AbortController();
    running.set(runId, controller);
    try {
      const outcome = await runBacktest(request, {
        signal: controller.signal,
        onUpdate: (update) => scope.postMessage(workerEvent(runId, update)),
        fetch: options.fetch,
        wait: options.wait,
        yieldControl: options.yieldControl,
        yieldIntervalMs: options.yieldIntervalMs,
        klineCache,
      });
      if (outcome.ok) {
        scope.postMessage(
          { type: "result", runId, result: outcome.result },
          { transfer: columnBuffers(outcome.result) }
        );
      } else {
        scope.postMessage({ type: "failed", runId, error: outcome.error });
      }
    } catch {
      scope.postMessage({ type: "failed", runId, error: INTERNAL_ERROR });
    } finally {
      running.delete(runId);
    }
  };

  scope.addEventListener("message", (event) => {
    const message = event.data;
    switch (message.type) {
      case "run":
        void run(message.runId, message.request);
        return;
      case "cancel": {
        const controller = running.get(message.runId);
        if (controller !== undefined) {
          controller.abort();
        }
        return;
      }
      default:
        assertNever(message);
    }
  });
}
