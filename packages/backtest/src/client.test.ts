import assert from "node:assert/strict";
import { test } from "node:test";

import { createBacktestClient } from "./client";
import { startBacktestWorker } from "./worker/start";
import type { JsonValue } from "@ltx-lab/engine";
import type { BacktestWorkerPort } from "./client";
import type { KlineFetch, KlineHttpResponse } from "./data/klines";
import type {
  BacktestRunRequest,
  BacktestWorkerEvent,
  BacktestWorkerRequest,
} from "./protocol";
import type { BacktestRunUpdate } from "./run/runner";
import type {
  BacktestWorkerMessage,
  BacktestWorkerScope,
} from "./worker/start";

const MINUTE = 60_000;
const T0 = Date.UTC(2025, 8, 30);

// A DOM `Worker` fits the structural port (type-level check).
export const workerFits = (worker: Worker): BacktestWorkerPort => worker;

const REQUEST: BacktestRunRequest = {
  marketDataBaseUrl: "https://market-data.test",
  quality: "candle_1m",
  range: { start: T0, end: T0 + 5 * MINUTE },
  symbol: {
    symbolKey: "exchange#base-quote#swap",
    priceTickSize: "0.01",
    qtyStepSize: "0.001",
    minOrderQty: "0.001",
    minNotional: null,
  },
  program: {
    source: ["fn main():", '    position.open("long", 1)'].join("\n"),
    legKey: "leg-1",
    actions: [],
    hasModules: false,
  },
  bot: { direction: "both", margin: 1000, leverage: 1, marginMode: null },
  fees: { market: 0.0005, limit: 0.0002 },
  scenario: [],
  startSignal: null,
  forecast: null,
};

function response(body: JsonValue): KlineHttpResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

const servedFetch: KlineFetch = () =>
  Promise.resolve(
    response(
      Array.from({ length: 5 }, (_, index) => ({
        time: T0 + index * MINUTE,
        open: 100 + index,
        high: 101 + index,
        low: 99 + index,
        close: 100.5 + index,
        qty_buy: 1,
        qty_sell: 1,
      }))
    )
  );

/** Holds every fetch until `release` is called or the request aborts. */
class GatedFetch {
  private readonly gates: (() => void)[] = [];

  readonly fetch: KlineFetch = (url, init) =>
    new Promise((resolve, reject) => {
      init.signal.addEventListener(
        "abort",
        () => reject(new Error("aborted")),
        { once: true }
      );
      this.gates.push(() => {
        resolve(servedFetch(url, init));
      });
    });

  get waiting(): number {
    return this.gates.length;
  }

  release(): void {
    for (const gate of this.gates.splice(0)) {
      gate();
    }
  }
}

type PortListener = (event: BacktestWorkerMessage<BacktestWorkerEvent>) => void;
type ScopeListener = (
  event: BacktestWorkerMessage<BacktestWorkerRequest>
) => void;

/**
 * A worker and its port in memory. Messages are cloned and delivered on a
 * later task, as `postMessage` does.
 */
class Channel {
  readonly requests: BacktestWorkerRequest[] = [];
  readonly events: BacktestWorkerEvent[] = [];
  private portListeners: PortListener[] = [];
  private readonly scopeListeners: ScopeListener[] = [];

  readonly port: BacktestWorkerPort = {
    postMessage: (message) => {
      const copy = structuredClone(message);
      this.requests.push(copy);
      setTimeout(() => {
        for (const listener of this.scopeListeners) {
          listener({ data: copy });
        }
      }, 0);
    },
    addEventListener: (_type, listener) => {
      this.portListeners.push(listener);
    },
    removeEventListener: (_type, listener) => {
      this.portListeners = this.portListeners.filter(
        (registered) => registered !== listener
      );
    },
  };

  readonly scope: BacktestWorkerScope = {
    postMessage: (message) => {
      this.emit(message);
    },
    addEventListener: (_type, listener) => {
      this.scopeListeners.push(listener);
    },
  };

  get listening(): number {
    return this.portListeners.length;
  }

  /** Delivers a worker event to the port (also used to fake stray events). */
  emit(message: BacktestWorkerEvent): void {
    const copy = structuredClone(message);
    this.events.push(copy);
    setTimeout(() => {
      for (const listener of this.portListeners) {
        listener({ data: copy });
      }
    }, 0);
  }
}

function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 5);
  });
}

function sequentialIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `run-${next}`;
  };
}

test("run resolves with the result and reports the updates", async () => {
  const channel = new Channel();
  startBacktestWorker(channel.scope, { fetch: servedFetch });
  const client = createBacktestClient(channel.port, {
    createRunId: sequentialIds(),
  });
  const updates: BacktestRunUpdate[] = [];
  const outcome = await client.run(REQUEST, (update) => updates.push(update));
  assert.equal(outcome.ok, true);
  assert.ok(outcome.ok && outcome.result.positions.length === 1);
  assert.deepEqual(updates[0], { type: "compiled", requirements: [] });
  assert.deepEqual(updates[updates.length - 1], {
    type: "progress",
    phase: "simulate",
    percent: 100,
  });
  assert.deepEqual(channel.requests, [
    { type: "run", runId: "run-1", request: REQUEST },
  ]);
});

test("cancel resolves at once and tells the worker; the run's later events are ignored", async () => {
  const channel = new Channel();
  const gated = new GatedFetch();
  startBacktestWorker(channel.scope, { fetch: gated.fetch });
  const client = createBacktestClient(channel.port, {
    createRunId: sequentialIds(),
  });
  const pending = client.run(REQUEST);
  await settle();
  assert.equal(gated.waiting, 1);
  client.cancel();
  assert.deepEqual(await pending, { ok: false, error: { kind: "cancelled" } });
  assert.deepEqual(channel.requests[1], { type: "cancel", runId: "run-1" });
  await settle();
  assert.ok(
    channel.events.some(
      (event) =>
        event.runId === "run-1" &&
        event.type === "failed" &&
        event.error.kind === "cancelled"
    )
  );
  client.cancel();
  assert.equal(channel.requests.length, 2, "nothing to cancel any more");
});

test("a new run cancels the active one; events of other runs are ignored", async () => {
  const channel = new Channel();
  const gated = new GatedFetch();
  startBacktestWorker(channel.scope, { fetch: gated.fetch });
  const client = createBacktestClient(channel.port, {
    createRunId: sequentialIds(),
  });
  const first = client.run(REQUEST);
  const updates: BacktestRunUpdate[] = [];
  const second = client.run(REQUEST, (update) => updates.push(update));
  assert.deepEqual(await first, { ok: false, error: { kind: "cancelled" } });
  assert.deepEqual(
    channel.requests.map((request) => [request.type, request.runId]),
    [
      ["run", "run-1"],
      ["cancel", "run-1"],
      ["run", "run-2"],
    ]
  );
  await settle();
  channel.emit({
    type: "failed",
    runId: "run-1",
    error: { kind: "internal", message: "stray" },
  });
  await settle();
  gated.release();
  const outcome = await second;
  assert.equal(outcome.ok, true);
  assert.ok(updates.length > 0);
});

test("dispose cancels the active run and stops listening", async () => {
  const channel = new Channel();
  const gated = new GatedFetch();
  startBacktestWorker(channel.scope, { fetch: gated.fetch });
  const client = createBacktestClient(channel.port);
  assert.equal(channel.listening, 1);
  const pending = client.run(REQUEST);
  const [request] = channel.requests;
  assert.ok(
    request !== undefined && /^backtest-[0-9a-z]+-1$/.test(request.runId)
  );
  client.dispose();
  assert.deepEqual(await pending, { ok: false, error: { kind: "cancelled" } });
  assert.equal(channel.listening, 0);
  assert.deepEqual(await client.run(REQUEST), {
    ok: false,
    error: { kind: "internal", message: "the backtest client is disposed" },
  });
  assert.equal(channel.requests.length, 2);
  client.dispose();
});
