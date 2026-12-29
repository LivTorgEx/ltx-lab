// The list of trades of a browser result: one trade per position.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { OrderSide, PositionSide } from "@ltx-lab/engine";

import type {
  BacktestPosition,
  BacktestPositionOrder,
  BacktestResult,
} from "../result";
import { backtestTrades, closedTrades, tradeBars } from "./trades";

const MINUTE = 60_000;
const START = Date.UTC(2025, 8, 30);

function at(minute: number): number {
  return START + minute * MINUTE;
}

function fill(
  id: number,
  side: OrderSide,
  quantity: number,
  price: number,
  minute: number,
  exit: { realized: number } | null,
  labels: { note?: string; mark?: string } = {}
): BacktestPositionOrder {
  return {
    id,
    price,
    qty: side === "buy" ? quantity : -quantity,
    side,
    order_type: "limit",
    amount: quantity * price,
    fee: 0,
    realized_pnl: exit === null ? null : exit.realized,
    stop_price: 0,
    created_at: at(minute),
    update_at: at(minute),
    note: labels.note ?? null,
    mark: labels.mark ?? null,
    bar_time: at(minute),
  };
}

function position(
  id: number,
  side: PositionSide,
  orders: BacktestPositionOrder[],
  figures: { profit: number; fee: number; closedMinute: number | null }
): BacktestPosition {
  return {
    id,
    side,
    total_profit: figures.profit,
    fee: figures.fee,
    max_profit: figures.profit + 2,
    max_loss: -3,
    open_notional: null,
    max_notional: null,
    min_notional: null,
    orders,
    bar_time: orders[0]?.bar_time ?? START,
    closed_bar_time:
      figures.closedMinute === null ? null : at(figures.closedMinute),
  };
}

function result(
  positions: BacktestPosition[],
  minutes: readonly number[]
): BacktestResult {
  const column = (values: readonly number[]) => new Float64Array(values);
  const flat = column(minutes.map(() => 0));
  const series = {
    total_profit: flat,
    fee: flat,
    max_profit: flat,
    max_loss: flat,
    open_notional: flat,
    max_notional: flat,
    min_notional: flat,
  };
  return {
    symbol_key: "exchange#base-quote#swap",
    quality: "candle_1m",
    start: START,
    end: at((minutes[minutes.length - 1] ?? 0) + 1),
    indicators: [],
    orders: [],
    positions,
    pnl: [],
    markers: [],
    summary: { margin: 1000, margin_leverage: 1, profit: 0, fee: 0, volume: 0 },
    diagnostics: [],
    candles: {
      timestamp: column(minutes.map(at)),
      open: flat,
      high: flat,
      low: flat,
      close: flat,
      volume: flat,
      qty_buy: flat,
      qty_sell: flat,
    },
    equity: {
      pnl: flat,
      profit: flat,
      fee: flat,
      volume: flat,
      long_pnl: flat,
      short_pnl: flat,
      min_pnl: flat,
      max_pnl: flat,
    },
    open_positions: { long: series, short: series },
    forecast_boundary: null,
  };
}

const MINUTES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

test("a grid position reads as one trade with volume-weighted prices", () => {
  const grid = position(
    1,
    "long",
    [
      fill(1, "buy", 1, 100, 0, null, { note: "QuantFlow grid entry" }),
      fill(2, "buy", 1, 90, 2, null),
      fill(3, "sell", 1, 105, 4, { realized: 10 }),
      fill(4, "sell", 1, 110, 6, { realized: 15 }, { mark: "grid-1-3" }),
    ],
    { profit: 25, fee: 1, closedMinute: 6 }
  );
  const [trade] = backtestTrades(result([grid], MINUTES));
  assert.ok(trade !== undefined && trade.exit !== null);
  assert.equal(trade.entry.price, 95);
  assert.equal(trade.exit.price, 107.5);
  assert.equal(trade.size, 2);
  assert.equal(trade.value, 190);
  // (exit − entry) × size is the gross PnL of the position.
  assert.equal((trade.exit.price ?? 0) - (trade.entry.price ?? 0), 25 / 2);
  assert.equal(trade.netPnl, 24);
  assert.equal(trade.netReturn, 24 / 190);
  // Signal: the fill's note, else its mark.
  assert.equal(trade.entry.signal, "QuantFlow grid entry");
  assert.equal(trade.exit.signal, "grid-1-3");
  assert.equal(trade.exit.time, at(6));
  assert.equal(trade.bars, 6);
});

test("trades close in bar order and carry the cumulative PnL and equity share", () => {
  // The long opens first but closes after the short.
  const long = position(
    1,
    "long",
    [
      fill(1, "buy", 1, 100, 0, null),
      fill(4, "sell", 1, 120, 8, { realized: 20 }),
    ],
    { profit: 20, fee: 0, closedMinute: 8 }
  );
  const short = position(
    2,
    "short",
    [
      fill(2, "sell", 1, 100, 1, null),
      fill(3, "buy", 1, 110, 3, { realized: -10 }),
    ],
    { profit: -10, fee: 0, closedMinute: 3 }
  );
  const run = result([long, short], MINUTES);
  assert.deepEqual(
    closedTrades(run).map((trade) => [trade.position.id, trade.netBefore]),
    [
      [2, 0],
      [1, -10],
    ]
  );
  const [first, second] = backtestTrades(run);
  assert.equal(first?.number, 1);
  assert.equal(first?.cumulativePnl, 10);
  assert.equal(first?.equityFraction, 20 / 990);
  assert.equal(second?.cumulativePnl, -10);
  assert.equal(second?.equityFraction, -10 / 1000);
});

test("bars count the simulated bars between open and close across a gap", () => {
  // The bars at minutes 3 and 4 are missing.
  const run = result([], [0, 1, 2, 5, 6]);
  assert.equal(tradeBars(run, { bar_time: at(1), closed_bar_time: at(5) }), 2);
  assert.equal(
    tradeBars(run, { bar_time: at(1), closed_bar_time: null }),
    null
  );
});

test("a position with more than 1,000 fills is one trade over every fill", () => {
  const orders: BacktestPositionOrder[] = [];
  for (let index = 0; index < 2000; index += 1) {
    orders.push(
      index % 2 === 0
        ? fill(index + 1, "buy", 2, 100, 0, null)
        : fill(index + 1, "sell", 1, 101, 0, { realized: 1 })
    );
  }
  orders.push(
    fill(2001, "sell", 1000, 102, 7, { realized: 2000 }, { mark: "exit" })
  );
  const grid = position(1, "long", orders, {
    profit: 3000,
    fee: 5,
    closedMinute: 7,
  });
  const [trade] = backtestTrades(result([grid], MINUTES));
  assert.ok(trade !== undefined && trade.exit !== null);
  assert.equal(trade.entry.price, 100);
  // Exits: 1 000 × 1 at 101 and 1 000 at 102.
  assert.equal(trade.exit.price, 101.5);
  assert.equal(trade.exit.time, at(7));
  assert.equal(trade.exit.signal, "exit");
  assert.equal(trade.size, 2000);
  assert.equal(trade.value, 200_000);
  assert.equal(trade.netPnl, 2995);
  assert.equal(trade.netReturn, 2995 / 200_000);
  assert.equal(trade.bars, 7);
  assert.equal(trade.cumulativePnl, 2995);
});

test("an open position has no exit, cumulative PnL or bars", () => {
  const open = position(1, "short", [fill(1, "sell", 1, 100, 0, null)], {
    profit: -2,
    fee: 0.1,
    closedMinute: null,
  });
  const [trade] = backtestTrades(result([open], MINUTES));
  assert.equal(trade?.exit, null);
  assert.equal(trade?.cumulativePnl, null);
  assert.equal(trade?.equityFraction, null);
  assert.equal(trade?.bars, null);
  assert.equal(trade?.entry.price, 100);
});

test("a seeded trade enters at the bot's open time with the bot's size and entry price", () => {
  const openedAt = START - 90 * MINUTE;
  // The bot held 4 at 95 at B; the run bought 2 at 92 and sold 6 at 100.
  const bot: BacktestPosition = {
    ...position(
      1,
      "long",
      [
        fill(1, "buy", 2, 92, 1, null, { note: "QuantFlow grid level" }),
        fill(2, "sell", 6, 100, 5, { realized: 36 }, { note: "backtest end" }),
      ],
      { profit: 36, fee: 0, closedMinute: 5 }
    ),
    bar_time: at(0),
    seed: { opened_at: openedAt, qty: 4, entry_price: 95 },
  };
  const opened = position(2, "short", [fill(3, "sell", 1, 99, 2, null)], {
    profit: 0,
    fee: 0,
    closedMinute: null,
  });
  const [seeded, own] = backtestTrades(result([bot, opened], MINUTES));
  assert.ok(seeded !== undefined && seeded.exit !== null);
  assert.equal(seeded.seeded, true);
  assert.equal(seeded.entry.time, openedAt);
  assert.equal(seeded.entry.signal, null);
  // (4 × 95 + 2 × 92) / 6
  assert.equal(seeded.entry.price, 94);
  assert.equal(seeded.size, 6);
  assert.equal(seeded.value, 564);
  assert.equal(seeded.netReturn, 36 / 564);
  assert.equal(seeded.exit.price, 100);
  // The run's bars from B to the close.
  assert.equal(seeded.bars, 5);
  assert.equal(own?.seeded, false);
  assert.equal(own?.entry.time, at(2));
});

test("a seeded trade without a run fill keeps the bot's position as its entry", () => {
  const bot: BacktestPosition = {
    ...position(1, "short", [], { profit: 0, fee: 0, closedMinute: null }),
    seed: { opened_at: START - MINUTE, qty: 3, entry_price: 101 },
  };
  const [trade] = backtestTrades(result([bot], MINUTES));
  assert.equal(trade?.seeded, true);
  assert.equal(trade?.entry.time, START - MINUTE);
  assert.equal(trade?.entry.price, 101);
  assert.equal(trade?.size, 3);
  assert.equal(trade?.exit, null);
});
