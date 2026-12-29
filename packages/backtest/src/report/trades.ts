/**
 * The trades of a browser result, as TradingView's list of trades: one trade
 * per position (`BacktestPosition`), numbered by the position id (its opening
 * order). A position may have many entry and exit fills (grid); a fill with
 * `realized_pnl === null` is an entry, the others are exits. A browser
 * result lists every fill of every position. A seeded position (`seed`, the
 * bot's position a seeded run started with) has no fill for the bot's part:
 * its trade enters at the bot's open time, and its entry price and size
 * include the bot's quantity at the bot's entry price.
 */
import type { PositionSide } from "@ltx-lab/engine";

import type {
  BacktestColumn,
  BacktestPosition,
  BacktestPositionOrder,
  BacktestResult,
} from "../result";

/** The entry of a trade: its first fill and the volume-weighted entry price. */
export type BacktestTradeEntry = {
  /** Milliseconds of the first fill; the bot's open time for a seeded trade. */
  time: number;
  /** The first fill's note, else its mark; null for a seeded trade. */
  signal: string | null;
  /** Σ entry amount / Σ entry quantity; null without entry quantity. */
  price: number | null;
};

/** The exit of a closed trade: its last fill and the volume-weighted exit price. */
export type BacktestTradeExit = {
  /** Milliseconds of the closing fill; null for a position without fills. */
  time: number | null;
  /** The closing fill's note, else its mark. */
  signal: string | null;
  /** Σ exit amount / Σ exit quantity; null without exit quantity. */
  price: number | null;
};

export type BacktestTrade = {
  /** The trade number: the position id (opening order). */
  number: number;
  side: PositionSide;
  /** The trade continues the bot's position a seeded run started with. */
  seeded: boolean;
  entry: BacktestTradeEntry;
  /** Null while the position is open (never in a finished run). */
  exit: BacktestTradeExit | null;
  /** Σ entry quantity. */
  size: number;
  /** Σ entry amount (quote currency). */
  value: number;
  /** `total_profit − fee`. */
  netPnl: number;
  /** `netPnl / value`; null without a positive value. */
  netReturn: number | null;
  /** The position's fees. */
  commission: number;
  /** The position's highest net PnL at exits and bar closes. */
  maxPnl: number;
  /** The position's lowest net PnL at exits and bar closes. */
  minPnl: number;
  /** Net PnL of every trade closed up to this one (close order); null while open. */
  cumulativePnl: number | null;
  /** `netPnl` / the equity before the trade (initial capital + earlier closes); null while open. */
  equityFraction: number | null;
  /** Run bars from the opening bar to the closing bar; null while open. */
  bars: number | null;
};

/** A closed trade with its place in the close order. */
export type BacktestClosedTrade = {
  position: BacktestPosition;
  /** Net PnL of the trades closed before it (initial capital not included). */
  netBefore: number;
};

/** `total_profit − fee`: the net PnL of a position after commission. */
export function positionNetPnl(position: BacktestPosition): number {
  return position.total_profit - position.fee;
}

/** An entry fill opens or adds to its position; an exit fill reduces or closes it. */
export function isEntry(fill: BacktestPositionOrder): boolean {
  return fill.realized_pnl === null;
}

/**
 * Σ quantity and Σ amount of the entry (or exit) fills; the entries of a
 * seeded position start with the bot's quantity at its entry price.
 */
function fillTotals(
  position: Pick<BacktestPosition, "orders" | "seed">,
  entries: boolean
): { quantity: number; amount: number } {
  const seed = entries ? (position.seed ?? null) : null;
  let quantity = seed === null ? 0 : seed.qty;
  let amount = seed === null ? 0 : seed.qty * seed.entry_price;
  for (const fill of position.orders) {
    if (isEntry(fill) === entries) {
      quantity += Math.abs(fill.qty);
      amount += fill.amount;
    }
  }
  return { quantity, amount };
}

function fillSignal(fill: BacktestPositionOrder | undefined): string | null {
  return fill?.note ?? fill?.mark ?? null;
}

/** Index of the first of the ascending `times` at or after `time`. */
function barIndex(times: BacktestColumn, time: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const value = times[middle];
    if (value !== undefined && value < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * Run bars (the quality's candles) from the bar of the opening fill to the
 * bar of the closing fill.
 */
export function tradeBars(
  result: Pick<BacktestResult, "candles">,
  position: Pick<BacktestPosition, "bar_time" | "closed_bar_time">
): number | null {
  if (position.closed_bar_time === null) {
    return null;
  }
  const times = result.candles.timestamp;
  return (
    barIndex(times, position.closed_bar_time) -
    barIndex(times, position.bar_time)
  );
}

/** The id of the closing fill. */
function closingFillId(position: BacktestPosition): number {
  return (
    position.orders[position.orders.length - 1]?.id ?? Number.POSITIVE_INFINITY
  );
}

/**
 * The closed positions in close order (closing bar, then closing fill id,
 * then position id), each with the net PnL of the trades closed before it.
 */
export function closedTrades(
  result: Pick<BacktestResult, "positions">
): BacktestClosedTrade[] {
  const closed = result.positions
    .filter((position) => position.closed_bar_time !== null)
    .map((position) => ({
      position,
      closedBar: position.closed_bar_time ?? 0,
      closingFill: closingFillId(position),
    }))
    .sort(
      (left, right) =>
        left.closedBar - right.closedBar ||
        (left.closingFill === right.closingFill
          ? 0
          : left.closingFill < right.closingFill
            ? -1
            : 1) ||
        left.position.id - right.position.id
    );
  let net = 0;
  return closed.map(({ position }) => {
    const trade = { position, netBefore: net };
    net += positionNetPnl(position);
    return trade;
  });
}

/** `amount / capital`; null without capital. */
export function capitalShare(amount: number, capital: number): number | null {
  return capital > 0 ? amount / capital : null;
}

/** `total / quantity`; null without quantity. */
function averagePrice(totals: {
  quantity: number;
  amount: number;
}): number | null {
  return totals.quantity > 0 ? totals.amount / totals.quantity : null;
}

/** The trade rows of a result, in trade-number order. */
export function backtestTrades(result: BacktestResult): BacktestTrade[] {
  const capital = result.summary.margin;
  const closed = new Map(
    closedTrades(result).map((trade) => [trade.position.id, trade])
  );
  return [...result.positions]
    .sort((left, right) => left.id - right.id)
    .map((position): BacktestTrade => {
      const first = position.orders[0];
      const last = position.orders[position.orders.length - 1];
      const seed = position.seed ?? null;
      const entries = fillTotals(position, true);
      const exits = fillTotals(position, false);
      const netPnl = positionNetPnl(position);
      const value = entries.amount;
      const closedTrade = closed.get(position.id);
      return {
        number: position.id,
        side: position.side,
        seeded: seed !== null,
        entry: {
          time:
            seed === null
              ? (first?.update_at ?? position.bar_time)
              : seed.opened_at,
          signal: seed === null ? fillSignal(first) : null,
          price: averagePrice(entries),
        },
        exit:
          closedTrade === undefined
            ? null
            : {
                time: last?.update_at ?? null,
                signal: fillSignal(last),
                price: averagePrice(exits),
              },
        size: entries.quantity,
        value,
        netPnl,
        netReturn: value > 0 ? netPnl / value : null,
        commission: position.fee,
        maxPnl: position.max_profit,
        minPnl: position.max_loss,
        cumulativePnl:
          closedTrade === undefined ? null : closedTrade.netBefore + netPnl,
        equityFraction:
          closedTrade === undefined
            ? null
            : capitalShare(netPnl, capital + closedTrade.netBefore),
        bars: tradeBars(result, position),
      };
    });
}
