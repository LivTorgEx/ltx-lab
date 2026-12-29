// Run time and result shape of long browser runs. The per-bar
// columns (candles, equity, open positions) are transferred, not copied, and
// have a fixed size per bar; repeats merge into one marker or diagnostic, and
// every fill of every position is listed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { planKlineFetches } from "../data/klines";
import { backtestBarMemory } from "../report/barMemory";
import { prepareBacktestRun, simulateBacktestRun } from "./runner";
import type { Candle } from "@ltx-lab/ta";
import type {
  BacktestActionDefinition,
  BacktestRunRequest,
  ScenarioEvent,
} from "../protocol";
import type { BacktestResult } from "../result";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
/** 30 Sep 2025 00:00 UTC. */
const T0 = Date.UTC(2025, 8, 30);

/** 1m candles from `start` swinging ±`swing` around 100 every ~2 hours. */
function swingingCandles(
  start: number,
  count: number,
  swing: number
): Candle[] {
  const candles: Candle[] = [];
  let open = 100;
  for (let index = 0; index < count; index += 1) {
    const close = 100 + swing * Math.sin(index / 20) + 0.1 * Math.sin(index);
    candles.push({
      timestamp: start + index * MINUTE,
      open,
      high: Math.max(open, close) + 0.2,
      low: Math.min(open, close) - 0.2,
      close,
      volume: 10,
      qty_buy: 6,
      qty_sell: 4,
    });
    open = close;
  }
  return candles;
}

type BudgetRun = {
  readonly source: string;
  readonly days: number;
  readonly swing: number;
  readonly actions?: readonly BacktestActionDefinition[];
  readonly scenario?: readonly ScenarioEvent[];
};

async function simulate(
  run: BudgetRun
): Promise<{ readonly result: BacktestResult; readonly elapsedMs: number }> {
  const request: BacktestRunRequest = {
    marketDataBaseUrl: "https://market-data.test/",
    quality: "candle_1m",
    range: { start: T0, end: T0 + run.days * DAY },
    symbol: {
      symbolKey: "exchange#base-quote#swap",
      priceTickSize: "0.01",
      qtyStepSize: "0.001",
      minOrderQty: "0.001",
      minNotional: null,
    },
    program: {
      source: run.source,
      legKey: "leg-1",
      actions: run.actions ?? [],
      hasModules: false,
    },
    bot: { direction: "both", margin: 1000, leverage: 1, marginMode: null },
    fees: { market: 0.0005, limit: 0.0002 },
    scenario: run.scenario ?? [],
    startSignal: null,
    forecast: null,
  };
  const prepared = prepareBacktestRun(request);
  if (!prepared.ok) {
    throw new Error(JSON.stringify(prepared.error));
  }
  const { program } = prepared.run;
  if (program === null) {
    throw new Error("the run has no program");
  }
  const planned = planKlineFetches(
    request.quality,
    request.range,
    program.requirements
  );
  if (!planned.ok) {
    throw new Error(JSON.stringify(planned.error));
  }
  const warmup = 100;
  const candles = swingingCandles(
    T0 - warmup * MINUTE,
    warmup + run.days * 1440,
    run.swing
  );
  const started = Date.now();
  const outcome = await simulateBacktestRun(
    prepared.run,
    planned.plan,
    { candles: new Map([[60, candles]]), gaps: [] },
    {
      signal: new AbortController().signal,
      yieldControl: () => Promise.resolve(),
    }
  );
  const elapsedMs = Date.now() - started;
  if (!outcome.ok) {
    throw new Error(JSON.stringify(outcome.error));
  }
  return { result: outcome.result, elapsedMs };
}

/** Columns per bar: 8 candle, 8 equity and 2 × 7 open-position columns. */
const COLUMNS_PER_BAR = 30;

test("a long noisy run stays within its time budget; repeats merge", async () => {
  // The longest history of a Simulation (6 months, at most 184 days) and a
  // 30-day forecast.
  const days = 184 + 30;
  const bars = days * 1440;
  // Every bar: three indicator reads, an alert, a report that changes and
  // an open below the symbol minimum.
  const source = [
    "// @program(timeframe=60)",
    "fn main():",
    "    return None",
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    "    let fast = ta.ema(9).value",
    "    let slow = ta.ema(21).value",
    "    let rsi = ta.rsi(14).value",
    '    alert.info("bar closed")',
    "    bot.report(Any{fast: fast, slow: slow})",
    '    position.open("long", 0.0001)',
  ].join("\n");
  const { result, elapsedMs } = await simulate({ source, days, swing: 3 });

  // Generous for slow CI machines; about 10 s locally.
  assert.ok(elapsedMs < 60_000, `took ${elapsedMs} ms`);
  assert.deepEqual(backtestBarMemory(result), {
    bars,
    bytes: bars * COLUMNS_PER_BAR * 8,
  });

  // Indicators are configurations, not per-bar values.
  assert.deepEqual(
    result.indicators.map((indicator) => indicator.title),
    ["ema(9) 1m", "ema(21) 1m", "rsi(14) 1m"]
  );
  // The same alert on every bar is one marker.
  const alerts = result.markers.filter((marker) => marker.kind === "alert");
  assert.deepEqual(
    alerts.map((marker) => [marker.count, marker.time, marker.last_time]),
    [[bars, T0 + MINUTE, T0 + days * DAY]]
  );
  // The same skipped open on every bar is one diagnostic.
  const skipped = result.diagnostics.filter(
    (diagnostic) => diagnostic.kind === "skipped_open"
  );
  assert.deepEqual(
    skipped.map((diagnostic) => diagnostic.count),
    [bars]
  );
  assert.ok(result.diagnostics.length <= 4);
});

test("a churning grid lists every resting order and every fill", async () => {
  const source = [
    "fn main():",
    "    return None",
    "",
    '@on_action("grid")',
    "fn start_grid(values):",
    "    algo.grid.long(90, 110, 40, 0)",
  ].join("\n");
  const { result, elapsedMs } = await simulate({
    source,
    days: 10,
    swing: 6,
    actions: [{ code: "grid", name: "Grid", params: [] }],
    scenario: [
      { id: "grid", time_ms: T0, kind: "action", code: "grid", values: {} },
    ],
  });
  assert.ok(elapsedMs < 60_000, `took ${elapsedMs} ms`);
  // About 11,000 resting orders are placed, and every one is listed.
  assert.ok(result.orders.length > 10_000, `${result.orders.length} orders`);
  assert.ok(result.orders.every((order, index) => order.id === index + 1));
  // The long-lived grid position lists more than 1,000 fills, and the
  // listed fills add up to the run totals.
  assert.ok(
    result.positions.some((position) => position.orders.length > 1000),
    result.positions.map((position) => position.orders.length).join(", ")
  );
  const fills = result.positions.flatMap((position) => position.orders);
  const volume = fills.reduce((sum, fill) => sum + fill.amount, 0);
  const fee = fills.reduce((sum, fill) => sum + (fill.fee ?? 0), 0);
  assert.ok(Math.abs(volume - result.summary.volume) <= 1e-6 * volume);
  assert.ok(Math.abs(fee - result.summary.fee) <= 1e-6 * fee);
  assert.deepEqual(backtestBarMemory(result), {
    bars: 10 * 1440,
    bytes: 10 * 1440 * COLUMNS_PER_BAR * 8,
  });
});
