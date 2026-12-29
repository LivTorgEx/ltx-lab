// Bar replay with no look-ahead: simulated runs projected to a bar.
import assert from "node:assert/strict";
import { test } from "node:test";

import { planKlineFetches } from "../data/klines";
import { prepareBacktestRun, simulateBacktestRun } from "../run/runner";
import { projectBacktestResultAt } from "./projectAt";
import type { Candle } from "@ltx-lab/ta";
import type { BacktestRunRequest } from "../protocol";
import type { BacktestResult } from "../result";

const MINUTE = 60_000;
/** 30 Sep 2025 00:00 UTC. */
const T0 = Date.UTC(2025, 8, 30);

/** Bars of 1m from T0 − 2m: open = previous close, ±0.5 around open and close. */
function minuteCandles(closes: readonly number[]): Candle[] {
  return closes.map((close, index) => {
    const open = closes[index - 1] ?? close;
    return {
      timestamp: T0 + (index - 2) * MINUTE,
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

/** Simulates `source` over the bars from T0 on (two warm-up bars before). */
async function simulate(
  source: string,
  candles: readonly Candle[]
): Promise<BacktestResult> {
  const request: BacktestRunRequest = {
    marketDataBaseUrl: "https://market-data.test/",
    quality: "candle_1m",
    range: { start: T0, end: T0 + (candles.length - 2) * MINUTE },
    symbol: {
      symbolKey: "exchange#base-quote#swap",
      priceTickSize: "0.01",
      qtyStepSize: "0.001",
      minOrderQty: "0.001",
      minNotional: null,
    },
    program: { source, legKey: "leg-1", actions: [], hasModules: false },
    bot: { direction: "both", margin: 1000, leverage: 1, marginMode: null },
    fees: { market: 0.0005, limit: 0.0002 },
    scenario: [],
    startSignal: null,
    forecast: null,
  };
  const prepared = prepareBacktestRun(request);
  assert.ok(prepared.ok);
  const { program } = prepared.run;
  assert.ok(program !== null);
  const planned = planKlineFetches(
    request.quality,
    request.range,
    program.requirements
  );
  assert.ok(planned.ok);
  const outcome = await simulateBacktestRun(
    prepared.run,
    planned.plan,
    { candles: new Map([[60, [...candles]]]), gaps: [] },
    {
      signal: new AbortController().signal,
      yieldControl: () => Promise.resolve(),
    }
  );
  assert.ok(outcome.ok);
  return outcome.result;
}

/**
 * A buy limit at 95, placed at the close of the first bar and again after
 * it fills, a take-profit at 101 and an alert at every bar close. Bars at
 * 100 from T0; bar T0 + 3m dips to 94 (the limit fills), bar T0 + 6m reaches
 * 102 (the take-profit closes the position).
 */
async function dipAndTakeProfit(): Promise<BacktestResult> {
  const source = [
    "// @program(timeframe=60)",
    "fn main():",
    "    return None",
    "",
    "@on_indicator(60)",
    "fn on_bar():",
    '    order.place("long", "buy", 1, 95, "dip")',
    '    alert.info("bar closed")',
    "",
    "@on_position_opened()",
    "fn on_opened(position):",
    '    position.set_take_profit("long", 101)',
  ].join("\n");
  const candles = minuteCandles([
    100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
  ]);
  const dip = candles[5];
  const rally = candles[8];
  assert.ok(dip !== undefined && rally !== undefined);
  candles[5] = { ...dip, low: 94 };
  candles[8] = { ...rally, high: 102 };
  return simulate(source, candles);
}

/** Open times of the simulated bars and two cursors between them. */
function cursors(result: BacktestResult): number[] {
  const bars = Array.from(result.candles.timestamp);
  return [T0 - MINUTE, ...bars, ...bars.map((bar) => bar + MINUTE / 2)];
}

test("no item appears before its bar time", async () => {
  const result = await dipAndTakeProfit();
  assert.ok(result.positions.length > 0 && result.markers.length > 0);
  for (const cursor of cursors(result)) {
    const projected = projectBacktestResultAt(result, cursor);
    const visible = (item: { readonly bar_time: number }) =>
      item.bar_time <= cursor;
    assert.deepEqual(
      projected.orders.map((order) => order.id),
      result.orders.filter(visible).map((order) => order.id)
    );
    assert.deepEqual(
      projected.positions.map((position) => position.id),
      result.positions.filter(visible).map((position) => position.id)
    );
    assert.deepEqual(
      projected.positions.flatMap((position) =>
        position.orders.map((fill) => fill.id)
      ),
      result.positions.flatMap((position) =>
        position.orders.filter(visible).map((fill) => fill.id)
      )
    );
    assert.deepEqual(
      projected.markers.map((marker) => marker.id),
      result.markers.filter(visible).map((marker) => marker.id)
    );
    assert.ok(
      Array.from(projected.candles.timestamp).every((bar) => bar <= cursor)
    );
  }
});

test("a position closed later shows open with the figures of the cursor bar", async () => {
  const result = await dipAndTakeProfit();
  const [position] = result.positions;
  assert.ok(position !== undefined);
  // Opened inside bar T0 + 3m, closed by the take-profit inside T0 + 6m.
  assert.equal(position.bar_time, T0 + 3 * MINUTE);
  assert.equal(position.closed_bar_time, T0 + 6 * MINUTE);
  assert.equal(position.orders.length, 2);

  const projected = projectBacktestResultAt(result, T0 + 5 * MINUTE);
  const [open] = projected.positions;
  assert.ok(open !== undefined);
  assert.equal(open.closed_bar_time, null);
  assert.deepEqual(open.orders, position.orders.slice(0, 1));
  const entryFee = 95 * 0.0002;
  assert.equal(open.total_profit, 0);
  assert.equal(open.fee, entryFee);
  // Bar closes at 100 after the entry at 95.
  assert.equal(open.max_profit, 5 - entryFee);
  assert.equal(open.open_notional, 95);
  assert.equal(open.max_notional, 100);
  assert.equal(open.min_notional, 95);

  // Once the closing bar is revealed the position is the final one.
  const closed = projectBacktestResultAt(result, T0 + 6 * MINUTE);
  assert.equal(closed.positions[0], position);
  assert.equal(position.total_profit, 6);
});

test("an order filled later shows pending", async () => {
  const result = await dipAndTakeProfit();
  const [first] = result.orders;
  assert.ok(first !== undefined);
  assert.equal(first.status, "filled");
  assert.equal(first.ended_bar_time, T0 + 3 * MINUTE);

  const before = projectBacktestResultAt(result, T0 + 2 * MINUTE);
  assert.deepEqual(before.orders, [
    {
      ...first,
      status: "new",
      filled_qty: 0,
      fee: null,
      realized_pnl: null,
      ended_at: null,
      ended_bar_time: null,
    },
  ]);
  assert.deepEqual(before.positions, []);
  // Nothing is drawn after the close of the cursor bar.
  assert.equal(before.end, T0 + 3 * MINUTE);

  const after = projectBacktestResultAt(result, T0 + 3 * MINUTE);
  assert.equal(after.orders[0], first);
});

test("markers, PnL rows, the summary and the columns are cut at the cursor", async () => {
  const result = await dipAndTakeProfit();
  const alert = result.markers.find((marker) => marker.kind === "alert");
  assert.ok(alert !== undefined);
  // The alert of every bar close is one marker for the whole run.
  assert.equal(alert.count, 8);

  const cursor = T0 + 4 * MINUTE;
  const projected = projectBacktestResultAt(result, cursor);
  const streak = projected.markers.find((marker) => marker.kind === "alert");
  // A streak that goes on after the cursor shows its first occurrence.
  assert.deepEqual(streak, {
    ...alert,
    count: 1,
    last_time: alert.time,
    last_bar_time: alert.bar_time,
  });

  const bars = 5;
  assert.equal(projected.candles.timestamp.length, bars);
  assert.equal(projected.equity.pnl.length, bars);
  assert.deepEqual(
    Array.from(projected.equity.min_pnl),
    Array.from(result.equity.min_pnl.subarray(0, bars))
  );
  assert.deepEqual(
    Array.from(projected.equity.max_pnl),
    Array.from(result.equity.max_pnl.subarray(0, bars))
  );
  // Each bar's range holds its close.
  result.equity.pnl.forEach((pnl, index) => {
    assert.ok((result.equity.min_pnl[index] ?? Number.NaN) <= pnl);
    assert.ok((result.equity.max_pnl[index] ?? Number.NaN) >= pnl);
  });
  assert.equal(projected.open_positions.long.fee.length, bars);
  const entryFee = 95 * 0.0002;
  assert.deepEqual(projected.summary, {
    ...result.summary,
    profit: 0,
    fee: entryFee,
    volume: 95,
  });
  // One hour: the row of the cursor bar's close.
  assert.equal(projected.pnl.length, 1);
  assert.equal(projected.pnl[0]?.pnl, 5 - entryFee);
  assert.equal(projected.pnl[0]?.min_pnl, 0);
  assert.equal(projected.pnl[0]?.max_pnl, 5 - entryFee);
  assert.equal(projected.end, T0 + 5 * MINUTE);
  // What the projection does not cut stays the same.
  assert.equal(projected.indicators, result.indicators);
  assert.equal(projected.diagnostics, result.diagnostics);
});

test("the cursor at the last bar or later returns the result itself", async () => {
  const result = await dipAndTakeProfit();
  const last = result.candles.timestamp[result.candles.timestamp.length - 1];
  assert.ok(last !== undefined);
  assert.equal(projectBacktestResultAt(result, last), result);
  assert.equal(projectBacktestResultAt(result, last + 10 * MINUTE), result);
  // A cursor before the first bar shows the empty run.
  const empty = projectBacktestResultAt(result, T0 - MINUTE);
  assert.deepEqual(
    [empty.orders, empty.positions, empty.markers, empty.pnl],
    [[], [], [], []]
  );
  assert.deepEqual(
    [empty.summary.profit, empty.summary.fee, empty.summary.volume],
    [0, 0, 0]
  );
  assert.equal(empty.end, result.start);
});

test("projecting a projection equals projecting the result", async () => {
  const result = await dipAndTakeProfit();
  const later = projectBacktestResultAt(result, T0 + 6 * MINUTE);
  for (const cursor of cursors(result).filter(
    (time) => time < T0 + 6 * MINUTE
  )) {
    assert.deepEqual(
      projectBacktestResultAt(later, cursor),
      projectBacktestResultAt(result, cursor)
    );
  }
});

test("a seeded bot position shows from the first bar with its seed; its run fills appear at their bars", async () => {
  // Bars at 100 from T0 (B); bar T0 + 3m dips to 98.6, where the Grid buys 1
  // at its level 99.
  const candles = minuteCandles([100, 100, 100, 100, 100, 100, 100, 100]);
  const dip = candles[5];
  assert.ok(dip !== undefined);
  candles[5] = { ...dip, low: 98.6 };
  const end = T0 + 6 * MINUTE;
  const request: BacktestRunRequest = {
    marketDataBaseUrl: "https://market-data.test/",
    quality: "candle_1m",
    range: { start: T0, end },
    symbol: {
      symbolKey: "exchange#base-quote#swap",
      priceTickSize: "0.01",
      qtyStepSize: "0.001",
      minOrderQty: "0.001",
      minNotional: null,
    },
    program: null,
    bot: { direction: "long", margin: 1000, leverage: 1, marginMode: null },
    fees: { market: 0.0005, limit: 0.0002 },
    scenario: [],
    startSignal: null,
    forecast: {
      origin: { time: T0 - MINUTE, price: 100 },
      anchors: [{ time: end - MINUTE, price: 100 }],
      volatilityScale: 2,
      swings: 0,
      swingSize: 25,
    },
    seed: {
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
        { side: "long", qty: 10, entryPrice: 98, openedAt: T0 - 60 * MINUTE },
      ],
    },
  };
  const prepared = prepareBacktestRun(request);
  assert.ok(prepared.ok);
  const planned = planKlineFetches(request.quality, request.range, [], T0);
  assert.ok(planned.ok);
  const outcome = await simulateBacktestRun(
    prepared.run,
    planned.plan,
    { candles: new Map([[60, [...candles]]]), gaps: [] },
    {
      signal: new AbortController().signal,
      yieldControl: () => Promise.resolve(),
    }
  );
  assert.ok(outcome.ok);
  const result = outcome.result;
  const [bot] = result.positions;
  assert.ok(bot !== undefined);
  assert.equal(bot.bar_time, T0);

  // Before the first bar nothing shows; from it the bot's position does.
  assert.deepEqual(projectBacktestResultAt(result, T0 - MINUTE).positions, []);
  const [first] = projectBacktestResultAt(result, T0).positions;
  assert.ok(first !== undefined);
  assert.deepEqual(first.seed, {
    opened_at: T0 - 60 * MINUTE,
    qty: 10,
    entry_price: 98,
  });
  assert.deepEqual(first.orders, []);
  assert.equal(first.closed_bar_time, null);
  assert.equal(first.total_profit, 0);
  assert.equal(first.fee, 0);
  assert.equal(first.open_notional, 1000);

  // The Grid's buy at 99 shows from its bar on, not before.
  assert.deepEqual(
    projectBacktestResultAt(result, T0 + 2 * MINUTE).positions[0]?.orders,
    []
  );
  const dipped = projectBacktestResultAt(result, T0 + 3 * MINUTE).positions[0];
  assert.ok(dipped !== undefined);
  assert.deepEqual(
    dipped.orders.map((fill) => [fill.side, fill.price, fill.qty, fill.note]),
    [["buy", 99, 1, "QuantFlow grid level"]]
  );
  assert.deepEqual(dipped.seed, first.seed);
});
