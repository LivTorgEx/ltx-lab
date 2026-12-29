/**
 * The labelled rows of the strategy report's Performance and Trades analysis
 * tables, in TradingView's order with the rows our result cannot give left
 * out. Both apps render these rows, so they show the same figures.
 */
import type {
  BacktestColumnStats,
  BacktestExtremeTrade,
  BacktestReport,
  BacktestReportColumn,
} from "./report";
import { capitalShare } from "./trades";

/** One cell value; how it is written is the app's choice. */
export type BacktestMetricValue =
  | {
      kind: "money";
      value: number;
      /** Written with a sign ("+" / "−"). */
      signed: boolean;
      /** Second line: the amount as a share of the initial capital; null for none. */
      capitalFraction: number | null;
    }
  | { kind: "percent"; value: number; signed: boolean }
  | { kind: "count"; value: number }
  /** Infinity allowed (a profit factor without a loss). */
  | { kind: "ratio"; value: number }
  | { kind: "quantity"; value: number }
  | { kind: "bars"; value: number };

export type BacktestMetricRow = {
  /** TradingView's label. */
  label: string;
  /** `all`: only the All column has a value; the Long and Short cells stay empty. */
  columns: "all" | "sides";
  /** Null: not defined ("—"). */
  values: { readonly [C in BacktestReportColumn]: BacktestMetricValue | null };
};

/**
 * Fees paid (`fee`: the paid amount, positive) as a cell value: a signed
 * amount below zero, the cost they are. No fee is 0, not −0.
 */
export function backtestFeeMetric(fee: number): BacktestMetricValue {
  return { kind: "money", value: 0 - fee, signed: true, capitalFraction: null };
}

/**
 * How `BacktestReport.totalPnl` is calculated, in plain words, for the help
 * text of the Total PnL figure.
 */
export const BACKTEST_TOTAL_PNL_DESCRIPTION =
  "Total PnL = the realized PnL of every position before fees, minus every fee paid. " +
  "Each fill pays quantity × price × the market or limit fee rate. " +
  "Positions still open at the end of the run are closed at the last candle's close with the market fee. " +
  "Funding is not included. " +
  "The percentage is Total PnL ÷ the initial capital (the bot margin).";

type CellValue = (stats: BacktestColumnStats) => BacktestMetricValue | null;

function sideRow(
  label: string,
  report: BacktestReport,
  cell: CellValue
): BacktestMetricRow {
  const values = {
    all: cell(report.columns.all),
    long: cell(report.columns.long),
    short: cell(report.columns.short),
  };
  return { label, columns: "sides", values };
}

function allRow(
  label: string,
  value: BacktestMetricValue | null
): BacktestMetricRow {
  return {
    label,
    columns: "all",
    values: { all: value, long: null, short: null },
  };
}

function money(
  value: number | null,
  signed: boolean,
  capital: number | null
): BacktestMetricValue | null {
  if (value === null) {
    return null;
  }
  return {
    kind: "money",
    value,
    signed,
    capitalFraction: capital === null ? null : capitalShare(value, capital),
  };
}

function percent(
  value: number | null,
  signed: boolean
): BacktestMetricValue | null {
  return value === null ? null : { kind: "percent", value, signed };
}

function count(value: number): BacktestMetricValue {
  return { kind: "count", value };
}

function ratio(value: number | null): BacktestMetricValue | null {
  return value === null ? null : { kind: "ratio", value };
}

function bars(value: number | null): BacktestMetricValue | null {
  return value === null ? null : { kind: "bars", value };
}

/** `numerator / extreme.amount`; null without the extreme or with a zero amount. */
function shareOf(
  numerator: number,
  extreme: BacktestExtremeTrade | null
): number | null {
  return extreme === null || extreme.amount === 0
    ? null
    : numerator / extreme.amount;
}

/** `extreme.amount / total`; null without the extreme or with a zero total. */
function extremeShare(
  extreme: BacktestExtremeTrade | null,
  total: number
): number | null {
  return extreme === null || total === 0 ? null : extreme.amount / total;
}

/** The Performance rows (TradingView's Performance tab). */
export function backtestPerformanceRows(
  report: BacktestReport
): BacktestMetricRow[] {
  const capital = report.initialCapital;
  const buyAndHold = report.buyAndHold;
  return [
    allRow("Initial capital", money(capital, false, null)),
    sideRow("Net profit", report, (stats) =>
      money(stats.netProfit, true, capital)
    ),
    sideRow("Gross profit", report, (stats) =>
      money(stats.grossProfit, false, capital)
    ),
    sideRow("Gross loss", report, (stats) =>
      money(stats.grossLoss, false, capital)
    ),
    sideRow("Profit factor", report, (stats) => ratio(stats.profitFactor)),
    sideRow("Expectancy", report, (stats) =>
      money(stats.expectancy, true, null)
    ),
    sideRow("Commission paid", report, (stats) =>
      backtestFeeMetric(stats.commissionPaid)
    ),
    allRow(
      "Buy and hold PnL",
      buyAndHold === null ? null : money(buyAndHold.pnl, true, capital)
    ),
    allRow("Buy and hold % gain", percent(buyAndHold?.gain ?? null, true)),
    allRow(
      "Strategy outperformance",
      buyAndHold === null
        ? null
        : money(buyAndHold.outperformance, true, capital)
    ),
    sideRow("Max contracts held", report, (stats) => ({
      kind: "quantity",
      value: stats.maxContractsHeld,
    })),
    sideRow("Return on initial capital", report, (stats) =>
      percent(capitalShare(stats.netProfit, capital), true)
    ),
    allRow(
      "Max run-up (close-to-close)",
      money(report.maxRunUp.amount, false, capital)
    ),
    allRow(
      "Max drawdown (close-to-close)",
      money(report.maxDrawdown.amount, false, capital)
    ),
    sideRow("Net PnL as % of largest loss", report, (stats) =>
      percent(shareOf(stats.netProfit, stats.largestLoss), true)
    ),
    sideRow("Largest profit as % of gross profit", report, (stats) =>
      percent(extremeShare(stats.largestProfit, stats.grossProfit), false)
    ),
    sideRow("Largest loss as % of gross loss", report, (stats) =>
      percent(extremeShare(stats.largestLoss, stats.grossLoss), false)
    ),
  ];
}

/** The Trades analysis rows (TradingView's Trades analysis tab). */
export function backtestTradesAnalysisRows(
  report: BacktestReport
): BacktestMetricRow[] {
  const capital = report.initialCapital;
  return [
    sideRow("Total trades", report, (stats) => count(stats.totalTrades)),
    sideRow("Total winners", report, (stats) => count(stats.winners)),
    sideRow("Total losers", report, (stats) => count(stats.losers)),
    sideRow("Even trades", report, (stats) => count(stats.evenTrades)),
    sideRow("Percent profitable", report, (stats) =>
      percent(stats.percentProfitable, false)
    ),
    sideRow("Expectancy", report, (stats) =>
      money(stats.expectancy, true, capital)
    ),
    sideRow("Average profit", report, (stats) =>
      money(stats.averageProfit, false, capital)
    ),
    sideRow("Average loss", report, (stats) =>
      money(stats.averageLoss, false, capital)
    ),
    sideRow("Average profit / average loss", report, (stats) =>
      ratio(stats.averageProfitToLoss)
    ),
    sideRow("Largest profit", report, (stats) =>
      money(stats.largestProfit?.amount ?? null, false, null)
    ),
    sideRow("Largest profit %", report, (stats) =>
      percent(stats.largestProfit?.equityFraction ?? null, false)
    ),
    sideRow("Largest loss", report, (stats) =>
      money(stats.largestLoss?.amount ?? null, false, null)
    ),
    sideRow("Largest loss %", report, (stats) =>
      percent(stats.largestLoss?.equityFraction ?? null, false)
    ),
    sideRow("Average bars in trades", report, (stats) =>
      bars(stats.averageBarsInTrades)
    ),
    sideRow("Average bars in winners", report, (stats) =>
      bars(stats.averageBarsInWinners)
    ),
    sideRow("Average bars in losers", report, (stats) =>
      bars(stats.averageBarsInLosers)
    ),
  ];
}
