/**
 * The strategy report of a browser result (TradingView's Strategy report):
 * the figures per column (All, Long, Short), the key figures, buy and hold and
 * the history / forecast parts. Pure; reads only the result.
 *
 * - One trade = one position (closed positions only; a finished run closes
 *   every position at its end).
 * - Initial capital = the bot margin (`summary.margin`).
 * - Net PnL of a trade = `total_profit − fee`; winners have a net PnL above 0,
 *   losers below 0, even trades exactly 0.
 * - Fractions are fractions (0.03 = 3 %); `null` means "not defined".
 */
import type { PositionSide } from "@ltx-lab/engine";

import type {
  BacktestForecastOpenPosition,
  BacktestPosition,
  BacktestResult,
  BacktestSummary,
} from "../result";
import { closeToCloseExtremes, type BacktestEquityExtreme } from "./drawdown";
import {
  backtestTrades,
  capitalShare,
  closedTrades,
  positionNetPnl,
  tradeBars,
  type BacktestClosedTrade,
  type BacktestTrade,
} from "./trades";

/** A report column: every trade, or the trades of one side. */
export type BacktestReportColumn = "all" | PositionSide;

/** The largest profit or loss of a column. */
export type BacktestExtremeTrade = {
  /** The trade number (position id). */
  number: number;
  /** `|net PnL|`. */
  amount: number;
  /** `|net PnL|` / the equity before the trade; null without equity. */
  equityFraction: number | null;
};

/** The figures of one column. */
export type BacktestColumnStats = {
  totalTrades: number;
  winners: number;
  losers: number;
  evenTrades: number;
  netProfit: number;
  /** Σ net PnL of the winners. */
  grossProfit: number;
  /** |Σ net PnL of the losers|. */
  grossLoss: number;
  commissionPaid: number;
  /** `grossProfit / grossLoss`; Infinity with profit and no loss; null with neither. */
  profitFactor: number | null;
  /** `netProfit / totalTrades`. */
  expectancy: number | null;
  /** `winners / totalTrades` (fraction). */
  percentProfitable: number | null;
  averageProfit: number | null;
  /** Magnitude. */
  averageLoss: number | null;
  averageProfitToLoss: number | null;
  largestProfit: BacktestExtremeTrade | null;
  largestLoss: BacktestExtremeTrade | null;
  averageBarsInTrades: number | null;
  averageBarsInWinners: number | null;
  averageBarsInLosers: number | null;
  maxContractsHeld: number;
};

/** Initial capital bought at the first trade's entry and held to the last close. */
export type BacktestBuyAndHold = {
  /** The bot's entry price when trade 1 is seeded, else its first fill's price. */
  entryPrice: number;
  /** Close of the last simulated bar. */
  exitPrice: number;
  /** `exitPrice / entryPrice − 1` (fraction). */
  gain: number;
  /** `initial capital × gain`. */
  pnl: number;
  /** Total PnL − `pnl`. */
  outperformance: number;
};

/** Net PnL, commission and volume of one part of the run. */
export type BacktestPartFigures = {
  netProfit: number;
  commissionPaid: number;
  volume: number;
};

/**
 * The run in its parts: the real history up to the forecast boundary
 * (`BacktestForecastBoundary`) and the drawn forecast after it (history +
 * forecast = total). Without a forecast the whole run is the history.
 */
export type BacktestReportParts = {
  history: BacktestPartFigures;
  /** Positions open at the forecast boundary; null without a forecast. */
  openAtOrigin: readonly BacktestForecastOpenPosition[] | null;
  /** Null without a forecast. */
  forecast: BacktestPartFigures | null;
  total: BacktestPartFigures;
};

export type BacktestReport = {
  /** The bot margin. */
  initialCapital: number;
  /** `summary.profit − summary.fee`. */
  totalPnl: number;
  columns: { readonly [C in BacktestReportColumn]: BacktestColumnStats };
  maxRunUp: BacktestEquityExtreme;
  maxDrawdown: BacktestEquityExtreme;
  /** Null without a trade. */
  buyAndHold: BacktestBuyAndHold | null;
  /** Trade-number order. */
  trades: BacktestTrade[];
  parts: BacktestReportParts;
};

function average(total: number, count: number): number | null {
  return count > 0 ? total / count : null;
}

function inColumn(column: BacktestReportColumn, side: PositionSide): boolean {
  return column === "all" || column === side;
}

/** The trade of `trades` with the highest `score` (the first one on ties). */
function extremeTrade(
  trades: readonly BacktestClosedTrade[],
  score: (net: number) => number,
  capital: number
): BacktestExtremeTrade | null {
  let best: BacktestClosedTrade | null = null;
  for (const trade of trades) {
    if (
      best === null ||
      score(positionNetPnl(trade.position)) >
        score(positionNetPnl(best.position))
    ) {
      best = trade;
    }
  }
  if (best === null) {
    return null;
  }
  const amount = Math.abs(positionNetPnl(best.position));
  return {
    number: best.position.id,
    amount,
    equityFraction: capitalShare(amount, capital + best.netBefore),
  };
}

/** Mean bars of `trades`; null without one. */
function averageBars(
  result: BacktestResult,
  trades: readonly BacktestClosedTrade[]
): number | null {
  let total = 0;
  for (const { position } of trades) {
    total += tradeBars(result, position) ?? 0;
  }
  return average(total, trades.length);
}

/** The bot's quantity a seeded position starts with; 0 for a position the run opened. */
function seedQuantity(position: BacktestPosition): number {
  return position.seed?.qty ?? 0;
}

/**
 * The largest running quantity of one position: its seeded quantity, then
 * its listed fills.
 */
function positionMaxQuantity(position: BacktestPosition): number {
  let quantity = seedQuantity(position);
  let max = quantity;
  for (const fill of position.orders) {
    quantity +=
      fill.realized_pnl === null ? Math.abs(fill.qty) : -Math.abs(fill.qty);
    max = Math.max(max, quantity);
  }
  return max;
}

/**
 * The largest quantity held in a column: per side the largest running
 * quantity of any of its positions; All the largest long + short quantity at
 * the same moment (the seeded quantities held at the run start, then every
 * fill in global fill order).
 */
function maxContractsHeld(
  positions: readonly BacktestPosition[],
  column: BacktestReportColumn
): number {
  const members = positions.filter((position) =>
    inColumn(column, position.side)
  );
  if (column !== "all") {
    return members.reduce(
      (max, position) => Math.max(max, positionMaxQuantity(position)),
      0
    );
  }
  const fills = members
    .flatMap((position) => position.orders)
    .sort((left, right) => left.id - right.id);
  let held = members.reduce(
    (total, position) => total + seedQuantity(position),
    0
  );
  let max = held;
  for (const fill of fills) {
    held +=
      fill.realized_pnl === null ? Math.abs(fill.qty) : -Math.abs(fill.qty);
    max = Math.max(max, held);
  }
  return max;
}

function columnStats(
  result: BacktestResult,
  closed: readonly BacktestClosedTrade[],
  column: BacktestReportColumn
): BacktestColumnStats {
  const capital = result.summary.margin;
  const trades = closed.filter(({ position }) =>
    inColumn(column, position.side)
  );
  const winners = trades.filter(({ position }) => positionNetPnl(position) > 0);
  const losers = trades.filter(({ position }) => positionNetPnl(position) < 0);
  const sum = (items: readonly BacktestClosedTrade[]) =>
    items.reduce((total, { position }) => total + positionNetPnl(position), 0);
  const netProfit = sum(trades);
  const grossProfit = sum(winners);
  const grossLoss = Math.abs(sum(losers));
  const averageProfit = average(grossProfit, winners.length);
  const averageLoss = average(grossLoss, losers.length);
  return {
    totalTrades: trades.length,
    winners: winners.length,
    losers: losers.length,
    evenTrades: trades.length - winners.length - losers.length,
    netProfit,
    grossProfit,
    grossLoss,
    commissionPaid:
      column === "all"
        ? result.summary.fee
        : trades.reduce((total, { position }) => total + position.fee, 0),
    profitFactor:
      grossLoss > 0
        ? grossProfit / grossLoss
        : grossProfit > 0
          ? Number.POSITIVE_INFINITY
          : null,
    expectancy: average(netProfit, trades.length),
    percentProfitable: average(winners.length, trades.length),
    averageProfit,
    averageLoss,
    averageProfitToLoss:
      averageProfit !== null && averageLoss !== null && averageLoss > 0
        ? averageProfit / averageLoss
        : null,
    largestProfit: extremeTrade(winners, (net) => net, capital),
    largestLoss: extremeTrade(losers, (net) => -net, capital),
    averageBarsInTrades: averageBars(result, trades),
    averageBarsInWinners: averageBars(result, winners),
    averageBarsInLosers: averageBars(result, losers),
    maxContractsHeld: maxContractsHeld(result.positions, column),
  };
}

/**
 * Buy and hold from the entry of trade 1 (the bot's entry price for a
 * seeded trade, else its first fill) to the last simulated close.
 */
function buyAndHold(
  result: BacktestResult,
  totalPnl: number
): BacktestBuyAndHold | null {
  const first = [...result.positions].sort(
    (left, right) => left.id - right.id
  )[0];
  const entryPrice = first?.seed?.entry_price ?? first?.orders[0]?.price;
  const exitPrice = result.candles.close[result.candles.close.length - 1];
  if (
    entryPrice === undefined ||
    exitPrice === undefined ||
    !(entryPrice > 0)
  ) {
    return null;
  }
  const gain = exitPrice / entryPrice - 1;
  const pnl = result.summary.margin * gain;
  return { entryPrice, exitPrice, gain, pnl, outperformance: totalPnl - pnl };
}

function partFigures(
  part: Pick<BacktestSummary, "profit" | "fee" | "volume">
): BacktestPartFigures {
  return {
    netProfit: part.profit - part.fee,
    commissionPaid: part.fee,
    volume: part.volume,
  };
}

/** History, forecast and total of the run; forecast = summary − history. */
export function backtestReportParts(
  result: Pick<BacktestResult, "summary" | "forecast_boundary">
): BacktestReportParts {
  const { summary } = result;
  const total = partFigures(summary);
  const boundary = result.forecast_boundary;
  if (boundary === null) {
    return { history: total, openAtOrigin: null, forecast: null, total };
  }
  return {
    history: partFigures(boundary.history),
    openAtOrigin: boundary.open_positions,
    forecast: partFigures({
      profit: summary.profit - boundary.history.profit,
      fee: summary.fee - boundary.history.fee,
      volume: summary.volume - boundary.history.volume,
    }),
    total,
  };
}

/** The strategy report of `result`. */
export function backtestReport(result: BacktestResult): BacktestReport {
  const closed = closedTrades(result);
  const totalPnl = result.summary.profit - result.summary.fee;
  const { maxRunUp, maxDrawdown } = closeToCloseExtremes(result);
  return {
    initialCapital: result.summary.margin,
    totalPnl,
    columns: {
      all: columnStats(result, closed, "all"),
      long: columnStats(result, closed, "long"),
      short: columnStats(result, closed, "short"),
    },
    maxRunUp,
    maxDrawdown,
    buyAndHold: buyAndHold(result, totalPnl),
    trades: backtestTrades(result),
    parts: backtestReportParts(result),
  };
}
