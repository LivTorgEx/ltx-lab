import assert from "node:assert/strict";
import { test } from "node:test";

import { startBacktestWorker } from "./start";
import type { JsonValue } from "@ltx-lab/engine";
import type { KlineFetch, KlineHttpResponse } from "../data/klines";
import type {
  BacktestProgram,
  BacktestRunRequest,
  BacktestWorkerEvent,
  BacktestWorkerRequest,
} from "../protocol";
import type {
  BacktestWorkerMessage,
  BacktestWorkerPostOptions,
  BacktestWorkerScope,
} from "./start";

const MINUTE = 60_000;
const T0 = Date.UTC(2025, 8, 30);

// The browser globals fit the structural scope (type-level check).
export const windowFits = (scope: Window): BacktestWorkerScope => scope;

const PROGRAM: BacktestProgram = {
  source: ["fn main():", '    position.open("long", 1)'].join("\n"),
  legKey: "leg-1",
  actions: [],
  hasModules: false,
};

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
  program: PROGRAM,
  bot: { direction: "both", margin: 1000, leverage: 1, marginMode: null },
  fees: { market: 0.0005, limit: 0.0002 },
  scenario: [],
  startSignal: null,
  forecast: null,
};

function rows(): JsonValue[] {
  return Array.from({ length: 5 }, (_, index) => ({
    time: T0 + index * MINUTE,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100.5 + index,
    qty_buy: 1,
    qty_sell: 1,
  }));
}

function response(body: JsonValue): KlineHttpResponse {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

const servedFetch: KlineFetch = () => Promise.resolve(response(rows()));

/** A fetch that only settles when its request is aborted (like `fetch`). */
const hangingFetch: KlineFetch = (_, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")), {
      once: true,
    });
  });

type Waiter = {
  readonly match: (event: BacktestWorkerEvent) => boolean;
  readonly resolve: (event: BacktestWorkerEvent) => void;
};

/** An in-memory worker scope. */
class FakeScope implements BacktestWorkerScope {
  readonly posted: BacktestWorkerEvent[] = [];
  /** The buffers each post transferred. */
  readonly transferred: ArrayBuffer[][] = [];
  private readonly listeners: ((
    event: BacktestWorkerMessage<BacktestWorkerRequest>
  ) => void)[] = [];
  private waiters: Waiter[] = [];
  private readonly reject: ((event: BacktestWorkerEvent) => boolean) | null;

  constructor(reject: ((event: BacktestWorkerEvent) => boolean) | null = null) {
    this.reject = reject;
  }

  postMessage(
    message: BacktestWorkerEvent,
    options?: BacktestWorkerPostOptions
  ): void {
    if (this.reject !== null && this.reject(message)) {
      throw new Error("postMessage failed");
    }
    // Everything a worker posts must survive structured clone.
    const transfer = options?.transfer ?? [];
    const copy = structuredClone(message, { transfer });
    this.posted.push(copy);
    this.transferred.push(transfer);
    const waiting = this.waiters;
    this.waiters = [];
    for (const waiter of waiting) {
      if (waiter.match(copy)) {
        waiter.resolve(copy);
      } else {
        this.waiters.push(waiter);
      }
    }
  }

  addEventListener(
    _type: "message",
    listener: (event: BacktestWorkerMessage<BacktestWorkerRequest>) => void
  ): void {
    this.listeners.push(listener);
  }

  send(message: BacktestWorkerRequest): void {
    for (const listener of this.listeners) {
      listener({ data: message });
    }
  }

  next(
    match: (event: BacktestWorkerEvent) => boolean
  ): Promise<BacktestWorkerEvent> {
    const found = this.posted.find(match);
    if (found !== undefined) {
      return Promise.resolve(found);
    }
    return new Promise((resolve) => {
      this.waiters.push({ match, resolve });
    });
  }

  ended(runId: string): Promise<BacktestWorkerEvent> {
    return this.next(
      (event) =>
        event.runId === runId &&
        (event.type === "result" || event.type === "failed")
    );
  }
}

test("a run posts its requirements, progress and result", async () => {
  const scope = new FakeScope();
  startBacktestWorker(scope, {
    fetch: servedFetch,
    wait: () => Promise.resolve(),
  });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  const end = await scope.ended("r1");
  assert.equal(end.type, "result");
  if (end.type !== "result") {
    return;
  }
  assert.equal(end.result.positions.length, 1);
  assert.equal(end.result.positions[0]?.orders[0]?.price, 100);
  const types = scope.posted.map((event) => event.type);
  assert.equal(types[0], "compiled");
  assert.equal(types[types.length - 1], "result");
  assert.ok(types.includes("progress"));
  assert.ok(scope.posted.every((event) => event.runId === "r1"));
});

test("the result's columns are transferred, not copied", async () => {
  const scope = new FakeScope();
  startBacktestWorker(scope, {
    fetch: servedFetch,
    wait: () => Promise.resolve(),
  });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  const end = await scope.ended("r1");
  assert.ok(end.type === "result");
  // 8 candle, 8 equity and 2 × 7 open-position columns, 5 bars each.
  const transfer = scope.transferred[scope.posted.indexOf(end)] ?? [];
  assert.equal(transfer.length, 30);
  assert.ok(transfer.every((buffer) => buffer.byteLength === 0));
  assert.deepEqual(
    Array.from(end.result.candles.timestamp),
    Array.from({ length: 5 }, (_, index) => T0 + index * MINUTE)
  );
  assert.equal(end.result.equity.pnl.length, 5);
  assert.ok(
    scope.transferred
      .filter((_, index) => scope.posted[index]?.type !== "result")
      .every((buffers) => buffers.length === 0)
  );
});

test("cancel stops a run; a cancel for an unknown run is ignored", async () => {
  const scope = new FakeScope();
  startBacktestWorker(scope, { fetch: hangingFetch });
  scope.send({ type: "cancel", runId: "nobody" });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  await scope.next((event) => event.type === "progress");
  scope.send({ type: "cancel", runId: "r1" });
  assert.deepEqual(await scope.ended("r1"), {
    type: "failed",
    runId: "r1",
    error: { kind: "cancelled" },
  });
});

test("a second run with a running id fails at once; the first goes on", async () => {
  const scope = new FakeScope();
  startBacktestWorker(scope, { fetch: hangingFetch });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  assert.deepEqual(await scope.ended("r1"), {
    type: "failed",
    runId: "r1",
    error: { kind: "invalid_request", message: "run r1 is already running" },
  });
  const isCancelled = (event: BacktestWorkerEvent): boolean =>
    event.type === "failed" && event.error.kind === "cancelled";
  scope.send({ type: "cancel", runId: "r1" });
  const first = await scope.next(isCancelled);
  // The id is free again once the run ended.
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  await scope.next(
    (event) =>
      event.type === "compiled" &&
      scope.posted.indexOf(event) > scope.posted.indexOf(first)
  );
  scope.send({ type: "cancel", runId: "r1" });
  await scope.next((event) => isCancelled(event) && event !== first);
  assert.deepEqual(
    scope.posted.map((event) => event.type),
    [
      "compiled",
      "progress",
      "failed",
      "failed",
      "compiled",
      "progress",
      "failed",
    ]
  );
});

test("request errors are posted as failed runs", async () => {
  const scope = new FakeScope();
  startBacktestWorker(scope, { fetch: servedFetch });
  scope.send({
    type: "run",
    runId: "bad",
    request: { ...REQUEST, program: { ...PROGRAM, hasModules: true } },
  });
  const end = await scope.ended("bad");
  assert.equal(end.type, "failed");
  assert.ok(end.type === "failed" && end.error.kind === "unsupported");
});

test("an unexpected exception ends the run as an internal failure", async () => {
  const scope = new FakeScope((event) => event.type === "compiled");
  startBacktestWorker(scope, { fetch: servedFetch });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  assert.deepEqual(await scope.ended("r1"), {
    type: "failed",
    runId: "r1",
    error: {
      kind: "internal",
      message: "the browser backtest stopped on an unexpected error",
    },
  });
});

test("the worker reuses its last fetch for the same plan and fetches a new start", async () => {
  const scope = new FakeScope();
  const urls: string[] = [];
  startBacktestWorker(scope, {
    fetch: (url, init) => {
      urls.push(url);
      return servedFetch(url, init);
    },
    wait: () => Promise.resolve(),
  });
  scope.send({ type: "run", runId: "r1", request: REQUEST });
  assert.equal((await scope.ended("r1")).type, "result");
  assert.equal(urls.length, 1);
  scope.send({
    type: "run",
    runId: "r2",
    request: { ...REQUEST, bot: { ...REQUEST.bot, margin: 500 } },
  });
  assert.equal((await scope.ended("r2")).type, "result");
  assert.equal(urls.length, 1);
  scope.send({
    type: "run",
    runId: "r3",
    request: {
      ...REQUEST,
      range: { start: T0 - MINUTE, end: REQUEST.range.end },
    },
  });
  assert.equal((await scope.ended("r3")).type, "result");
  assert.equal(urls.length, 2);
});
