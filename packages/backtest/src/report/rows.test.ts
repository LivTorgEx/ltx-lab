// The labelled Performance and Trades analysis rows of a strategy report.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { BacktestColumnStats, BacktestReport } from "./report";
import {
  backtestFeeMetric,
  backtestPerformanceRows,
  backtestTradesAnalysisRows,
  type BacktestMetricRow,
} from "./rows";

function stats(overrides: Partial<BacktestColumnStats>): BacktestColumnStats {
  return {
    totalTrades: 0,
    winners: 0,
    losers: 0,
    evenTrades: 0,
    netProfit: 0,
    grossProfit: 0,
    grossLoss: 0,
    commissionPaid: 0,
    profitFactor: null,
    expectancy: null,
    percentProfitable: null,
    averageProfit: null,
    averageLoss: null,
    averageProfitToLoss: null,
    largestProfit: null,
    largestLoss: null,
    averageBarsInTrades: null,
    averageBarsInWinners: null,
    averageBarsInLosers: null,
    maxContractsHeld: 0,
    ...overrides,
  };
}

/** A long winner of +90 and a short loser of −40 on an initial capital of 1 000. */
function report(): BacktestReport {
  const long = stats({
    totalTrades: 1,
    winners: 1,
    netProfit: 90,
    grossProfit: 90,
    commissionPaid: 1,
    profitFactor: Number.POSITIVE_INFINITY,
    largestProfit: { number: 1, amount: 90, equityFraction: 0.09 },
    maxContractsHeld: 2,
  });
  const short = stats({
    totalTrades: 1,
    losers: 1,
    netProfit: -40,
    grossLoss: 40,
    commissionPaid: 1,
    profitFactor: 0,
    largestLoss: { number: 2, amount: 40, equityFraction: 0.04 },
    maxContractsHeld: 1,
  });
  const all = stats({
    totalTrades: 2,
    winners: 1,
    losers: 1,
    netProfit: 50,
    grossProfit: 90,
    grossLoss: 40,
    commissionPaid: 2,
    profitFactor: 2.25,
    largestProfit: long.largestProfit,
    largestLoss: short.largestLoss,
    maxContractsHeld: 3,
  });
  return {
    initialCapital: 1000,
    totalPnl: 50,
    columns: { all, long, short },
    maxRunUp: { amount: 100, capitalFraction: 0.1 },
    maxDrawdown: { amount: 60, capitalFraction: 0.06 },
    buyAndHold: {
      entryPrice: 100,
      exitPrice: 110,
      gain: 0.1,
      pnl: 100,
      outperformance: -50,
    },
    trades: [],
    parts: {
      history: { netProfit: 50, commissionPaid: 2, volume: 5000 },
      openAtOrigin: null,
      forecast: null,
      total: { netProfit: 50, commissionPaid: 2, volume: 5000 },
    },
  };
}

function row(
  rows: readonly BacktestMetricRow[],
  label: string
): BacktestMetricRow {
  const found = rows.find((item) => item.label === label);
  assert.ok(found !== undefined, label);
  return found;
}

test("run figures fill only the All column", () => {
  const rows = backtestPerformanceRows(report());
  for (const label of [
    "Initial capital",
    "Buy and hold PnL",
    "Max drawdown (close-to-close)",
  ]) {
    const { columns, values } = row(rows, label);
    assert.equal(columns, "all");
    assert.equal(values.long, null);
    assert.equal(values.short, null);
  }
  assert.deepEqual(row(rows, "Max drawdown (close-to-close)").values.all, {
    kind: "money",
    value: 60,
    signed: false,
    capitalFraction: 0.06,
  });
  assert.deepEqual(row(rows, "Strategy outperformance").values.all, {
    kind: "money",
    value: -50,
    signed: true,
    capitalFraction: -0.05,
  });
});

test("side figures carry their share of the initial capital", () => {
  const rows = backtestPerformanceRows(report());
  assert.deepEqual(row(rows, "Net profit").values.short, {
    kind: "money",
    value: -40,
    signed: true,
    capitalFraction: -0.04,
  });
  assert.deepEqual(row(rows, "Return on initial capital").values.all, {
    kind: "percent",
    value: 0.05,
    signed: true,
  });
  assert.deepEqual(row(rows, "Profit factor").values.long, {
    kind: "ratio",
    value: Number.POSITIVE_INFINITY,
  });
});

test("ratios against a missing winner or loser are not defined", () => {
  const rows = backtestPerformanceRows(report());
  const largestLoss = row(rows, "Net PnL as % of largest loss");
  assert.equal(largestLoss.values.long, null);
  assert.deepEqual(largestLoss.values.all, {
    kind: "percent",
    value: 1.25,
    signed: true,
  });
  assert.equal(
    row(rows, "Largest profit as % of gross profit").values.short,
    null
  );
  assert.deepEqual(row(rows, "Largest loss as % of gross loss").values.short, {
    kind: "percent",
    value: 1,
    signed: false,
  });
});

test("trades analysis counts trades and leaves empty sets undefined", () => {
  const rows = backtestTradesAnalysisRows(report());
  assert.deepEqual(row(rows, "Total trades").values.all, {
    kind: "count",
    value: 2,
  });
  assert.deepEqual(row(rows, "Even trades").values.long, {
    kind: "count",
    value: 0,
  });
  assert.equal(row(rows, "Average loss").values.long, null);
  assert.equal(row(rows, "Largest profit %").values.short, null);
  assert.deepEqual(row(rows, "Largest loss %").values.all, {
    kind: "percent",
    value: 0.04,
    signed: false,
  });
});

test("commission paid is a signed amount below zero; no fee is 0", () => {
  const commission = row(backtestPerformanceRows(report()), "Commission paid");
  assert.deepEqual(commission.values.all, {
    kind: "money",
    value: -2,
    signed: true,
    capitalFraction: null,
  });
  assert.deepEqual(commission.values.short, {
    kind: "money",
    value: -1,
    signed: true,
    capitalFraction: null,
  });
  const none = backtestFeeMetric(0);
  assert.ok(none.kind === "money" && Object.is(none.value, 0));
});
