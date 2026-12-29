// The strategy report of a browser result: columns, buy and hold and parts.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { OrderSide, PositionSide } from "@ltx-lab/engine";

import type {
  BacktestForecastBoundary,
  BacktestPosition,
  BacktestPositionOrder,
  BacktestResult,
} from "../result";
import { backtestReport, backtestReportParts } from "./report";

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
  realized: number | null
): BacktestPositionOrder {
  return {
    id,
    price,
    qty: side === "buy" ? quantity : -quantity,
    side,
    order_type: "market",
    amount: quantity * price,
    fee: 0,
    realized_pnl: realized,
    stop_price: 0,
    created_at: at(minute),
    update_at: at(minute),
    note: null,
    mark: null,
    bar_time: at(minute),
  };
}

function position(
  id: number,
  side: PositionSide,
  orders: BacktestPositionOrder[],
  profit: number,
  fee: number,
  closedMinute: number | null
): BacktestPosition {
  return {
    id,
    side,
    total_profit: profit,
    fee,
    max_profit: Math.max(profit, 0),
    max_loss: Math.min(profit, 0),
    open_notional: null,
    max_notional: null,
    min_notional: null,
    orders,
    bar_time: orders[0]?.bar_time ?? START,
    closed_bar_time: closedMinute === null ? null : at(closedMinute),
  };
}

/** A run over 10 1m bars closing at `closes` (the last one repeated), margin 1 000. */
function result(
  positions: BacktestPosition[],
  options: {
    closes?: readonly number[];
    boundary?: BacktestForecastBoundary | null;
  } = {}
): BacktestResult {
  const minutes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const closes = options.closes ?? [100];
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
  const profit = positions.reduce(
    (total, item) => total + item.total_profit,
    0
  );
  const fee = positions.reduce((total, item) => total + item.fee, 0);
  const volume = positions.reduce(
    (total, item) =>
      total + item.orders.reduce((sum, order) => sum + order.amount, 0),
    0
  );
  return {
    symbol_key: "exchange#base-quote#swap",
    quality: "candle_1m",
    start: START,
    end: at(10),
    indicators: [],
    orders: [],
    positions,
    pnl: [],
    markers: [],
    summary: { margin: 1000, margin_leverage: 1, profit, fee, volume },
    diagnostics: [],
    candles: {
      timestamp: column(minutes.map(at)),
      open: flat,
      high: flat,
      low: flat,
      close: column(
        minutes.map(
          (minute) => closes[Math.min(minute, closes.length - 1)] ?? 0
        )
      ),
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
    forecast_boundary: options.boundary ?? null,
  };
}

/** A long winner (net +9) and a short loser (net −6.5). */
function winnerAndLoser(): BacktestResult {
  return result([
    position(
      1,
      "long",
      [fill(1, "buy", 1, 100, 0, null), fill(3, "sell", 1, 110, 3, 10)],
      10,
      1,
      3
    ),
    position(
      2,
      "short",
      [fill(2, "sell", 2, 105, 1, null), fill(4, "buy", 2, 108, 5, -6)],
      -6,
      0.5,
      5
    ),
  ]);
}

test("columns sum the net PnL of winners and losers after commission", () => {
  const { columns, totalPnl } = backtestReport(winnerAndLoser());
  const { all, long, short } = columns;
  assert.equal(totalPnl, 2.5);
  assert.equal(all.netProfit, 2.5);
  assert.equal(all.grossProfit, 9);
  assert.equal(all.grossLoss, 6.5);
  assert.equal(all.commissionPaid, 1.5);
  assert.equal(all.expectancy, 1.25);
  assert.equal(all.profitFactor, 9 / 6.5);
  assert.equal(all.percentProfitable, 0.5);
  assert.equal(all.averageProfit, 9);
  assert.equal(all.averageLoss, 6.5);
  assert.equal(all.averageProfitToLoss, 9 / 6.5);
  // All = Long + Short.
  assert.equal(all.netProfit, long.netProfit + short.netProfit);
  assert.equal(all.grossProfit, long.grossProfit + short.grossProfit);
  assert.equal(all.commissionPaid, long.commissionPaid + short.commissionPaid);
  // A winner without a loser: infinite profit factor; a loser without a winner: 0.
  assert.equal(long.profitFactor, Number.POSITIVE_INFINITY);
  assert.equal(short.profitFactor, 0);
  assert.equal(short.largestProfit, null);
  assert.equal(short.largestLoss?.amount, 6.5);
});

test("a run without trades has no defined ratios", () => {
  const { columns, buyAndHold } = backtestReport(result([]));
  assert.equal(columns.all.totalTrades, 0);
  assert.equal(columns.all.profitFactor, null);
  assert.equal(columns.all.expectancy, null);
  assert.equal(columns.all.percentProfitable, null);
  assert.equal(columns.all.averageBarsInTrades, null);
  assert.equal(buyAndHold, null);
});

test("an even trade counts as a trade but neither as a winner nor a loser", () => {
  const { columns } = backtestReport(
    result([
      position(
        1,
        "long",
        [fill(1, "buy", 1, 100, 0, null), fill(2, "sell", 1, 101, 2, 1)],
        1,
        1,
        2
      ),
    ])
  );
  assert.equal(columns.all.totalTrades, 1);
  assert.equal(columns.all.evenTrades, 1);
  assert.equal(columns.all.winners, 0);
  assert.equal(columns.all.losers, 0);
  assert.equal(columns.all.averageBarsInTrades, 2);
});

test("the largest profit share uses the equity before the trade in close order", () => {
  // The short opens second but closes first with +50; the long then closes with +200.
  const report = backtestReport(
    result([
      position(
        1,
        "long",
        [fill(1, "buy", 1, 100, 0, null), fill(4, "sell", 1, 300, 8, 200)],
        200,
        0,
        8
      ),
      position(
        2,
        "short",
        [fill(2, "sell", 1, 100, 1, null), fill(3, "buy", 1, 50, 2, 50)],
        50,
        0,
        2
      ),
    ])
  );
  assert.deepEqual(report.columns.all.largestProfit, {
    number: 1,
    amount: 200,
    equityFraction: 200 / 1050,
  });
  assert.equal(report.columns.all.averageBarsInWinners, (8 + 1) / 2);
});

test("buy and hold buys the initial capital at the first fill of trade 1", () => {
  const report = backtestReport(
    result(
      [
        position(
          1,
          "long",
          [fill(1, "buy", 1, 100, 0, null), fill(2, "sell", 1, 110, 4, 10)],
          10,
          0,
          4
        ),
      ],
      { closes: [100, 105, 120] }
    )
  );
  assert.ok(report.buyAndHold !== null);
  assert.equal(report.buyAndHold.entryPrice, 100);
  assert.equal(report.buyAndHold.exitPrice, 120);
  assert.ok(Math.abs(report.buyAndHold.gain - 0.2) < 1e-12);
  assert.equal(report.buyAndHold.pnl, 1000 * report.buyAndHold.gain);
  assert.equal(report.buyAndHold.outperformance, 10 - report.buyAndHold.pnl);
});

test("buy and hold of a seeded run buys at the bot's entry price, not at the first forecast fill", () => {
  const bot: BacktestPosition = {
    ...position(
      1,
      "long",
      [fill(1, "sell", 2, 100, 1, 20), fill(2, "sell", 2, 110, 4, 40)],
      60,
      0,
      4
    ),
    seed: { opened_at: START - 5 * MINUTE, qty: 4, entry_price: 90 },
  };
  const report = backtestReport(result([bot], { closes: [100, 105, 120] }));
  assert.ok(report.buyAndHold !== null);
  assert.equal(report.buyAndHold.entryPrice, 90);
  assert.equal(report.buyAndHold.exitPrice, 120);
  assert.ok(Math.abs(report.buyAndHold.gain - 1 / 3) < 1e-12);
  assert.equal(report.buyAndHold.outperformance, 60 - report.buyAndHold.pnl);
});

test("history and forecast add up to the total", () => {
  const run = winnerAndLoser();
  const parts = backtestReportParts({
    summary: run.summary,
    forecast_boundary: {
      time: at(4),
      history: { profit: 10, fee: 1.25, volume: 400 },
      open_positions: [
        { side: "short", qty: 2, entry_price: 105, unrealized_pnl: -4 },
      ],
    },
  });
  assert.ok(parts.forecast !== null);
  assert.deepEqual(parts.history, {
    netProfit: 8.75,
    commissionPaid: 1.25,
    volume: 400,
  });
  assert.equal(parts.forecast.netProfit, -6.25);
  assert.equal(
    parts.history.netProfit + parts.forecast.netProfit,
    parts.total.netProfit
  );
  assert.equal(
    parts.history.volume + parts.forecast.volume,
    parts.total.volume
  );
  assert.equal(parts.openAtOrigin?.length, 1);

  const whole = backtestReportParts(run);
  assert.equal(whole.forecast, null);
  assert.equal(whole.openAtOrigin, null);
  assert.deepEqual(whole.history, whole.total);
});

test("max contracts held per side and for overlapping long and short positions", () => {
  const report = backtestReport(
    result([
      position(
        1,
        "long",
        [
          fill(1, "buy", 1, 100, 0, null),
          fill(2, "buy", 1, 99, 1, null),
          fill(4, "sell", 1, 101, 3, 1.5),
          fill(5, "buy", 2, 100, 4, null),
          fill(7, "sell", 3, 102, 6, 5),
        ],
        6.5,
        0,
        6
      ),
      position(
        2,
        "short",
        [fill(3, "sell", 4, 100, 2, null), fill(6, "buy", 4, 99, 5, 4)],
        4,
        0,
        5
      ),
    ])
  );
  assert.equal(report.columns.long.maxContractsHeld, 3);
  assert.equal(report.columns.short.maxContractsHeld, 4);
  // After fill 5: long 3 + short 4.
  assert.equal(report.columns.all.maxContractsHeld, 7);
});

test("max contracts held counts every fill of a position with more than 1,000 fills", () => {
  const orders: BacktestPositionOrder[] = [];
  for (let index = 0; index < 1500; index += 1) {
    orders.push(fill(index + 1, "buy", 1, 100, 0, null));
  }
  orders.push(fill(1501, "sell", 1500, 101, 6, 1500));
  const report = backtestReport(
    result([
      position(1, "long", orders, 1500, 0, 6),
      position(
        2,
        "short",
        [fill(5000, "sell", 1, 100, 1, null), fill(5001, "buy", 1, 99, 2, 1)],
        1,
        0,
        2
      ),
    ])
  );
  assert.equal(report.columns.long.maxContractsHeld, 1500);
  assert.equal(report.columns.short.maxContractsHeld, 1);
  // Fills 5000 and 5001 follow the long close in fill order.
  assert.equal(report.columns.all.maxContractsHeld, 1500);
});

test("max contracts held starts from the bot's seeded quantity", () => {
  // The seeded long of 10 is first reduced by the run, then added to.
  const bot: BacktestPosition = {
    ...position(
      1,
      "long",
      [
        fill(1, "sell", 4, 100, 1, 40),
        fill(3, "buy", 2, 95, 3, null),
        fill(5, "sell", 8, 100, 6, 70),
      ],
      110,
      0,
      6
    ),
    seed: { opened_at: START - 5 * MINUTE, qty: 10, entry_price: 90 },
  };
  const report = backtestReport(
    result([
      bot,
      position(
        2,
        "short",
        [fill(2, "sell", 3, 100, 2, null), fill(4, "buy", 3, 98, 4, 6)],
        6,
        0,
        4
      ),
    ])
  );
  assert.equal(report.columns.long.maxContractsHeld, 10);
  assert.equal(report.columns.short.maxContractsHeld, 3);
  // After fill 3: long 8 + short 3.
  assert.equal(report.columns.all.maxContractsHeld, 11);
});
