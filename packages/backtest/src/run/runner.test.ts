// End-to-end runs on synthetic candles: request → compile → fetch (fake
// market-data API) → simulation → result.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ExponentialMovingAverage } from "@ltx-lab/ta";
import { KlineFetchCache } from "../data/klines";
import { generateForecast } from "../forecast/generate";
import { backtestSeedError, prepareBacktestRun, runBacktest } from "./runner";
import type { BotDirection, JsonValue } from "@ltx-lab/engine";
import type { Candle } from "@ltx-lab/ta";
import type { KlineFetch, KlineHttpResponse } from "../data/klines";
import type {
  BacktestActionDefinition,
  BacktestForecastSpec,
  BacktestMarginMode,
  BacktestQuality,
  BacktestRange,
  BacktestRunRequest,
  BacktestSeed,
  BacktestStartSignal,
  ScenarioEvent,
} from "../protocol";
import type {
  BacktestMarker,
  BacktestPosition,
  BacktestResult,
} from "../result";
import type {
  BacktestRunOptions,
  BacktestRunOutcome,
  BacktestRunUpdate,
} from "./runner";

const MINUTE = 60_000;
const FIVE_MINUTES = 5 * MINUTE;
/** 30 Sep 2025 00:00 UTC. */
const T0 = Date.UTC(2025, 8, 30);
const SYMBOL_KEY = "exchange#base-quote#swap";

function lines(...source: string[]): string {
  return source.join("\n");
}

function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

/** 1m candles from `start`, one per close; open = previous close. */
function minuteCandles(start: number, closes: readonly number[]): Candle[] {
  return closes.map((close, index) => {
    const open = closes[index - 1] ?? close;
    return {
      timestamp: start + index * MINUTE,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume: 10,
      qty_buy: 6,
      qty_sell: 4,
    };
  });
}

/** Candles of `timeframeMs` built from 1m candles (epoch-aligned buckets). */
function aggregate(candles: readonly Candle[], timeframeMs: number): Candle[] {
  const buckets = new Map<number, Candle[]>();
  for (const candle of candles) {
    const bucket = Math.floor(candle.timestamp / timeframeMs) * timeframeMs;
    const members = buckets.get(bucket) ?? [];
    members.push(candle);
    buckets.set(bucket, members);
  }
  const result: Candle[] = [];
  for (const [timestamp, members] of buckets) {
    const first = members[0];
    const last = members[members.length - 1];
    if (first === undefined || last === undefined) {
      continue;
    }
    result.push({
      timestamp,
      open: first.open,
      high: Math.max(...members.map((member) => member.high)),
      low: Math.min(...members.map((member) => member.low)),
      close: last.close,
      volume: members.reduce((sum, member) => sum + member.volume, 0),
      qty_buy: members.reduce((sum, member) => sum + (member.qty_buy ?? 0), 0),
      qty_sell: members.reduce(
        (sum, member) => sum + (member.qty_sell ?? 0),
        0
      ),
    });
  }
  return result;
}

function jsonResponse(status: number, body: JsonValue): KlineHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

/** A fake `/api/klines`: serves the series of each timeframe (seconds). */
class FakeMarket {
  readonly urls: string[] = [];
  private readonly series: ReadonlyMap<number, readonly Candle[]>;
  private readonly status: number;

  constructor(series: ReadonlyMap<number, readonly Candle[]>, status = 200) {
    this.series = series;
    this.status = status;
  }

  readonly fetch: KlineFetch = (url) => {
    this.urls.push(url);
    if (this.status !== 200) {
      return Promise.resolve(
        jsonResponse(this.status, { error: "symbol not found" })
      );
    }
    const query = new URL(url).searchParams;
    const timeframe = Number(query.get("timeframe"));
    const start = Number(query.get("time_start"));
    const end = Number(query.get("time_end"));
    const limit = Number(query.get("limit"));
    const rows: JsonValue[] = (this.series.get(timeframe) ?? [])
      .filter((candle) => candle.timestamp >= start && candle.timestamp < end)
      .slice(-limit)
      .map((candle) => ({
        symbol_key: SYMBOL_KEY,
        timeframe,
        time: candle.timestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        qty_buy: candle.qty_buy ?? 0,
        qty_sell: candle.qty_sell ?? 0,
        asset_buy: 0,
        asset_sell: 0,
      }));
    return Promise.resolve(jsonResponse(200, rows));
  };
}

function minuteMarket(candles: readonly Candle[]): FakeMarket {
  return new FakeMarket(new Map([[60, candles]]));
}

type RequestParts = {
  readonly source: string;
  readonly bars?: number;
  /** Replaces the range of `bars` 1m bars from T0. */
  readonly range?: BacktestRange;
  readonly quality?: BacktestQuality;
  readonly scenario?: readonly ScenarioEvent[];
  readonly actions?: readonly BacktestActionDefinition[];
  readonly hasModules?: boolean;
  readonly direction?: BotDirection;
  readonly margin?: number;
  readonly leverage?: number;
  readonly marginMode?: BacktestMarginMode | null;
  readonly minOrderQty?: string | null;
  readonly qtyStepSize?: string;
  readonly startSignal?: BacktestStartSignal | null;
  readonly forecast?: BacktestForecastSpec | null;
};

function backtestRequest(parts: RequestParts): BacktestRunRequest {
  return {
    marketDataBaseUrl: "https://market-data.test/",
    quality: parts.quality ?? "candle_1m",
    range: parts.range ?? {
      start: T0,
      end: T0 + (parts.bars ?? 30) * MINUTE,
    },
    symbol: {
      symbolKey: SYMBOL_KEY,
      priceTickSize: "0.01",
      qtyStepSize: parts.qtyStepSize ?? "0.001",
      minOrderQty:
        parts.minOrderQty === undefined ? "0.001" : parts.minOrderQty,
      minNotional: null,
    },
    program: {
      source: parts.source,
      legKey: "leg-1",
      actions: parts.actions ?? [],
      hasModules: parts.hasModules ?? false,
    },
    bot: {
      direction: parts.direction ?? "both",
      margin: parts.margin ?? 1000,
      leverage: parts.leverage ?? 1,
      marginMode: parts.marginMode ?? null,
    },
    fees: { market: 0.0005, limit: 0.0002 },
    scenario: parts.scenario ?? [],
    startSignal: parts.startSignal ?? null,
    forecast: parts.forecast ?? null,
  };
}

function runOptions(
  market: FakeMarket,
  extra: Partial<BacktestRunOptions> = {}
): BacktestRunOptions {
  return {
    signal: new AbortController().signal,
    fetch: market.fetch,
    wait: () => Promise.resolve(),
    yieldControl: () => Promise.resolve(),
    ...extra,
  };
}

function succeeded(outcome: BacktestRunOutcome): BacktestResult {
  if (!outcome.ok) {
    throw new Error(`run failed: ${JSON.stringify(outcome.error)}`);
  }
  return outcome.result;
}

async function runResult(
  request: BacktestRunRequest,
  market: FakeMarket
): Promise<BacktestResult> {
  return succeeded(await runBacktest(request, runOptions(market)));
}

function reports(markers: readonly BacktestMarker[]): JsonValue[] {
  const payloads: JsonValue[] = [];
  for (const marker of markers) {
    if (marker.kind === "report") {
      payloads.push(marker.payload);
    }
  }
  return payloads;
}

type ReportAt = { readonly time: number; readonly payload: JsonValue };

function reportsAt(markers: readonly BacktestMarker[]): ReportAt[] {
  const found: ReportAt[] = [];
  for (const marker of markers) {
    if (marker.kind === "report") {
      found.push({ time: marker.time, payload: marker.payload });
    }
  }
  return found;
}

function numberAt(payload: JsonValue, index: number): number {
  if (!Array.isArray(payload)) {
    throw new Error("report payload is not an array");
  }
  const value = payload[index];
  if (typeof value !== "number") {
    throw new Error(`report payload item ${index} is not a number`);
  }
  return value;
}

/** Flat closes around 100 with a gentle wave; never far from 100. */
function waveCloses(count: number): number[] {
  return Array.from({ length: count }, (_, index) => 100 + Math.sin(index / 3));
}

const NO_MAIN = lines("fn main():", "    return None", "");

// ---------------------------------------------------------------------------

const EMA_CROSS = lines(
  "// @program(timeframe=60)",
  NO_MAIN,
  "@on_indicator(60)",
  "fn on_bar():",
  "    let diff = ta.emacross(3, 8).value",
  "    let previous = ta.emacross(3, 8)[1].value",
  "    if previous <= 0 and diff > 0:",
  '        position.close("short", "cross up")',
  '        position.open("long", 1)',
  "    if previous >= 0 and diff < 0:",
  '        position.close("long", "cross down")',
  '        position.open("short", 1)'
);

/** Down, up, then a sharp fall: 10 warm-up bars plus 60 simulated bars. */
function crossCloses(): number[] {
  const closes: number[] = [];
  for (let step = 0; step < 30; step += 1) {
    closes.push(130 - step);
  }
  for (let step = 1; step <= 20; step += 1) {
    closes.push(101 + step * 1.5);
  }
  for (let step = 1; step <= 20; step += 1) {
    closes.push(131 - step * 3);
  }
  return closes;
}

type Cross = {
  readonly time: number;
  readonly side: "long" | "short";
  readonly price: number;
};

/** EMA difference of the 9 closed bars ending at `index` (window recompute). */
function windowDifferences(
  candles: readonly Candle[],
  index: number
): number[] {
  const fast = new ExponentialMovingAverage(3);
  const slow = new ExponentialMovingAverage(8);
  return candles
    .slice(index - 8, index + 1)
    .map((candle) => fast.next(candle.close) - slow.next(candle.close));
}

function expectedCrosses(candles: readonly Candle[]): Cross[] {
  const crosses: Cross[] = [];
  for (const [index, candle] of candles.entries()) {
    if (candle.timestamp < T0) {
      continue;
    }
    const differences = windowDifferences(candles, index);
    const diff = differences[8];
    const previous = differences[7];
    if (diff === undefined || previous === undefined) {
      continue;
    }
    const time = candle.timestamp + MINUTE;
    if (previous <= 0 && diff > 0) {
      crosses.push({ time, side: "long", price: candle.close });
    }
    if (previous >= 0 && diff < 0) {
      crosses.push({ time, side: "short", price: candle.close });
    }
  }
  return crosses;
}

test("an EMA-cross program opens and reverses positions at bar closes", async () => {
  const candles = minuteCandles(T0 - 10 * MINUTE, crossCloses());
  const market = minuteMarket(candles);
  const result = await runResult(
    backtestRequest({ source: EMA_CROSS, bars: 60 }),
    market
  );

  const crosses = expectedCrosses(candles);
  assert.ok(crosses.length >= 2, "the data must contain two crosses");
  assert.deepEqual(
    result.positions.map((position) => position.side),
    crosses.map((cross) => cross.side)
  );
  for (const [index, cross] of crosses.entries()) {
    const position = result.positions[index];
    assert.ok(position !== undefined);
    const [entry] = position.orders;
    assert.ok(entry !== undefined);
    assert.equal(entry.created_at, cross.time);
    assert.equal(entry.price, cross.price);
    assert.equal(entry.order_type, "market");
    assert.equal(Math.abs(entry.qty), 1);
    const exit = position.orders[position.orders.length - 1];
    assert.ok(exit !== undefined && exit !== entry);
    const next = crosses[index + 1];
    if (next === undefined) {
      assert.equal(exit.note, "backtest end");
    } else {
      assert.equal(exit.update_at, next.time);
      assert.equal(exit.note, next.side === "long" ? "cross up" : "cross down");
    }
  }

  // Warm-up: 9 closed bars before the start, fetched from start − 10 bars.
  const first = market.urls[0];
  assert.ok(first !== undefined);
  assert.equal(
    new URL(first).searchParams.get("time_start"),
    String(T0 - 10 * MINUTE)
  );

  // The program's indicator, as a configuration the chart draws.
  assert.deepEqual(result.indicators, [
    {
      name: "emacross",
      params: [3, 8],
      timeframe: 60,
      pane: "sub",
      title: "emacross(3,8) 1m",
    },
  ]);

  // Summary: gross profit and fees of all positions.
  const profit = result.positions.reduce(
    (sum, position) => sum + position.total_profit,
    0
  );
  near(result.summary.profit, profit);
  assert.equal(result.summary.margin, 1000);
  assert.equal(result.summary.margin_leverage, 1);
  assert.ok(result.pnl.length >= 1);
  assert.deepEqual(result.diagnostics, []);
});

test("@on_indicator runs only on closed bars, two-phase across timeframes", async () => {
  const minutes = minuteCandles(T0 - 10 * MINUTE, waveCloses(40));
  const market = new FakeMarket(
    new Map([
      [60, minutes],
      [300, aggregate(minutes, FIVE_MINUTES)],
    ])
  );
  const source = lines(
    "// @program(timeframe=60)",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_minute():",
    "    bot.report([60, ta.candle().time, ta.secure(300, ta.candle()).time])",
    "",
    "@on_indicator(300)",
    "fn on_five():",
    "    bot.report([300, ta.secure(300, ta.candle()).time, ta.candle().time])"
  );
  const result = await runResult(backtestRequest({ source, bars: 30 }), market);
  const found = reportsAt(result.markers);
  const minute = found.filter((report) => numberAt(report.payload, 0) === 60);
  const five = found.filter((report) => numberAt(report.payload, 0) === 300);

  assert.equal(minute.length, 30);
  for (const [index, report] of minute.entries()) {
    const close = T0 + (index + 1) * MINUTE;
    assert.equal(report.time, close);
    // The newest 1m bar is the one that just closed.
    assert.equal(numberAt(report.payload, 1), close - MINUTE);
    // The newest closed 5m bar; at a 5m close it is the bar closing now,
    // because every context is rebuilt before any handler runs.
    const lastFive =
      Math.floor(close / FIVE_MINUTES) * FIVE_MINUTES - FIVE_MINUTES;
    assert.equal(numberAt(report.payload, 2), lastFive);
  }

  assert.equal(five.length, 6);
  for (const [index, report] of five.entries()) {
    const close = T0 + (index + 1) * FIVE_MINUTES;
    assert.equal(report.time, close);
    assert.equal(numberAt(report.payload, 1), close - FIVE_MINUTES);
    assert.equal(numberAt(report.payload, 2), close - MINUTE);
  }

  // At a shared close the smaller timeframe runs first.
  const order = found
    .filter((report) => report.time === T0 + FIVE_MINUTES)
    .map((report) => numberAt(report.payload, 0));
  assert.deepEqual(order, [60, 300]);
});

const SET_MARGIN_ACTION: BacktestActionDefinition = {
  code: "set_margin",
  name: "Set margin",
  params: [{ name: "Margin", code: "margin", variant: "Number" }],
};

test("a scenario action changes the behaviour from the bar close it applies at", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    NO_MAIN,
    '@on_action("set_margin")',
    "fn on_set_margin(values):",
    '    position.set_margin("long", values.margin)',
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    '    position.close("long", "roll")',
    '    position.open("long", $.bot.config.position_margins.long / $.current_price)'
  );
  const event: ScenarioEvent = {
    id: "margin-down",
    time_ms: T0 + 20 * MINUTE + 30_000,
    kind: "action",
    code: "set_margin",
    values: { margin: 50 },
  };
  const candles = minuteCandles(T0 - 2 * MINUTE, waveCloses(32));
  const result = await runResult(
    backtestRequest({
      source,
      bars: 30,
      leverage: 2,
      margin: 100,
      actions: [SET_MARGIN_ACTION],
      scenario: [event],
    }),
    minuteMarket(candles)
  );

  // The event applies at the close of the first bar closing at or after it.
  const applied = result.markers.filter((marker) => marker.kind === "scenario");
  assert.equal(applied.length, 1);
  const [marker] = applied;
  assert.ok(marker !== undefined && marker.kind === "scenario");
  assert.equal(marker.time, T0 + 21 * MINUTE);
  assert.deepEqual(marker.event, event);

  // One position per bar; its notional follows the long margin: 100 until
  // the indicator handler of the event's bar, 50 from the next bar on.
  assert.equal(result.positions.length, 30);
  for (const position of result.positions) {
    const [entry] = position.orders;
    assert.ok(entry !== undefined);
    const margin = entry.created_at <= T0 + 21 * MINUTE ? 100 : 50;
    assert.ok(
      entry.amount <= margin && entry.amount > margin - 0.001 * entry.price,
      `notional ${entry.amount} at ${entry.created_at} for margin ${margin}`
    );
  }
  assert.deepEqual(result.diagnostics, []);
});

test("a scenario signal runs @on_signal at the bar close on the variables main set", async () => {
  const source = lines(
    "let signals = 0",
    "fn main():",
    "    signals = 100",
    '    bot.report(["main", signals])',
    "",
    "@on_signal()",
    "fn on_signal(signal):",
    "    signals = signals + 1",
    "    bot.report([signal.code, signal.direction, signal.price, signal.values.size, signals])",
    "    position.open(signal.direction, signal.values.size)"
  );
  const candles = minuteCandles(T0, waveCloses(30));
  const events: ScenarioEvent[] = [
    {
      id: "late",
      time_ms: T0 + 12 * MINUTE,
      kind: "signal",
      code: "go_short",
      direction: "short",
      values: { size: 2 },
    },
    {
      id: "early",
      time_ms: T0 + 5 * MINUTE,
      kind: "signal",
      code: "go_long",
      direction: "long",
      values: { size: 1 },
    },
  ];
  const result = await runResult(
    backtestRequest({ source, scenario: events }),
    minuteMarket(candles)
  );
  const closeAt = (time: number): number => {
    const candle = candles.find((item) => item.timestamp + MINUTE === time);
    assert.ok(candle !== undefined);
    return candle.close;
  };
  // `main` runs once, at the range start; each signal runs @on_signal on
  // the persistent variables.
  assert.deepEqual(reportsAt(result.markers), [
    { time: T0, payload: ["main", 100] },
    {
      time: T0 + 5 * MINUTE,
      payload: ["go_long", "long", closeAt(T0 + 5 * MINUTE), 1, 101],
    },
    {
      time: T0 + 12 * MINUTE,
      payload: ["go_short", "short", closeAt(T0 + 12 * MINUTE), 2, 102],
    },
  ]);
  assert.deepEqual(
    result.positions.map((position) => [
      position.side,
      position.orders[0]?.created_at,
      position.orders[0]?.qty,
    ]),
    [
      ["long", T0 + 5 * MINUTE, 1],
      ["short", T0 + 12 * MINUTE, -2],
    ]
  );
  assert.deepEqual(
    result.markers
      .filter((marker) => marker.kind === "scenario")
      .map((marker) => marker.time),
    [T0 + 5 * MINUTE, T0 + 12 * MINUTE]
  );
});

test("a failing handler becomes a diagnostic and marker; the run continues", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    "let count = 0",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_bar():",
    "    count = count + 1",
    "    if count == 3:",
    '        position.open("long", 1)',
    '        return Err("third bar fails")',
    "    if count == 5:",
    '        position.open("long", 1)'
  );
  const candles = minuteCandles(T0 - 2 * MINUTE, waveCloses(12));
  const result = await runResult(
    backtestRequest({ source, bars: 10 }),
    minuteMarket(candles)
  );
  assert.deepEqual(result.diagnostics, [
    {
      time: T0 + 3 * MINUTE,
      last_time: T0 + 3 * MINUTE,
      count: 1,
      kind: "handler_error",
      message: "on_indicator(60): program returned an error: third bar fails",
    },
  ]);
  const errors = result.markers.filter(
    (marker) => marker.kind === "handler_error"
  );
  assert.deepEqual(
    errors.map((marker) =>
      marker.kind === "handler_error"
        ? [marker.time, marker.handler, marker.message]
        : []
    ),
    [
      [
        T0 + 3 * MINUTE,
        "on_indicator(60)",
        "program returned an error: third bar fails",
      ],
    ]
  );
  // The failed run's open was discarded; the count it raised was kept, so
  // the fifth bar opens.
  assert.deepEqual(
    result.positions.map((position) => position.orders[0]?.created_at),
    [T0 + 5 * MINUTE]
  );
});

test("programs that need WASM modules are refused before any fetch", async () => {
  const market = minuteMarket(minuteCandles(T0, waveCloses(30)));
  const pinned = await runBacktest(
    backtestRequest({ source: NO_MAIN, hasModules: true }),
    runOptions(market)
  );
  assert.deepEqual(pinned, {
    ok: false,
    error: {
      kind: "unsupported",
      feature: "modules",
      message:
        "the strategy leg uses WASM modules, which only the server backtest runs",
    },
  });
  const started = await runBacktest(
    backtestRequest({
      source: lines('let engine = module.start("alpha")', NO_MAIN),
    }),
    runOptions(market)
  );
  assert.equal(started.ok, false);
  assert.ok(!started.ok && started.error.kind === "unsupported");
  assert.ok(
    !started.ok &&
      started.error.kind === "unsupported" &&
      started.error.feature === "modules"
  );
  assert.deepEqual(market.urls, []);
});

test("compile errors carry the offset and the line", async () => {
  const market = minuteMarket([]);
  const outcome = await runBacktest(
    backtestRequest({ source: lines("fn main():", "    let x = (1 +") }),
    runOptions(market)
  );
  assert.equal(outcome.ok, false);
  if (outcome.ok || outcome.error.kind !== "compile") {
    throw new Error("expected a compile error");
  }
  assert.ok(outcome.error.offset !== null);
  assert.equal(outcome.error.location?.line, 2);
  assert.deepEqual(market.urls, []);
});

test("cancelling stops the run during the fetch and during the simulation", async () => {
  const candles = minuteCandles(T0 - 10 * MINUTE, crossCloses());
  const duringFetch = new AbortController();
  const market = minuteMarket(candles);
  const fetchOnce: KlineFetch = (url, init) => {
    duringFetch.abort();
    return market.fetch(url, init);
  };
  assert.deepEqual(
    await runBacktest(backtestRequest({ source: EMA_CROSS, bars: 60 }), {
      ...runOptions(market),
      signal: duringFetch.signal,
      fetch: fetchOnce,
    }),
    { ok: false, error: { kind: "cancelled" } }
  );

  const duringSimulation = new AbortController();
  let pauses = 0;
  const updates: BacktestRunUpdate[] = [];
  const outcome = await runBacktest(
    backtestRequest({ source: EMA_CROSS, bars: 60 }),
    {
      ...runOptions(minuteMarket(candles)),
      signal: duringSimulation.signal,
      yieldIntervalMs: 0,
      yieldControl: () => {
        pauses += 1;
        if (pauses === 5) {
          duringSimulation.abort();
        }
        return Promise.resolve();
      },
      onUpdate: (update) => updates.push(update),
    }
  );
  assert.deepEqual(outcome, { ok: false, error: { kind: "cancelled" } });
  assert.equal(pauses, 5);
  const simulated = updates.filter(
    (update) => update.type === "progress" && update.phase === "simulate"
  );
  assert.ok(simulated.length > 0);
  assert.ok(
    simulated.every(
      (update) => update.type === "progress" && update.percent < 100
    )
  );
});

test("updates report the requirements, then fetch and simulate progress", async () => {
  const candles = minuteCandles(T0 - 10 * MINUTE, crossCloses());
  const updates: BacktestRunUpdate[] = [];
  succeeded(
    await runBacktest(backtestRequest({ source: EMA_CROSS, bars: 60 }), {
      ...runOptions(minuteMarket(candles)),
      onUpdate: (update) => updates.push(update),
    })
  );
  const [compiled] = updates;
  assert.deepEqual(compiled, {
    type: "compiled",
    requirements: [{ timeframe: 60, bars: 9 }],
  });
  const phases = updates.flatMap((update) =>
    update.type === "progress" ? [`${update.phase}:${update.percent}`] : []
  );
  assert.equal(phases[0], "fetch:0");
  assert.ok(phases.includes("fetch:100"));
  assert.ok(phases.indexOf("fetch:100") < phases.indexOf("simulate:0"));
  assert.equal(phases[phases.length - 1], "simulate:100");
});

test("the result survives structured clone unchanged and its lists JSON", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    NO_MAIN,
    '@on_action("grid")',
    "fn start_grid(values):",
    "    algo.grid.long(values.lower, values.upper, 10, 0)",
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    "    bot.report(Any{ema: ta.ema(3).value, price: $.current_price})",
    '    alert.info("bar")'
  );
  const result = await runResult(
    backtestRequest({
      source,
      bars: 40,
      actions: [{ code: "grid", name: "Grid", params: [] }],
      scenario: [
        {
          id: "grid",
          time_ms: T0 + 2 * MINUTE,
          kind: "action",
          code: "grid",
          values: { lower: 96, upper: 104 },
        },
      ],
    }),
    minuteMarket(minuteCandles(T0 - 5 * MINUTE, waveCloses(45)))
  );
  assert.ok(result.orders.length > 0);
  assert.ok(result.positions.length > 0);
  assert.ok(result.markers.length > 0);
  assert.ok(result.indicators.length > 0);
  assert.deepEqual(structuredClone(result), result);
  // Only the columns are typed arrays; everything else is JSON data.
  const {
    candles: _candles,
    equity: _equity,
    open_positions: _open,
    ...lists
  } = result;
  assert.deepEqual(JSON.parse(JSON.stringify(lists)), lists);
});

test("a grid started by a scenario action trades its levels", async () => {
  const source = lines(
    NO_MAIN,
    '@on_action("grid")',
    "fn start_grid(values):",
    "    algo.grid.long(values.lower, values.upper, 10, 0)"
  );
  const closes = Array.from(
    { length: 40 },
    (_, index) => 100 + 3 * Math.sin(index / 2)
  );
  const result = await runResult(
    backtestRequest({
      source,
      bars: 40,
      actions: [{ code: "grid", name: "Grid", params: [] }],
      scenario: [
        {
          id: "grid",
          time_ms: T0,
          kind: "action",
          code: "grid",
          values: { lower: 90, upper: 110 },
        },
      ],
    }),
    minuteMarket(minuteCandles(T0, closes))
  );
  const [position] = result.positions;
  assert.ok(position !== undefined);
  const [entry] = position.orders;
  assert.ok(entry !== undefined);
  assert.equal(entry.mark, "grid-1-entry");
  assert.equal(entry.note, "QuantFlow grid entry");
  assert.equal(entry.created_at, T0 + MINUTE);
  const filled = result.orders.filter((order) => order.status === "filled");
  assert.ok(filled.length >= 2, "the wave must fill grid levels");
  assert.ok(
    result.orders.every((order) => /^grid-1-\d+$/.test(order.mark ?? ""))
  );
  assert.ok(filled.some((order) => order.side === "sell" && order.reduce_only));
  assert.ok(filled.some((order) => order.side === "buy" && !order.reduce_only));
});

test("a fall past the grid window rebalances at the bar's low and re-arms the levels from the next bar", async () => {
  const source = lines(
    NO_MAIN,
    '@on_action("grid")',
    "fn start_grid(values):",
    "    algo.grid.long(values.lower, values.upper, 20, 0)"
  );
  // Bar 2 falls 100.5 → 90.5 (O-H-L-C); the levels 99…96 fill on the way
  // down, and the low (nearest level 0) is outside the window [2, 10).
  const closes = [100, 100, 91, 91, 91, 91];
  const result = await runResult(
    backtestRequest({
      source,
      bars: closes.length,
      actions: [{ code: "grid", name: "Grid", params: [] }],
      scenario: [
        {
          id: "grid",
          time_ms: T0,
          kind: "action",
          code: "grid",
          values: { lower: 90, upper: 110 },
        },
      ],
    }),
    minuteMarket(minuteCandles(T0, closes))
  );
  const [position] = result.positions;
  assert.ok(position !== undefined);
  const fills = position.orders.map((order) => [
    order.mark,
    order.order_type,
    order.price,
    order.bar_time,
  ]);
  const fall = T0 + 2 * MINUTE;
  assert.deepEqual(fills.slice(0, 6), [
    ["grid-1-entry", "market", 100, T0],
    ["grid-1-9", "limit", 99, fall],
    ["grid-1-8", "limit", 98, fall],
    ["grid-1-7", "limit", 97, fall],
    ["grid-1-6", "limit", 96, fall],
    ["grid-1-0", "market", 90.5, fall],
  ]);
  const [, level, , , , rebalance] = position.orders;
  assert.ok(level !== undefined && rebalance !== undefined);
  assert.equal(rebalance.note, "QuantFlow grid rebalance");
  // Target 20 levels − 14 levels held.
  assert.ok(
    Math.abs(rebalance.qty - 6 * level.qty) < 1e-9,
    `rebalance ${rebalance.qty}, level ${level.qty}`
  );
  // The sell at 91 placed at the low is reached by the close (91) of the
  // same bar but fills only from the next bar.
  const counter = position.orders.find((order) => order.mark === "grid-1-1");
  assert.ok(counter !== undefined);
  assert.equal(counter.bar_time, T0 + 3 * MINUTE);
});

test("bot.stop stops the handlers and cancels resting orders; positions close at the end", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    "let count = 0",
    NO_MAIN,
    '@on_action("noop")',
    "fn noop(values):",
    "    return None",
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    "    count = count + 1",
    "    bot.report(count)",
    "    if count == 1:",
    '        position.open("long", 1)',
    '        order.place("long", "buy", 1, 50, "far")',
    "    if count == 3:",
    "        bot.stop()"
  );
  const late: ScenarioEvent = {
    id: "late",
    time_ms: T0 + 6 * MINUTE,
    kind: "action",
    code: "noop",
    values: {},
  };
  const candles = minuteCandles(T0 - 2 * MINUTE, waveCloses(12));
  const result = await runResult(
    backtestRequest({
      source,
      bars: 10,
      actions: [{ code: "noop", name: "Noop", params: [] }],
      scenario: [late],
    }),
    minuteMarket(candles)
  );
  assert.deepEqual(reports(result.markers), [1, 2, 3]);
  const far = result.orders.find((order) => order.mark === "far");
  assert.ok(far !== undefined);
  assert.equal(far.status, "canceled");
  assert.equal(far.ended_at, T0 + 3 * MINUTE);
  const [position] = result.positions;
  assert.ok(position !== undefined);
  assert.equal(
    position.orders[position.orders.length - 1]?.note,
    "backtest end"
  );
  assert.equal(
    position.orders[position.orders.length - 1]?.update_at,
    T0 + 10 * MINUTE
  );
  assert.deepEqual(result.diagnostics, [
    {
      time: late.time_ms,
      last_time: late.time_ms,
      count: 1,
      kind: "scenario_skipped",
      message:
        "scenario event late (action noop) was not applied: the bot stopped before it",
    },
  ]);
});

test("an action batch stops at its first error (live apply order)", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_bar():",
    '    position.open("long", 1)',
    '    position.cancel("long")'
  );
  const result = await runResult(
    backtestRequest({ source, bars: 3 }),
    minuteMarket(minuteCandles(T0 - 2 * MINUTE, waveCloses(5)))
  );
  assert.deepEqual(result.positions, []);
  // The same error on each of the three bars is one diagnostic.
  assert.deepEqual(result.diagnostics, [
    {
      time: T0 + MINUTE,
      last_time: T0 + 3 * MINUTE,
      count: 3,
      kind: "handler_error",
      message: "on_indicator(60): position.cancel found no pending long entry",
    },
  ]);
});

/**
 * A buy limit at 95 placed at every bar close (a no-op while it rests) and
 * reports of its order updates and the position opening.
 */
const DIP_LIMIT = lines(
  "// @program(timeframe=60)",
  NO_MAIN,
  "@on_indicator(60)",
  "fn on_bar():",
  '    order.place("long", "buy", 1, 95, "dip")',
  "",
  "@on_order_update()",
  "fn on_order(order):",
  "    bot.report([order.status, order.client_order_id, order.order_type, order.filled_quantity])",
  "",
  "@on_position_opened()",
  "fn on_opened(position):",
  '    bot.report(["opened", position.quantity, position.entry_price])'
);

/** Six bars at 100 from T0; the fourth (T0 + 3m) dips to 94. */
async function dipLimitRun(): Promise<BacktestResult> {
  const closes = [100, 100, 100, 100, 100, 100, 100, 100];
  const candles = minuteCandles(T0 - 2 * MINUTE, closes);
  // The fourth simulated bar dips to 94: the buy limit at 95 fills.
  const dip = candles[5];
  assert.ok(dip !== undefined);
  candles[5] = { ...dip, low: 94 };
  return runResult(
    backtestRequest({ source: DIP_LIMIT, bars: 6 }),
    minuteMarket(candles)
  );
}

test("order updates and position events run their handlers in fill order", async () => {
  const result = await dipLimitRun();
  assert.deepEqual(reportsAt(result.markers), [
    { time: T0 + MINUTE, payload: ["new", "dip", "limit", "0"] },
    { time: T0 + 3 * MINUTE, payload: ["filled", "dip", "limit", "1"] },
    { time: T0 + 3 * MINUTE, payload: ["opened", 1, 95] },
    { time: T0 + 4 * MINUTE, payload: ["new", "dip", "limit", "0"] },
  ]);
  // The unchanged request of the second and third bar was a no-op.
  assert.deepEqual(
    result.orders.map((order) => [order.mark, order.status]),
    [
      ["dip", "filled"],
      ["dip", "new"],
    ]
  );
});

test("every record carries the bar that produced it", async () => {
  const result = await dipLimitRun();
  // Placed at the close of bar T0 (time T0 + 1m), filled inside bar T0 + 3m,
  // placed again at the close of bar T0 + 3m (time T0 + 4m, the open of the
  // next bar): the time alone does not tell the bar.
  assert.deepEqual(
    result.orders.map((order) => [
      order.placed_at,
      order.bar_time,
      order.ended_at,
      order.ended_bar_time,
    ]),
    [
      [T0 + MINUTE, T0, T0 + 3 * MINUTE, T0 + 3 * MINUTE],
      [T0 + 4 * MINUTE, T0 + 3 * MINUTE, null, null],
    ]
  );
  const [position] = result.positions;
  assert.ok(position !== undefined);
  // The end close at the last close belongs to the last bar.
  assert.equal(position.bar_time, T0 + 3 * MINUTE);
  assert.equal(position.closed_bar_time, T0 + 5 * MINUTE);
  assert.deepEqual(
    position.orders.map((fill) => [fill.update_at, fill.bar_time]),
    [
      [T0 + 3 * MINUTE, T0 + 3 * MINUTE],
      [T0 + 6 * MINUTE, T0 + 5 * MINUTE],
    ]
  );
  assert.deepEqual(
    result.markers.map((marker) => [marker.time, marker.bar_time]),
    [
      [T0 + MINUTE, T0],
      [T0 + 3 * MINUTE, T0 + 3 * MINUTE],
      [T0 + 3 * MINUTE, T0 + 3 * MINUTE],
      [T0 + 4 * MINUTE, T0 + 3 * MINUTE],
    ]
  );
});

test("the result holds the simulated bars and the account at each bar close", async () => {
  const result = await dipLimitRun();
  const bars = Array.from({ length: 6 }, (_, index) => T0 + index * MINUTE);
  assert.deepEqual(Array.from(result.candles.timestamp), bars);
  assert.deepEqual(
    Array.from(result.candles.low),
    [99.5, 99.5, 99.5, 94, 99.5, 99.5]
  );
  assert.deepEqual(Array.from(result.candles.qty_buy), [6, 6, 6, 6, 6, 6]);
  // The long position is open from the close of the dip bar on; the end
  // close comes after the last bar close.
  const entryFee = 95 * 0.0002;
  const long = result.open_positions.long;
  assert.deepEqual(Array.from(long.total_profit), [NaN, NaN, NaN, 0, 0, 0]);
  assert.deepEqual(Array.from(long.fee), [
    NaN,
    NaN,
    NaN,
    entryFee,
    entryFee,
    entryFee,
  ]);
  assert.deepEqual(Array.from(long.open_notional), [NaN, NaN, NaN, 95, 95, 95]);
  assert.deepEqual(Array.from(long.max_notional), [
    NaN,
    NaN,
    NaN,
    100,
    100,
    100,
  ]);
  assert.ok(Array.from(result.open_positions.short.fee).every(Number.isNaN));
  // Net PnL at the closes: 1 × (100 − 95) − the entry fee.
  assert.deepEqual(Array.from(result.equity.pnl), [
    0,
    0,
    0,
    5 - entryFee,
    5 - entryFee,
    5 - entryFee,
  ]);
  assert.deepEqual(Array.from(result.equity.profit), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(result.equity.volume), [0, 0, 0, 95, 95, 95]);
  // The summary holds the end close as well.
  assert.equal(result.summary.profit, 5);
});

test("a stop-loss closes the position by the gap rule", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    "let opened = False",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_bar():",
    "    if not opened:",
    "        opened = True",
    '        position.open("long", 1)',
    '        position.set_stop_loss_prc("long", 2)'
  );
  const closes = [100, 100, 100, 100, 99, 97, 96, 96];
  const result = await runResult(
    backtestRequest({ source, bars: 6 }),
    minuteMarket(minuteCandles(T0 - 2 * MINUTE, closes))
  );
  const [position] = result.positions;
  assert.ok(position !== undefined);
  assert.equal(result.positions.length, 1);
  const exit = position.orders[1];
  assert.ok(exit !== undefined);
  assert.equal(exit.note, "stop loss");
  assert.equal(exit.stop_price, 98);
  // The bar from 99 to 97 reaches 98 on its way down: filled at 98.
  assert.equal(exit.price, 98);
  assert.equal(exit.update_at, T0 + 3 * MINUTE);
});

test("an open below the symbol minimum is skipped with a diagnostic", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_bar():",
    '    position.open("long", 0.0004)'
  );
  const result = await runResult(
    backtestRequest({ source, bars: 1 }),
    minuteMarket(minuteCandles(T0 - 2 * MINUTE, waveCloses(3)))
  );
  assert.deepEqual(result.positions, []);
  assert.deepEqual(result.diagnostics, [
    {
      time: T0 + MINUTE,
      last_time: T0 + MINUTE,
      count: 1,
      kind: "skipped_open",
      message:
        "position.open long skipped: quantity 0 is below the symbol minimum 0.001",
    },
  ]);
});

test("startup main runs once at the start with the first open as price", async () => {
  const source = lines(
    "fn main():",
    "    bot.report([$.current_price, datetime.now()])",
    '    position.open("long", 1)'
  );
  const candles = minuteCandles(T0, [100, 101, 102]);
  const first = candles[0];
  assert.ok(first !== undefined);
  candles[0] = { ...first, open: 99.5 };
  const result = await runResult(
    backtestRequest({ source, bars: 3 }),
    minuteMarket(candles)
  );
  assert.deepEqual(reportsAt(result.markers), [
    { time: T0, payload: [99.5, T0] },
  ]);
  assert.equal(result.positions[0]?.orders[0]?.price, 99.5);
  assert.equal(result.positions[0]?.orders[0]?.created_at, T0);
});

test("without @on_signal a scenario signal is not evaluated: scenario_skipped, no marker", async () => {
  const source = lines(
    "let starts = 0",
    "fn main():",
    "    starts = starts + 1",
    "    bot.report(starts)"
  );
  const result = await runResult(
    backtestRequest({
      source,
      bars: 10,
      scenario: [
        {
          id: "go",
          time_ms: T0 + 3 * MINUTE,
          kind: "signal",
          code: "go_long",
          direction: "long",
          values: { size: 2 },
        },
      ],
    }),
    minuteMarket(minuteCandles(T0, waveCloses(10)))
  );
  assert.deepEqual(reportsAt(result.markers), [{ time: T0, payload: 1 }]);
  assert.deepEqual(scenarioMarkers(result.markers), []);
  // The start signal's rule; running the missing handler would be a
  // handler_error diagnostic instead.
  assert.deepEqual(result.diagnostics, [
    {
      time: T0 + 3 * MINUTE,
      last_time: T0 + 3 * MINUTE,
      count: 1,
      kind: "scenario_skipped",
      message:
        "scenario event go (signal go_long) was not applied: the bot program does not define an @on_signal handler",
    },
  ]);
});

test("without @on_signal each scenario signal has one scenario_skipped and no marker; actions still apply", async () => {
  const source = lines(
    NO_MAIN,
    '@on_action("note")',
    "fn on_note(values):",
    '    bot.report(["action", datetime.now()])'
  );
  const signal = (id: string, minutes: number): ScenarioEvent => ({
    id,
    time_ms: T0 + minutes * MINUTE,
    kind: "signal",
    code: "go",
    direction: "both",
    values: {},
  });
  const result = await runResult(
    backtestRequest({
      source,
      bars: 10,
      actions: [{ code: "note", name: "Note", params: [] }],
      scenario: [
        signal("first", 2),
        signal("second", 4),
        {
          id: "note",
          time_ms: T0 + 4 * MINUTE,
          kind: "action",
          code: "note",
          values: {},
        },
        signal("third", 4),
      ],
    }),
    minuteMarket(minuteCandles(T0, waveCloses(10)))
  );
  assert.deepEqual(
    scenarioMarkers(result.markers).map(([id, time]) => [id, time]),
    [["note", T0 + 4 * MINUTE]]
  );
  assert.deepEqual(reportsAt(result.markers), [
    { time: T0 + 4 * MINUTE, payload: ["action", T0 + 4 * MINUTE] },
  ]);
  const skipped = (id: string, minutes: number) => ({
    time: T0 + minutes * MINUTE,
    last_time: T0 + minutes * MINUTE,
    count: 1,
    kind: "scenario_skipped",
    message: `scenario event ${id} (signal go) was not applied: the bot program does not define an @on_signal handler`,
  });
  assert.deepEqual(result.diagnostics, [
    skipped("first", 2),
    skipped("second", 4),
    skipped("third", 4),
  ]);
});

test("scenario checks, skipped events and not-modelled handlers are reported", async () => {
  const market = minuteMarket(minuteCandles(T0, waveCloses(5)));
  assert.deepEqual(
    await runBacktest(
      backtestRequest({
        source: NO_MAIN,
        scenario: [
          {
            id: "x",
            time_ms: T0,
            kind: "action",
            code: "unknown",
            values: {},
          },
        ],
      }),
      runOptions(market)
    ),
    {
      ok: false,
      error: {
        kind: "invalid_request",
        message:
          "scenario event 1: bot action code `unknown` is not configured",
      },
    }
  );
  const source = lines(
    NO_MAIN,
    "@on_market_decision()",
    "fn on_decision():",
    "    return None"
  );
  const result = await runResult(
    backtestRequest({
      source,
      bars: 5,
      scenario: [
        {
          id: "after",
          time_ms: T0 + 6 * MINUTE,
          kind: "signal",
          code: "late",
          direction: "both",
          values: {},
        },
      ],
    }),
    market
  );
  assert.deepEqual(
    result.diagnostics.map((diagnostic) => diagnostic.kind),
    ["not_modelled", "scenario_skipped"]
  );
  assert.equal(result.diagnostics[0]?.time, null);
  assert.equal(
    result.diagnostics[1]?.message,
    "scenario event after (signal late) was not applied: no bar of the range closes at or after its time"
  );
});

test("request and fetch problems end the run with a typed error", async () => {
  const market = minuteMarket(minuteCandles(T0, waveCloses(5)));
  const badSymbol = backtestRequest({ source: NO_MAIN, qtyStepSize: "0" });
  assert.deepEqual(await runBacktest(badSymbol, runOptions(market)), {
    ok: false,
    error: {
      kind: "invalid_request",
      message: "quantity step size must be positive",
    },
  });
  assert.deepEqual(
    await runBacktest(
      backtestRequest({ source: NO_MAIN, leverage: 1.5 }),
      runOptions(market)
    ),
    {
      ok: false,
      error: {
        kind: "invalid_request",
        message: "the bot leverage must be a positive whole number",
      },
    }
  );
  const missing = await runBacktest(
    backtestRequest({ source: NO_MAIN }),
    runOptions(new FakeMarket(new Map(), 404))
  );
  assert.equal(missing.ok, false);
  assert.ok(!missing.ok && missing.error.kind === "fetch");
  assert.ok(
    !missing.ok &&
      missing.error.kind === "fetch" &&
      missing.error.status === 404
  );
});

test("an empty range still produces a result", async () => {
  const result = await runResult(
    backtestRequest({ source: NO_MAIN, bars: 5 }),
    minuteMarket([])
  );
  const positions: BacktestPosition[] = [];
  assert.deepEqual(result.positions, positions);
  assert.deepEqual(result.pnl, []);
  assert.ok(
    result.diagnostics.some(
      (diagnostic) =>
        diagnostic.message === "the range has no candles to simulate"
    )
  );
});

test("a handler loop of order events is cut at the depth limit", async () => {
  const source = lines(
    "// @program(timeframe=60)",
    "let started = False",
    NO_MAIN,
    "@on_indicator(60)",
    "fn on_bar():",
    "    if not started:",
    "        started = True",
    '        order.place("long", "buy", 1, 50, "loop")',
    "",
    "@on_order_update()",
    "fn on_order(order):",
    '    if order.status == "new":',
    '        order.cancel("loop")',
    '    if order.status == "canceled":',
    '        order.place("long", "buy", 1, 50, "loop")'
  );
  const result = await runResult(
    backtestRequest({ source, bars: 3 }),
    minuteMarket(minuteCandles(T0 - 2 * MINUTE, waveCloses(5)))
  );
  // Depths 0, 2, …, 128 place an order and the next level cancels it; the
  // cancel event at depth 129 is cut.
  assert.equal(result.orders.length, 65);
  assert.ok(result.orders.every((order) => order.status === "canceled"));
  assert.deepEqual(result.diagnostics, [
    {
      time: null,
      last_time: null,
      count: 1,
      kind: "handler_error",
      message:
        "1 events were not dispatched: a chain of handler-caused events went deeper than 128 levels",
    },
  ]);
});

// --- Simulation run: start signal, history and forecast ----------------------

const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** B: the end of the real history, mid-hour; T0 = B − 1m is the newest closed bar. */
const B = T0 + 10 * HOUR + 30 * MINUTE;
const LAST_CLOSED = B - MINUTE;
const START_SIGNAL: BacktestStartSignal = {
  code: "go",
  direction: "long",
  values: { size: 1, lower: 90, upper: 110 },
};

/** Real 1m bars of `[start, end)`: a wave around 100. */
function realMinutes(start: number, end: number): Candle[] {
  return minuteCandles(start, waveCloses((end - start) / MINUTE));
}

/**
 * A market with 1m, 5m and 1h bars from 8 h before B to 2 h after it. The
 * higher-timeframe series include the bars still forming at B (built from
 * the later 1m bars), which a run must never trade as closed.
 */
function simMarket(minutes = realMinutes(B - 8 * HOUR, B + 2 * HOUR)): {
  readonly market: FakeMarket;
  readonly minutes: Candle[];
} {
  return {
    minutes,
    market: new FakeMarket(
      new Map([
        [60, minutes],
        [300, aggregate(minutes, FIVE_MINUTES)],
        [3600, aggregate(minutes, HOUR)],
      ])
    ),
  };
}

function closeAt(candles: readonly Candle[], time: number): number {
  const candle = candles.find((item) => item.timestamp === time);
  assert.ok(candle !== undefined, `no bar at ${time}`);
  return candle.close;
}

function simForecast(
  minutes: readonly Candle[],
  anchors: BacktestForecastSpec["anchors"]
): BacktestForecastSpec {
  return {
    origin: { time: LAST_CLOSED, price: closeAt(minutes, LAST_CLOSED) },
    anchors,
    volatilityScale: 2,
    swings: 0,
    swingSize: 25,
  };
}

function lastAnchorEnd(forecast: BacktestForecastSpec): number {
  const last = forecast.anchors[forecast.anchors.length - 1];
  assert.ok(last !== undefined);
  return last.time + MINUTE;
}

function urlQuery(url: string): {
  timeframe: number;
  start: number;
  end: number;
} {
  const query = new URL(url).searchParams;
  return {
    timeframe: Number(query.get("timeframe")),
    start: Number(query.get("time_start")),
    end: Number(query.get("time_end")),
  };
}

function scenarioMarkers(
  markers: readonly BacktestMarker[]
): [string, number, number][] {
  return markers.flatMap((marker) =>
    marker.kind === "scenario"
      ? [[marker.event.id, marker.time, marker.price]]
      : []
  );
}

type FillTotals = { profit: number; fee: number; volume: number };

/** Totals of the listed fills whose bar is before (`before`) or at/after B. */
function fillTotals(
  positions: readonly BacktestPosition[],
  part: "before" | "after"
): FillTotals {
  const totals: FillTotals = { profit: 0, fee: 0, volume: 0 };
  for (const position of positions) {
    for (const order of position.orders) {
      if (part === "before" ? order.bar_time >= B : order.bar_time < B) {
        continue;
      }
      totals.profit += order.realized_pnl ?? 0;
      totals.fee += order.fee ?? 0;
      totals.volume += order.amount;
    }
  }
  return totals;
}

const START_PROGRAM = lines(
  "// @program(timeframe=60)",
  "let state = 0",
  "let seen = False",
  "fn main():",
  "    state = 1",
  '    bot.report(["main", state, $.current_price, datetime.now()])',
  "",
  "@on_signal()",
  "fn on_signal(signal):",
  "    state = state + 10",
  "    bot.report([signal.code, state, signal.price, datetime.now()])",
  "    position.open(signal.direction, signal.values.size)",
  "",
  '@on_action("note")',
  "fn on_note(values):",
  '    bot.report(["action", state, datetime.now()])',
  "",
  "@on_indicator(60)",
  "fn on_bar():",
  "    if not seen:",
  "        seen = True",
  '        bot.report(["bar", state, datetime.now()])'
);

test("start step: main() once, then the start signal's @on_signal at the same time and price, before bar 1 and any scenario event", async () => {
  const start = B - 30 * MINUTE;
  const { market, minutes } = simMarket();
  const firstOpen = minutes.find((candle) => candle.timestamp === start)?.open;
  assert.ok(firstOpen !== undefined);
  const result = await runResult(
    backtestRequest({
      source: START_PROGRAM,
      range: { start, end: B },
      actions: [{ code: "note", name: "Note", params: [] }],
      scenario: [
        {
          id: "note",
          time_ms: start,
          kind: "action",
          code: "note",
          values: {},
        },
      ],
      startSignal: START_SIGNAL,
    }),
    market
  );
  assert.deepEqual(reportsAt(result.markers), [
    { time: start, payload: ["main", 1, firstOpen, start] },
    { time: start, payload: ["go", 11, firstOpen, start] },
    { time: start + MINUTE, payload: ["bar", 11, start + MINUTE] },
    { time: start + MINUTE, payload: ["action", 11, start + MINUTE] },
  ]);
  // The start marker sits at (S, open of bar 1); the scenario event at the
  // close of bar 1.
  assert.deepEqual(scenarioMarkers(result.markers), [
    ["start", start, firstOpen],
    ["note", start + MINUTE, closeAt(minutes, start)],
  ]);
  const startMarker = result.markers.find(
    (marker) => marker.kind === "scenario" && marker.event.id === "start"
  );
  assert.ok(startMarker !== undefined && startMarker.kind === "scenario");
  assert.deepEqual(startMarker.event, {
    id: "start",
    time_ms: start,
    kind: "signal",
    code: "go",
    direction: "long",
    values: START_SIGNAL.values,
  });
  assert.equal(startMarker.bar_time, start);
  // The signal's open fills at the first open, at S.
  const [position] = result.positions;
  assert.ok(position !== undefined);
  assert.equal(position.orders[0]?.price, firstOpen);
  assert.equal(position.orders[0]?.created_at, start);
  assert.deepEqual(result.diagnostics, []);

  // `startSignal: null` runs as before: main() only.
  const plain = await runResult(
    backtestRequest({ source: START_PROGRAM, range: { start, end: B } }),
    market
  );
  assert.deepEqual(reportsAt(plain.markers), [
    { time: start, payload: ["main", 1, firstOpen, start] },
    { time: start + MINUTE, payload: ["bar", 1, start + MINUTE] },
  ]);
  assert.deepEqual(plain.positions, []);
});

test("a range start off the bar grid: main() and the start signal run at the first bar's open time", async () => {
  // 5m bars; the range starts 2 minutes before the first 5m bar it holds.
  const firstBar = B - 30 * MINUTE;
  const start = firstBar - 2 * MINUTE;
  const { market, minutes } = simMarket();
  const firstOpen = minutes.find(
    (candle) => candle.timestamp === firstBar
  )?.open;
  assert.ok(firstOpen !== undefined);
  const source = lines(
    "fn main():",
    '    bot.report(["main", $.current_price, datetime.now()])',
    "",
    "@on_signal()",
    "fn on_signal(signal):",
    "    bot.report([signal.code, signal.price, datetime.now()])",
    "    position.open(signal.direction, signal.values.size)"
  );
  const result = await runResult(
    backtestRequest({
      source,
      quality: "candle_5m",
      range: { start, end: B },
      startSignal: START_SIGNAL,
    }),
    market
  );
  assert.deepEqual(reportsAt(result.markers), [
    { time: firstBar, payload: ["main", firstOpen, firstBar] },
    { time: firstBar, payload: ["go", firstOpen, firstBar] },
  ]);
  assert.deepEqual(scenarioMarkers(result.markers), [
    ["start", firstBar, firstOpen],
  ]);
  const startMarker = result.markers.find(
    (marker) => marker.kind === "scenario" && marker.event.id === "start"
  );
  assert.ok(startMarker !== undefined && startMarker.kind === "scenario");
  assert.equal(startMarker.event.time_ms, firstBar);
  const [position] = result.positions;
  assert.ok(position !== undefined);
  assert.equal(position.orders[0]?.price, firstOpen);
  assert.equal(position.orders[0]?.created_at, firstBar);
  assert.deepEqual(result.diagnostics, []);
});

test("a range start off the bar grid: the TA warm-up holds every bar closed by the first bar's open", async () => {
  // 5m bars; the range starts 2 minutes before the first 5m bar it holds,
  // which opens on the hour.
  const firstBar = B - 30 * MINUTE;
  const start = firstBar - 2 * MINUTE;
  const { market } = simMarket();
  const source = lines(
    "fn main():",
    '    bot.report(["main", ta.secure(300, ta.candle()).time, ta.secure(3600, ta.candle()).time])',
    "",
    "@on_signal()",
    "fn on_signal(signal):",
    "    bot.report([signal.code, ta.secure(300, ta.candle()).time, ta.secure(3600, ta.candle()).time])",
    "",
    "@on_indicator(3600)",
    "fn on_hour():",
    '    bot.report(["hour", ta.secure(3600, ta.candle()).time])'
  );
  const result = await runResult(
    backtestRequest({
      source,
      quality: "candle_5m",
      range: { start, end: B },
      startSignal: START_SIGNAL,
    }),
    market
  );
  // main() and the start signal see the 5m bar and the 1h bar that close at
  // the first bar's open; the 1h bar is warm-up, so no @on_indicator(3600)
  // runs for it at the first bar's close.
  assert.deepEqual(reportsAt(result.markers), [
    {
      time: firstBar,
      payload: ["main", firstBar - FIVE_MINUTES, firstBar - HOUR],
    },
    {
      time: firstBar,
      payload: ["go", firstBar - FIVE_MINUTES, firstBar - HOUR],
    },
  ]);
  assert.deepEqual(result.diagnostics, []);
});

test("a start signal for a program without @on_signal is scenario_skipped", async () => {
  const start = B - 10 * MINUTE;
  const { market } = simMarket();
  const result = await runResult(
    backtestRequest({
      source: lines("fn main():", '    bot.report("main")'),
      range: { start, end: B },
      startSignal: START_SIGNAL,
    }),
    market
  );
  assert.deepEqual(reportsAt(result.markers), [
    { time: start, payload: "main" },
  ]);
  assert.deepEqual(scenarioMarkers(result.markers), []);
  assert.deepEqual(result.diagnostics, [
    {
      time: start,
      last_time: start,
      count: 1,
      kind: "scenario_skipped",
      message:
        "scenario event start (signal go) was not applied: the bot program does not define an @on_signal handler",
    },
  ]);
  // A scenario event may not take the start signal's id.
  assert.deepEqual(
    await runBacktest(
      backtestRequest({
        source: START_PROGRAM,
        range: { start, end: B },
        scenario: [
          {
            id: "start",
            time_ms: start,
            kind: "signal",
            code: "x",
            direction: "both",
            values: {},
          },
        ],
        startSignal: START_SIGNAL,
      }),
      runOptions(market)
    ),
    {
      ok: false,
      error: {
        kind: "invalid_request",
        message: "scenario event 1 uses the id `start` of the start signal",
      },
    }
  );
});

const MAIN_FILL_PROGRAM = lines(
  "fn main():",
  '    bot.report(["main"])',
  '    position.open("long", 1)',
  "",
  "@on_signal()",
  "fn on_signal(signal):",
  '    bot.report(["signal"])',
  "    position.open(signal.direction, 2)",
  "",
  "@on_order_update()",
  "fn on_order(order):",
  '    bot.report(["order", order.status, order.filled_quantity])',
  "",
  "@on_position_opened()",
  "fn on_opened(position):",
  '    bot.report(["opened", position.quantity])'
);

test("the events of main()'s fills run after the start signal's @on_signal, in fill order", async () => {
  const start = B - 10 * MINUTE;
  const { market } = simMarket();
  const result = await runResult(
    backtestRequest({
      source: MAIN_FILL_PROGRAM,
      range: { start, end: B },
      startSignal: START_SIGNAL,
    }),
    market
  );
  // Live queues main()'s order and position updates behind the start signal.
  assert.deepEqual(reportsAt(result.markers), [
    { time: start, payload: ["main"] },
    { time: start, payload: ["signal"] },
    { time: start, payload: ["order", "filled", "1"] },
    { time: start, payload: ["opened", 1] },
    { time: start, payload: ["order", "filled", "2"] },
  ]);

  // Without a start signal main()'s events run right after it, before bar 1.
  const plain = await runResult(
    backtestRequest({ source: MAIN_FILL_PROGRAM, range: { start, end: B } }),
    market
  );
  assert.deepEqual(reportsAt(plain.markers), [
    { time: start, payload: ["main"] },
    { time: start, payload: ["order", "filled", "1"] },
    { time: start, payload: ["opened", 1] },
  ]);
});

const HISTORY_PROGRAM = lines(
  "// @program(timeframe=60)",
  "fn main():",
  "    bot.report([ta.candle().time, ta.secure(300, ta.candle()).time])",
  '    position.open("long", 1)',
  "",
  "@on_indicator(300)",
  "fn on_five():",
  "    bot.report([ta.secure(300, ta.candle()).time])"
);

test("history only: fetches end at B, no bar before S is traded, positions close at P0", async () => {
  // The history ends (B, the range end) 2 minutes into a 5m bar, which is
  // still forming there.
  const end = B + 2 * MINUTE;
  const start = end - 60 * MINUTE;
  const { market, minutes } = simMarket();
  const result = await runResult(
    backtestRequest({ source: HISTORY_PROGRAM, range: { start, end } }),
    market
  );
  // Every request ends at B (the range end); nothing after it is fetched.
  assert.ok(market.urls.length >= 2);
  for (const url of market.urls) {
    assert.equal(urlQuery(url).end, end);
  }
  // The simulated bars are those of [S, B).
  assert.equal(result.candles.timestamp[0], start);
  assert.equal(
    result.candles.timestamp[result.candles.timestamp.length - 1],
    end - MINUTE
  );
  // The TA window at S: the last bars closed by S.
  const reports = reportsAt(result.markers);
  assert.deepEqual(reports[0], {
    time: start,
    payload: [start - MINUTE, start - 2 * MINUTE - FIVE_MINUTES],
  });
  // The 5m bar still forming at B is never traded as closed.
  const fives = reports.slice(1).map((report) => numberAt(report.payload, 0));
  assert.ok(fives.length > 0);
  for (const [index, report] of reports.slice(1).entries()) {
    const time = fives[index];
    assert.ok(time !== undefined);
    assert.equal(report.time, time + FIVE_MINUTES);
    assert.ok(time + FIVE_MINUTES <= end);
  }
  assert.equal(fives[fives.length - 1], end - 2 * MINUTE - FIVE_MINUTES);
  // The open position closes at P0, the close of the last real bar.
  const [position] = result.positions;
  assert.ok(position !== undefined);
  const exit = position.orders[position.orders.length - 1];
  assert.ok(exit !== undefined);
  assert.equal(exit.note, "backtest end");
  assert.equal(exit.price, closeAt(minutes, end - MINUTE));
  assert.equal(exit.created_at, end);
  assert.equal(result.forecast_boundary, null);
});

const ROLL_PROGRAM = lines(
  "// @program(timeframe=60)",
  "let count = 0",
  "fn main():",
  '    position.open("long", 1)',
  "",
  "@on_indicator(60)",
  "fn on_bar():",
  "    count = count + 1",
  "    if count == 20:",
  '        position.close("long", "roll")',
  '        position.open("long", 2)',
  "    if count == 75:",
  '        position.close("long", "turn")',
  '        position.open("short", 1)'
);

test("history and forecast: real bars before B, generated bars from B, one run across T0", async () => {
  const start = B - 60 * MINUTE;
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [
    { time: B + 29 * MINUTE, price: 108 },
    { time: B + 59 * MINUTE, price: 96 },
  ]);
  const end = lastAnchorEnd(forecast);
  const result = await runResult(
    backtestRequest({
      source: ROLL_PROGRAM,
      range: { start, end },
      forecast,
    }),
    market
  );
  // Nothing at or after B is fetched.
  for (const url of market.urls) {
    assert.equal(urlQuery(url).end, B);
  }
  // Bars before B are the fetched ones, bars from B the generator's.
  const generated = generateForecast({
    ...forecast,
    history: minutes.filter((candle) => candle.timestamp < B),
  });
  assert.ok(generated.ok);
  const expected = [
    ...minutes.filter(
      (candle) => candle.timestamp >= start && candle.timestamp < B
    ),
    ...generated.candles,
  ];
  assert.deepEqual(
    Array.from(result.candles.timestamp),
    expected.map((c) => c.timestamp)
  );
  assert.deepEqual(
    Array.from(result.candles.close),
    expected.map((c) => c.close)
  );
  assert.deepEqual(
    Array.from(result.candles.open),
    expected.map((c) => c.open)
  );

  // The second long opens in the history and stays open across T0; nothing
  // closes at T0. The short opened in the forecast closes at the last close.
  assert.deepEqual(
    result.positions.map((position) => [
      position.side,
      position.orders.map((order) => [order.created_at, order.note]),
    ]),
    [
      [
        "long",
        [
          [start, null],
          [start + 20 * MINUTE, "roll"],
        ],
      ],
      [
        "long",
        [
          [start + 20 * MINUTE, null],
          [start + 75 * MINUTE, "turn"],
        ],
      ],
      [
        "short",
        [
          [start + 75 * MINUTE, null],
          [end, "backtest end"],
        ],
      ],
    ]
  );
  const last = result.positions[2]?.orders[1];
  assert.equal(
    last?.price,
    generated.candles[generated.candles.length - 1]?.close
  );

  // The boundary: the totals of the fills before B; history plus forecast
  // is the summary; the long open at T0 valued at P0.
  const boundary = result.forecast_boundary;
  assert.ok(boundary !== null);
  assert.equal(boundary.time, B);
  const before = fillTotals(result.positions, "before");
  const after = fillTotals(result.positions, "after");
  near(boundary.history.profit, before.profit);
  near(boundary.history.fee, before.fee);
  near(boundary.history.volume, before.volume);
  near(boundary.history.profit + after.profit, result.summary.profit);
  near(boundary.history.fee + after.fee, result.summary.fee);
  near(boundary.history.volume + after.volume, result.summary.volume);
  const entry = result.positions[1]?.orders[0];
  assert.ok(entry !== undefined);
  assert.equal(boundary.open_positions.length, 1);
  const open = boundary.open_positions[0];
  assert.ok(open !== undefined);
  assert.equal(open.side, "long");
  assert.equal(open.qty, 2);
  assert.equal(open.entry_price, entry.price);
  near(open.unrealized_pnl, (forecast.origin.price - entry.price) * 2);
});

test("the actions at the close of the bar at T0 count in the history part", async () => {
  const start = B - 10 * MINUTE;
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [
    { time: B + 19 * MINUTE, price: 104 },
  ]);
  const result = await runResult(
    backtestRequest({
      source: lines(
        "// @program(timeframe=60)",
        "let count = 0",
        NO_MAIN,
        "@on_indicator(60)",
        "fn on_bar():",
        "    count = count + 1",
        "    if count == 10:",
        '        position.open("long", 1)'
      ),
      range: { start, end: lastAnchorEnd(forecast) },
      forecast,
    }),
    market
  );
  // The open at the close of the bar at T0: at time B and P0, on bar T0.
  const entry = result.positions[0]?.orders[0];
  assert.ok(entry !== undefined);
  assert.equal(entry.bar_time, LAST_CLOSED);
  assert.equal(entry.created_at, B);
  assert.equal(entry.price, forecast.origin.price);
  const boundary = result.forecast_boundary;
  assert.ok(boundary !== null);
  assert.ok(entry.amount > 0);
  near(boundary.history.fee, entry.fee ?? 0);
  near(boundary.history.volume, entry.amount);
  assert.deepEqual(
    boundary.open_positions.map((open) => [
      open.side,
      open.qty,
      open.entry_price,
    ]),
    [["long", 1, forecast.origin.price]]
  );
  // History plus forecast is the summary.
  const after = fillTotals(result.positions, "after");
  near(boundary.history.fee + after.fee, result.summary.fee);
  near(boundary.history.volume + after.volume, result.summary.volume);
});

test("a forecast needs the history to end with the bar at T0", async () => {
  const { minutes } = simMarket();
  const forecast = simForecast(minutes, [{ time: B + 9 * MINUTE, price: 101 }]);
  const lagging = new FakeMarket(
    new Map([[60, minutes.filter((candle) => candle.timestamp < LAST_CLOSED)]])
  );
  const outcome = await runBacktest(
    backtestRequest({
      source: NO_MAIN,
      range: { start: B - 30 * MINUTE, end: lastAnchorEnd(forecast) },
      forecast,
    }),
    runOptions(lagging)
  );
  assert.ok(!outcome.ok);
  assert.equal(outcome.error.kind, "forecast");
  assert.ok(
    outcome.error.kind === "forecast" &&
      outcome.error.reason === "origin_missing"
  );
});

test("S = B runs the forecast only; a short history still fetches the generator's window", async () => {
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [
    { time: B + 19 * MINUTE, price: 104 },
  ]);
  const end = lastAnchorEnd(forecast);
  const onlyForecast = await runResult(
    backtestRequest({
      source: lines(
        "fn main():",
        "    bot.report([$.current_price, datetime.now()])",
        '    position.open("long", 1)'
      ),
      range: { start: B, end },
      forecast,
    }),
    market
  );
  assert.equal(onlyForecast.candles.timestamp[0], B);
  assert.equal(onlyForecast.candles.timestamp.length, 20);
  // main() runs at B with P0, the first open of the forecast.
  assert.deepEqual(reportsAt(onlyForecast.markers), [
    { time: B, payload: [forecast.origin.price, B] },
  ]);
  assert.deepEqual(onlyForecast.forecast_boundary, {
    time: B,
    history: { profit: 0, fee: 0, volume: 0 },
    open_positions: [],
  });
  // The 1m fetch starts 100 bars before B, for the generator.
  const minuteStarts = market.urls
    .map(urlQuery)
    .filter((query) => query.timeframe === 60)
    .map((query) => query.start);
  assert.deepEqual(minuteStarts, [B - 100 * MINUTE]);

  // Ten history bars: the window is still fetched; bars before S are not traded.
  const { market: shortMarket } = simMarket(minutes);
  const short = await runResult(
    backtestRequest({
      source: NO_MAIN,
      range: { start: B - 10 * MINUTE, end },
      forecast,
    }),
    shortMarket
  );
  assert.equal(urlQuery(shortMarket.urls[0] ?? "").start, B - 100 * MINUTE);
  assert.equal(short.candles.timestamp[0], B - 10 * MINUTE);
  assert.equal(short.candles.timestamp.length, 30);
});

test("30 days of 1m are 9 windows of at most 5 000 bars, oldest first", async () => {
  const start = B - 30 * DAY;
  const market = minuteMarket(realMinutes(start, B));
  const result = await runResult(
    backtestRequest({ source: NO_MAIN, range: { start, end: B } }),
    market
  );
  const windows = market.urls.map(urlQuery);
  assert.equal(windows.length, 9);
  assert.equal(windows[0]?.start, start);
  assert.equal(windows[windows.length - 1]?.end, B);
  for (const [index, window] of windows.entries()) {
    assert.ok((window.end - window.start) / MINUTE <= 5000);
    const previous = windows[index - 1];
    if (previous !== undefined) {
      assert.equal(window.start, previous.end);
    }
  }
  assert.equal(result.candles.timestamp.length, 30 * 1440);
});

test("the last fetch is reused for the same symbol, S, B and requirements", async () => {
  const { market, minutes } = simMarket();
  const cache = new KlineFetchCache();
  const start = B - 120 * MINUTE;
  const forecast = simForecast(minutes, [
    { time: B + 29 * MINUTE, price: 108 },
    { time: B + 59 * MINUTE, price: 96 },
  ]);
  const run = async (parts: Partial<RequestParts>): Promise<BacktestResult> =>
    succeeded(
      await runBacktest(
        backtestRequest({
          source: HISTORY_PROGRAM,
          range: { start, end: lastAnchorEnd(parts.forecast ?? forecast) },
          forecast,
          ...parts,
        }),
        runOptions(market, { klineCache: cache })
      )
    );
  const first = await run({});
  const fetches = market.urls.length;
  assert.ok(fetches >= 2);
  // A forecast field, path or form change fetches nothing.
  const reseeded = await run({ forecast: { ...forecast, volatilityScale: 4 } });
  const moved = forecast.anchors.map((anchor, index) =>
    index === 0 ? { ...anchor, price: 104 } : anchor
  );
  await run({ forecast: { ...forecast, anchors: moved } });
  await run({ margin: 500, startSignal: START_SIGNAL });
  assert.equal(market.urls.length, fetches);
  assert.notDeepEqual(
    Array.from(reseeded.candles.close),
    Array.from(first.candles.close)
  );
  // A new S fetches again.
  await run({
    range: { start: start - 60 * MINUTE, end: lastAnchorEnd(forecast) },
  });
  assert.equal(market.urls.length, 2 * fetches);
});

test("a simulation without a path fetches what the same run with a path needs", async () => {
  const { market, minutes } = simMarket();
  const cache = new KlineFetchCache();
  // S lies within the generator's 100 bars before B.
  const start = B - 20 * MINUTE;
  const forecast = simForecast(minutes, [
    { time: B + 29 * MINUTE, price: 104 },
  ]);
  const run = async (
    end: number,
    path: BacktestForecastSpec | null
  ): Promise<BacktestResult> =>
    succeeded(
      await runBacktest(
        backtestRequest({
          source: HISTORY_PROGRAM,
          range: { start, end },
          startSignal: START_SIGNAL,
          forecast: path,
        }),
        runOptions(market, { klineCache: cache })
      )
    );
  const history = await run(B, null);
  const fetches = market.urls.length;
  assert.ok(fetches >= 2);
  // The 1m fetch reaches back for the generator, but no bar before S is
  // traded.
  assert.deepEqual(
    market.urls
      .map(urlQuery)
      .filter((query) => query.timeframe === 60)
      .map((query) => [query.start, query.end]),
    [[B - 100 * MINUTE, B]]
  );
  assert.equal(history.candles.timestamp[0], start);
  assert.equal(history.forecast_boundary, null);
  // Drawing a path fetches nothing; clearing it again neither.
  const withPath = await run(lastAnchorEnd(forecast), forecast);
  await run(B, null);
  assert.equal(market.urls.length, fetches);
  assert.notEqual(withPath.forecast_boundary, null);

  // A run without a start signal fetches only its own ranges.
  const { market: plainMarket } = simMarket(minutes);
  await runResult(
    backtestRequest({ source: HISTORY_PROGRAM, range: { start, end: B } }),
    plainMarket
  );
  const plainMinutes = plainMarket.urls
    .map(urlQuery)
    .filter((query) => query.timeframe === 60);
  assert.ok(plainMinutes.every((query) => query.start > B - 100 * MINUTE));
});

test("a 429 reports the rate_limited phase before each wait", async () => {
  const { market } = simMarket();
  const events: string[] = [];
  let limited = 2;
  const fetch: KlineFetch = (url, init) => {
    if (limited > 0) {
      limited -= 1;
      return Promise.resolve(jsonResponse(429, {}));
    }
    return market.fetch(url, init);
  };
  const result = await runBacktest(
    backtestRequest({
      source: NO_MAIN,
      range: { start: B - 10 * MINUTE, end: B },
    }),
    runOptions(market, {
      fetch,
      wait: (ms) => {
        events.push(`wait ${ms}`);
        return Promise.resolve();
      },
      onUpdate: (update) => {
        if (update.type === "progress" && update.phase !== "simulate") {
          events.push(`${update.phase} ${update.percent}`);
        }
      },
    })
  );
  assert.ok(result.ok);
  assert.deepEqual(events, [
    "fetch 0",
    "rate_limited 0",
    "wait 30000",
    "rate_limited 0",
    "wait 30000",
    "fetch 100",
  ]);
});

const GRID_SIGNAL_PROGRAM = lines(
  "fn main():",
  "    return None",
  "",
  "@on_signal()",
  "fn on_signal(signal):",
  "    algo.grid.long(signal.values.lower, signal.values.upper, 20, 0)"
);

test("every fill of a grid run is listed: the fills add up to the summary and the history totals", async () => {
  const start = B - 60 * MINUTE;
  // The history waves between 96 and 104; the forecast zigzags through the grid.
  const minutes = minuteCandles(
    B - 8 * HOUR,
    Array.from({ length: 10 * 60 }, (_, index) => 100 + 4 * Math.sin(index / 4))
  );
  const { market } = simMarket(minutes);
  const forecast = simForecast(minutes, [
    { time: B + 20 * MINUTE, price: 105 },
    { time: B + 40 * MINUTE, price: 95 },
    { time: B + 60 * MINUTE, price: 105 },
    { time: B + 80 * MINUTE, price: 95 },
  ]);
  const request = backtestRequest({
    source: GRID_SIGNAL_PROGRAM,
    range: { start, end: lastAnchorEnd(forecast) },
    startSignal: {
      code: "grid",
      direction: "long",
      values: { lower: 90, upper: 110 },
    },
    forecast,
  });
  const result = succeeded(await runBacktest(request, runOptions(market)));
  const boundary = result.forecast_boundary;
  assert.ok(boundary !== null);
  const fills = result.positions.flatMap((position) => position.orders);
  assert.ok(fills.length > 10, `the grid must fill often: ${fills.length}`);
  const totals = (listed: typeof fills) => ({
    profit: listed.reduce((sum, fill) => sum + (fill.realized_pnl ?? 0), 0),
    fee: listed.reduce((sum, fill) => sum + (fill.fee ?? 0), 0),
    volume: listed.reduce((sum, fill) => sum + fill.amount, 0),
  });
  const all = totals(fills);
  near(all.profit, result.summary.profit);
  near(all.fee, result.summary.fee);
  near(all.volume, result.summary.volume);
  const history = totals(fills.filter((fill) => fill.bar_time < boundary.time));
  assert.ok(history.volume > 0);
  near(history.profit, boundary.history.profit);
  near(history.fee, boundary.history.fee);
  near(history.volume, boundary.history.volume);
});

test("@on_indicator(3600) fires at the hour closes of both parts; the end close is at the last bar close", async () => {
  // B is mid-hour: the hour bar forming at T0 mixes real and synthetic bars.
  const hour = B - 30 * MINUTE;
  const start = hour - 2 * HOUR;
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [
    { time: hour + 2 * HOUR - MINUTE, price: 106 },
    { time: hour + 3 * HOUR - MINUTE, price: 98 },
  ]);
  const end = lastAnchorEnd(forecast);
  assert.equal(end, hour + 3 * HOUR);
  const result = await runResult(
    backtestRequest({
      source: lines(
        "fn main():",
        '    position.open("long", 1)',
        "",
        "@on_indicator(3600)",
        "fn on_hour():",
        "    let time = ta.secure(3600, ta.candle()).time",
        "    let open = ta.secure(3600, ta.candle()).open",
        "    let high = ta.secure(3600, ta.candle()).high",
        "    let low = ta.secure(3600, ta.candle()).low",
        "    let close = ta.secure(3600, ta.candle()).close",
        "    bot.report([time, open, high, low, close])"
      ),
      range: { start, end },
      forecast,
    }),
    market
  );
  const candles = result.candles;
  const hourBar = (open: number): number[] => {
    const members: number[] = [];
    for (let index = 0; index < candles.timestamp.length; index += 1) {
      const time = candles.timestamp[index] ?? 0;
      if (time >= open && time < open + HOUR) {
        members.push(index);
      }
    }
    const first = members[0] ?? 0;
    const last = members[members.length - 1] ?? 0;
    return [
      open,
      candles.open[first] ?? 0,
      Math.max(...members.map((index) => candles.high[index] ?? 0)),
      Math.min(...members.map((index) => candles.low[index] ?? 0)),
      candles.close[last] ?? 0,
    ];
  };
  const reports = reportsAt(result.markers);
  assert.deepEqual(
    reports.map((report) => report.time),
    [hour - HOUR, hour, hour + HOUR, hour + 2 * HOUR, hour + 3 * HOUR]
  );
  // The hours from `hour` on are built from the run's bars (real and
  // synthetic), not from the market's forming hour.
  for (const report of reports.slice(1)) {
    assert.deepEqual(report.payload, hourBar(report.time - HOUR));
  }
  const marketHour = aggregate(minutes, HOUR).find(
    (candle) => candle.timestamp === hour
  );
  assert.ok(marketHour !== undefined);
  assert.notEqual(numberAt(reports[2]?.payload ?? [], 4), marketHour.close);
  // The end close is at the last bar close.
  const exit = result.positions[0]?.orders[1];
  assert.ok(exit !== undefined);
  assert.equal(exit.note, "backtest end");
  assert.equal(exit.created_at, end);
  assert.equal(exit.price, candles.close[candles.close.length - 1]);
});

test("a bad range is an invalid request; generator errors fail with kind forecast", async () => {
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [{ time: B + 9 * MINUTE, price: 101 }]);
  const end = lastAnchorEnd(forecast);
  const outcome = async (
    parts: Partial<RequestParts>
  ): Promise<BacktestRunOutcome> =>
    runBacktest(
      backtestRequest({
        source: NO_MAIN,
        range: { start: B - 30 * MINUTE, end },
        forecast,
        ...parts,
      }),
      runOptions(market)
    );
  const kindOf = async (parts: Partial<RequestParts>): Promise<string> => {
    const run = await outcome(parts);
    return run.ok
      ? "ok"
      : run.error.kind === "forecast"
        ? `forecast ${run.error.reason}`
        : run.error.kind;
  };
  assert.equal(await kindOf({}), "ok");
  const fetches = market.urls.length;
  // Off the 5m grid; a path that completes no 15m bar after the history;
  // qualities that are not candle_<minutes>m.
  assert.equal(
    await kindOf({
      quality: "candle_5m",
      range: { start: B - 28 * MINUTE, end },
    }),
    "invalid_request"
  );
  assert.equal(await kindOf({ quality: "candle_15m" }), "invalid_request");
  assert.equal(await kindOf({ quality: "candle_0m" }), "invalid_request");
  assert.equal(await kindOf({ quality: "candle_05m" }), "invalid_request");
  assert.equal(await kindOf({ quality: "candle_1.5m" }), "invalid_request");
  assert.equal(
    await kindOf({ range: { start: B - 30 * MINUTE + 1000, end } }),
    "invalid_request"
  );
  assert.equal(
    await kindOf({ range: { start: B + MINUTE, end } }),
    "invalid_request"
  );
  assert.equal(
    await kindOf({ range: { start: B - 30 * MINUTE, end: end + MINUTE } }),
    "invalid_request"
  );
  assert.equal(
    await kindOf({
      forecast: {
        ...forecast,
        origin: { ...forecast.origin, time: LAST_CLOSED + 1 },
      },
    }),
    "invalid_request"
  );
  assert.equal(
    await kindOf({ forecast: { ...forecast, anchors: [] } }),
    "forecast invalid_anchors"
  );
  assert.equal(
    await kindOf({ forecast: { ...forecast, swings: 2.5 } }),
    "forecast invalid_settings"
  );
  // The request checks fetch nothing.
  assert.equal(market.urls.length, fetches);
  // Too few bars before B is found after the fetch.
  const thin = new FakeMarket(
    new Map([
      [60, minutes.filter((candle) => candle.timestamp >= B - 10 * MINUTE)],
    ])
  );
  const few = await runBacktest(
    backtestRequest({
      source: NO_MAIN,
      range: { start: B - 10 * MINUTE, end },
      forecast,
    }),
    runOptions(thin)
  );
  assert.ok(
    !few.ok &&
      few.error.kind === "forecast" &&
      few.error.reason === "too_few_history_bars"
  );
});

test("1h candles with B mid-hour: the history ends at H, the bar from H mixes the real minutes before B with the forecast", async () => {
  const H = B - 30 * MINUTE;
  const start = H - 3 * HOUR;
  const { market, minutes } = simMarket();
  // The path ends at H + 3h: two whole forecast hours after the mixed one.
  const forecast = simForecast(minutes, [
    { time: H + 3 * HOUR - MINUTE, price: 108 },
  ]);
  const end = H + 3 * HOUR;
  const result = await runResult(
    backtestRequest({
      source: lines("fn main():", '    position.open("long", 1)'),
      quality: "candle_60m",
      range: { start, end },
      forecast,
    }),
    market
  );
  // Nothing at or after B is fetched; the 1m bars cover the generator's
  // window, the 1h bars the range.
  const queries = market.urls.map(urlQuery);
  for (const query of queries) {
    assert.equal(query.end, B);
  }
  assert.deepEqual(
    queries.map((query) => [query.timeframe, query.start]),
    [
      [60, B - 100 * MINUTE],
      [3600, start],
    ]
  );
  // The closed real hours, the mixed hour from H, then two forecast hours.
  const generated = generateForecast({
    ...forecast,
    history: minutes.filter((candle) => candle.timestamp < B),
  });
  assert.ok(generated.ok);
  const runMinutes = [
    ...minutes.filter((candle) => candle.timestamp < B),
    ...generated.candles,
  ];
  const expected = [
    ...aggregate(minutes, HOUR).filter(
      (candle) => candle.timestamp >= start && candle.timestamp < H
    ),
    ...aggregate(
      runMinutes.filter(
        (candle) => candle.timestamp >= H && candle.timestamp < end
      ),
      HOUR
    ),
  ];
  assert.deepEqual(
    Array.from(result.candles.timestamp),
    [0, 1, 2, 3, 4, 5].map((index) => start + index * HOUR)
  );
  assert.deepEqual(
    Array.from(result.candles.close),
    expected.map((candle) => candle.close)
  );
  assert.deepEqual(
    Array.from(result.candles.high),
    expected.map((candle) => candle.high)
  );
  // The market's own hour at H (still forming at B) is never traded.
  const marketHour = aggregate(minutes, HOUR).find(
    (candle) => candle.timestamp === H
  );
  assert.ok(marketHour !== undefined);
  assert.notEqual(result.candles.close[3], marketHour.close);
  // The boundary is H; the long open there is valued at the close of the
  // last real hour, and it closes at the last forecast close.
  const boundary = result.forecast_boundary;
  assert.ok(boundary !== null);
  assert.equal(boundary.time, H);
  const entry = result.positions[0]?.orders[0];
  assert.ok(entry !== undefined);
  assert.equal(entry.created_at, start);
  const lastRealClose = expected[2]?.close;
  assert.ok(lastRealClose !== undefined);
  assert.equal(boundary.open_positions.length, 1);
  near(
    boundary.open_positions[0]?.unrealized_pnl ?? Number.NaN,
    lastRealClose - entry.price
  );
  const exit = result.positions[0]?.orders[1];
  assert.equal(exit?.note, "backtest end");
  assert.equal(exit?.created_at, end);
  assert.equal(exit?.price, expected[5]?.close);
  assert.equal(result.quality, "candle_60m");
});

test("5m candles with B on the 5m grid: the boundary is B at P0; without a path only the run's own candles are fetched", async () => {
  const start = B - 30 * MINUTE;
  const { market, minutes } = simMarket();
  const forecast = simForecast(minutes, [
    { time: B + 19 * MINUTE, price: 104 },
  ]);
  const source = lines("fn main():", '    position.open("long", 1)');
  const result = await runResult(
    backtestRequest({
      source,
      quality: "candle_5m",
      range: { start, end: B + 20 * MINUTE },
      forecast,
    }),
    market
  );
  assert.equal(result.candles.timestamp.length, 10);
  assert.equal(result.candles.timestamp[6], B);
  const boundary = result.forecast_boundary;
  assert.ok(boundary !== null);
  assert.equal(boundary.time, B);
  const entry = result.positions[0]?.orders[0];
  assert.ok(entry !== undefined);
  near(
    boundary.open_positions[0]?.unrealized_pnl ?? Number.NaN,
    forecast.origin.price - entry.price
  );
  // A start-signal run without a path on 5m candles: no 1m fetch.
  const { market: plain } = simMarket(minutes);
  const history = await runResult(
    backtestRequest({
      source: lines(
        source,
        "",
        "@on_signal()",
        "fn on_signal(signal):",
        "    return None"
      ),
      quality: "candle_5m",
      range: { start, end: B },
      startSignal: START_SIGNAL,
    }),
    plain
  );
  assert.deepEqual(
    plain.urls
      .map(urlQuery)
      .map((query) => [query.timeframe, query.start, query.end]),
    [[300, start, B]]
  );
  assert.equal(history.candles.timestamp.length, 6);
  assert.equal(history.forecast_boundary, null);
});

test("cash mode: sizing with leverage 1, the signal keeps the request leverage, and a short grid is refused with the live text", async () => {
  const start = B - 20 * MINUTE;
  const { market } = simMarket();
  const source = lines(
    "fn main():",
    '    position.open("long", 1000)',
    "",
    "@on_signal()",
    "fn on_signal(signal):",
    "    bot.report([signal.leverage, signal.margin])",
    "    algo.grid.short(signal.values.lower, signal.values.upper, 10, 0)"
  );
  const run = async (
    marginMode: BacktestMarginMode | null
  ): Promise<BacktestResult> =>
    runResult(
      backtestRequest({
        source,
        range: { start, end: B },
        direction: "both",
        margin: 1000,
        leverage: 5,
        marginMode,
        startSignal: {
          code: "grid",
          direction: "short",
          values: { lower: 90, upper: 110 },
        },
      }),
      market
    );
  const cash = await run("cash");
  const isolated = await run("isolated");
  assert.equal(cash.summary.margin_leverage, 1);
  assert.equal(isolated.summary.margin_leverage, 5);
  // The open is capped at margin × leverage / price.
  const cashQty = cash.positions[0]?.orders[0]?.qty ?? 0;
  const isolatedQty = isolated.positions[0]?.orders[0]?.qty ?? 0;
  assert.ok(cashQty > 0);
  near(isolatedQty / cashQty, 5, 1e-3);
  // The program's signal keeps the request leverage (live, server preview).
  assert.deepEqual(reportsAt(cash.markers)[0]?.payload, [5, 1000]);
  assert.deepEqual(reportsAt(isolated.markers)[0]?.payload, [5, 1000]);
  // The short grid: refused in cash mode, started otherwise.
  assert.deepEqual(
    cash.diagnostics.map((diagnostic) => diagnostic.message),
    ["on_signal: Grid short entries are not supported in cash margin mode"]
  );
  assert.ok(cash.positions.every((position) => position.side === "long"));
  assert.ok(isolated.positions.some((position) => position.side === "short"));
});

// --- Seeded run: a running bot's Grid continues on the forecast -------------

/** A long Grid on levels 90 … 110 (1 per level) at level 10, holding 10. */
const BOT_SEED: BacktestSeed = {
  grids: [
    {
      side: "long",
      lower: 90,
      upper: 110,
      count: 20,
      spacing: "arithmetic",
      amount: "2100",
      currentIndex: 10,
    },
  ],
  positions: [
    { side: "long", qty: 10, entryPrice: 98, openedAt: B - 3 * HOUR - 7 },
  ],
};

/** A seeded run from B on `forecast`: no program, 1m candles. */
function seededRequest(
  forecast: BacktestForecastSpec,
  seed: BacktestSeed = BOT_SEED,
  parts: Partial<RequestParts> = {}
): BacktestRunRequest {
  return {
    ...backtestRequest({
      source: NO_MAIN,
      range: { start: B, end: lastAnchorEnd(forecast) },
      forecast,
      direction: "long",
      ...parts,
    }),
    program: null,
    seed,
  };
}

/**
 * The path of the seeded runs, with no noise: the bars chain their opens and
 * closes in steps below the Grid spacing, so every level order fills at its
 * level price.
 */
function seededForecast(minutes: readonly Candle[]): BacktestForecastSpec {
  return {
    ...simForecast(minutes, [
      { time: B + 15 * MINUTE, price: 104.5 },
      { time: B + 35 * MINUTE, price: 95.5 },
      { time: B + 50 * MINUTE, price: 100.2 },
    ]),
    volatilityScale: 0,
  };
}

test("a seeded run continues the bot's Grid and position from B: no program, no entry, fills on the bot's levels", async () => {
  const { market, minutes } = simMarket();
  const forecast = seededForecast(minutes);
  const updates: BacktestRunUpdate[] = [];
  const result = succeeded(
    await runBacktest(
      seededRequest(forecast),
      runOptions(market, { onUpdate: (update) => updates.push(update) })
    )
  );
  // Nothing to compile: no requirements, only the generator's 1m window.
  assert.deepEqual(updates[0], { type: "compiled", requirements: [] });
  assert.deepEqual(
    market.urls.map(urlQuery).map((query) => [query.timeframe, query.start]),
    [[60, B - 100 * MINUTE]]
  );
  assert.equal(result.candles.timestamp[0], B);
  assert.deepEqual(result.indicators, []);
  assert.deepEqual(result.markers, []);
  assert.deepEqual(result.diagnostics, []);

  // "Open at" B: the bot's position valued at P0, nothing realized yet.
  const p0 = forecast.origin.price;
  assert.deepEqual(result.forecast_boundary, {
    time: B,
    history: { profit: 0, fee: 0, volume: 0 },
    open_positions: [
      {
        side: "long",
        qty: 10,
        entry_price: 98,
        unrealized_pnl: (p0 - 98) * 10,
      },
    ],
  });

  // The bot's position is the run's first position, shown from B.
  const [bot, ...later] = result.positions;
  assert.ok(bot !== undefined);
  assert.equal(bot.id, 1);
  assert.equal(bot.bar_time, B);
  assert.deepEqual(bot.seed, {
    opened_at: B - 3 * HOUR - 7,
    qty: 10,
    entry_price: 98,
  });
  for (const position of later) {
    assert.equal(position.seed, null);
  }

  // No entry order and no fill at B: every fill but the end close is a
  // level order of 1 on a level price (or a rebalance), and the first one
  // is a resting level order.
  const fills = result.positions.flatMap((position) => position.orders);
  assert.ok(fills.length > 4, `the grid must fill: ${fills.length}`);
  assert.ok(fills.every((fill) => fill.note !== "QuantFlow grid entry"));
  const first = [...fills].sort((left, right) => left.id - right.id)[0];
  assert.ok(first !== undefined);
  assert.equal(first.order_type, "limit");
  assert.equal(first.note, "QuantFlow grid level");
  assert.equal(Math.abs(first.qty), 1);
  assert.ok(Number.isInteger(first.price) && first.price >= 90);
  for (const fill of fills) {
    if (fill.note === "QuantFlow grid level") {
      assert.equal(Math.abs(fill.qty), 1);
      assert.ok(Number.isInteger(fill.price));
    }
  }
  // The fills add up to the summary; the end closes the open positions.
  near(
    fills.reduce((sum, fill) => sum + (fill.realized_pnl ?? 0), 0),
    result.summary.profit
  );
  assert.ok(
    result.positions.every((position) => position.closed_bar_time !== null)
  );
  const last = [...fills].sort((left, right) => right.id - left.id)[0];
  assert.equal(last?.note, "backtest end");
});

test("a seeded run's account starts at the bot's PnL from its entry price", async () => {
  const { market, minutes } = simMarket();
  const forecast = seededForecast(minutes);
  // A short Grid waiting far above the path never trades, so the bot's
  // long position is the whole account until the end close.
  const seed: BacktestSeed = {
    grids: [
      {
        side: "short",
        lower: 130,
        upper: 140,
        count: 10,
        spacing: "arithmetic",
        amount: "1485",
        currentIndex: 0,
      },
    ],
    positions: [{ side: "long", qty: 10, entryPrice: 98, openedAt: B - HOUR }],
  };
  const result = await runResult(
    seededRequest(forecast, seed, { direction: "both" }),
    market
  );
  const { candles, equity } = result;
  assert.ok(candles.close.length > 10);
  for (let index = 0; index < candles.close.length; index += 1) {
    const close = candles.close[index] ?? Number.NaN;
    near(equity.pnl[index] ?? Number.NaN, (close - 98) * 10);
    near(equity.long_pnl[index] ?? Number.NaN, (close - 98) * 10);
    assert.equal(equity.profit[index], 0);
    assert.equal(result.open_positions.long.total_profit[index], 0);
    assert.equal(result.open_positions.long.fee[index], 0);
  }
  near(
    result.open_positions.long.open_notional[0] ?? Number.NaN,
    10 * (candles.close[0] ?? Number.NaN)
  );
  // Its only fill is the end close, which realizes against the bot's entry.
  const [bot] = result.positions;
  assert.ok(bot !== undefined);
  assert.equal(bot.orders.length, 1);
  assert.equal(bot.orders[0]?.note, "backtest end");
  const lastClose = candles.close[candles.close.length - 1] ?? Number.NaN;
  near(result.summary.profit, (lastClose - 98) * 10);
});

test("a seeded run whose saved cursor and position do not match goes on from them with one not_modelled note", async () => {
  const { market, minutes } = simMarket();
  const forecast = seededForecast(minutes);
  const result = await runResult(
    seededRequest(forecast, {
      ...BOT_SEED,
      positions: [{ side: "long", qty: 4, entryPrice: 98, openedAt: B - HOUR }],
    }),
    market
  );
  assert.deepEqual(
    result.diagnostics.map((diagnostic) => [
      diagnostic.kind,
      diagnostic.time,
      diagnostic.message,
    ]),
    [
      [
        "not_modelled",
        B,
        "The bot's saved Grid cursor and position do not match; the forecast starts from them as saved.",
      ],
    ]
  );
  assert.equal(result.forecast_boundary?.open_positions[0]?.qty, 4);
});

test("a Grid waiting for its range entry with no position opens only when the forecast reaches its range", async () => {
  const { market, minutes } = simMarket();
  const forecast = seededForecast(minutes);
  const seed: BacktestSeed = {
    grids: [
      {
        side: "short",
        lower: 102,
        upper: 112,
        count: 10,
        spacing: "arithmetic",
        // 11 levels summing to 1 177: 1 per level.
        amount: "1177",
        currentIndex: 0,
      },
    ],
    positions: [],
  };
  const result = await runResult(
    seededRequest(forecast, seed, { direction: "short" }),
    market
  );
  assert.deepEqual(result.forecast_boundary?.open_positions, []);
  const [position] = result.positions;
  assert.ok(position !== undefined);
  assert.equal(position.side, "short");
  assert.equal(position.seed, null);
  // The range entry sells 1 at the bottom level once the path reaches it.
  const entry = position.orders[0];
  assert.ok(entry !== undefined);
  assert.equal(entry.price, 102);
  assert.equal(entry.qty, -1);
  assert.ok(entry.bar_time > B);
});

test("seed rules: a run has no program exactly with a seed, starts at B on 1m, and a seed must restore", () => {
  const { minutes } = simMarket();
  const forecast = seededForecast(minutes);
  const seeded = seededRequest(forecast);
  assert.equal(backtestSeedError(seeded), null);
  const withSeed = (seed: BacktestSeed, parts: Partial<RequestParts> = {}) =>
    backtestSeedError(seededRequest(forecast, seed, parts));
  const grid = BOT_SEED.grids[0];
  const position = BOT_SEED.positions[0];
  assert.ok(grid !== undefined && position !== undefined);

  assert.equal(
    backtestSeedError({ ...seeded, seed: undefined }),
    "a run without a strategy program needs a bot seed"
  );
  assert.equal(
    backtestSeedError({
      ...seeded,
      program: {
        source: NO_MAIN,
        legKey: "leg",
        actions: [],
        hasModules: false,
      },
    }),
    "a seeded run has no strategy program"
  );
  assert.equal(
    backtestSeedError({ ...seeded, forecast: null }),
    "a seeded run needs a forecast"
  );
  assert.equal(
    backtestSeedError({ ...seeded, quality: "candle_5m" }),
    "a seeded run runs on candle_1m"
  );
  assert.equal(
    backtestSeedError({ ...seeded, startSignal: START_SIGNAL }),
    "a seeded run has no start signal"
  );
  assert.equal(
    backtestSeedError({
      ...seeded,
      scenario: [
        { id: "a", time_ms: B + MINUTE, kind: "action", code: "x", values: {} },
      ],
    }),
    "a seeded run has no scenario events"
  );
  assert.equal(
    backtestSeedError({
      ...seeded,
      range: { ...seeded.range, start: B - MINUTE },
    }),
    "a seeded run starts at the forecast start"
  );
  assert.equal(
    withSeed({ grids: [], positions: [] }),
    "the seed has no Grid session"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [grid, grid] }),
    "the seed has more than one long Grid"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, positions: [position, position] }),
    "the seed has more than one long position"
  );
  assert.equal(
    withSeed({
      ...BOT_SEED,
      positions: [{ ...position, side: "short" }],
    }),
    "the bot direction does not allow a short position"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [{ ...grid, side: "short" }] }),
    "the bot direction does not allow a short Grid"
  );
  assert.equal(
    withSeed(
      { grids: [{ ...grid, side: "short" }], positions: [] },
      { direction: "short", marginMode: "cash" }
    ),
    "Grid short entries are not supported in cash margin mode"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [{ ...grid, amount: "-5" }] }),
    "the seed long Grid amount must be a positive decimal"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [{ ...grid, currentIndex: -1 }] }),
    "the seed long Grid cursor must be a non-negative whole number"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [{ ...grid, upper: 80 }] }),
    "Grid price bounds or symbol increments are invalid"
  );
  assert.equal(
    withSeed({ ...BOT_SEED, positions: [{ ...position, qty: Number.NaN }] }),
    "the seed long position quantity must be finite and positive"
  );
  // A cursor past the levels is the live fallback, not an error.
  assert.equal(
    withSeed({ ...BOT_SEED, grids: [{ ...grid, currentIndex: 99 }] }),
    null
  );

  // prepareBacktestRun refuses the same requests, without compiling.
  const refused = prepareBacktestRun({ ...seeded, seed: undefined });
  assert.ok(!refused.ok);
  assert.deepEqual(refused.error, {
    kind: "invalid_request",
    message: "a run without a strategy program needs a bot seed",
  });
  const prepared = prepareBacktestRun(seeded);
  assert.ok(prepared.ok);
  assert.equal(prepared.run.program, null);
});
