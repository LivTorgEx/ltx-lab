/**
 * What a bot program reads from its host, and the host state the action rules
 * work on (Rust `strategy_program` schemas and the live bot state).
 *
 * The runner keeps the bot state (configuration, positions, active orders)
 * and exposes it through `BotHost`. The engine reads it to build
 * `$.bot.config`, to answer `position.get(direction)` and to resolve the
 * pending entry of `position.cancel` / `position.update_entry_price`.
 *
 * Money and sizing values of the configuration are decimals, because the
 * sizing math is decimal (live). Position and order snapshots carry plain
 * numbers: the simulation tracks fills in f64, and programs see numbers
 * (live converts every snapshot decimal with `ApiNumber::from_decimal`).
 */
import { fail, ok } from "../value/result";
import {
  NULL_VALUE,
  booleanValue,
  finiteNumber,
  objectValue,
  stringValue,
} from "../value/value";
import type { Decimal } from "../value/decimal";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";

/** A concrete position side (hedge mode: one position per side). */
export type PositionSide = "long" | "short";

/** The bot direction or a signal direction. */
export type BotDirection = PositionSide | "both";

export type OrderSide = "buy" | "sell";

export const POSITION_SIDES: readonly PositionSide[] = ["long", "short"];

/** The order side that opens or adds to a position of `side`. */
export function openSide(side: PositionSide): OrderSide {
  return side === "long" ? "buy" : "sell";
}

/** The order side that reduces or closes a position of `side`. */
export function closeSide(side: PositionSide): OrderSide {
  return side === "long" ? "sell" : "buy";
}

/**
 * Margins set by `position.set_margin`, per side. `null` means the side uses
 * the bot margin.
 */
export type PositionMargins = {
  readonly long: Decimal | null;
  readonly short: Decimal | null;
};

export const NO_POSITION_MARGINS: PositionMargins = {
  long: null,
  short: null,
};

/** `position.set_margin(direction, margin)`; the margin is already rounded. */
export type PositionMarginAction = {
  readonly side: PositionSide;
  readonly margin: Decimal;
};

/** The source of `$.bot.config` (Rust `BotProgramConfig`). */
export type BotConfig = {
  readonly direction: BotDirection;
  /** Bot margin in USD/USDT; must be positive. */
  readonly margin: Decimal;
  /** Bot leverage; a positive whole number (live `i32`). */
  readonly leverage: number;
  /**
   * Compounding accumulator for `auto_max_amount`: the net PnL (realized
   * PnL with fees and funding) of fully closed positions only. Partial
   * reductions do not change it (live compounding rule).
   */
  readonly realizedPnl: Decimal;
  readonly positionMargins: PositionMargins;
};

/** Symbol metadata of the run, from the run request. */
export type BotSymbol = {
  readonly symbolKey: string;
  readonly priceTickSize: Decimal;
  readonly qtyStepSize: Decimal;
  readonly minOrderQty: Decimal | null;
  readonly maxOrderQty: Decimal | null;
  readonly minNotional: Decimal | null;
};

/**
 * One position as programs see it (`position.get`, `@on_position_*`), Rust
 * `BotPositionSnapshot`. `quantity` is the absolute size.
 */
export type BotPositionSnapshot = {
  readonly side: PositionSide;
  readonly closed: boolean;
  readonly quantity: number;
  readonly entryPrice: number;
  readonly pnl: number | null;
  readonly unrealizedPnl: number | null;
  readonly realizedPnl: number | null;
  readonly fee: number | null;
  readonly fundingFee: number | null;
  readonly leverage: number | null;
  /** Milliseconds of the last change. */
  readonly updatedAt: number | null;
};

/** What created an active order. */
export type BotOrderOrigin = "position_open" | "order_place" | "grid";

/** Statuses of an order that is still working. */
export type ActiveOrderStatus = "new" | "partially_filled";

/** One active (not yet filled or cancelled) order of the bot. */
export type BotOrderSnapshot = {
  /** The program mark (`position.open` / `order.place`) or the grid mark. */
  readonly mark: string;
  readonly origin: BotOrderOrigin;
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  readonly orderType: "limit" | "stop_market";
  readonly status: ActiveOrderStatus;
  /** Limit price, or the trigger price of a stop-market order. */
  readonly price: number;
  readonly quantity: number;
  readonly filledQuantity: number;
  readonly reduceOnly: boolean;
};

/**
 * The bot state a runner exposes to the engine. Every read returns the state
 * at the moment of the call; the engine never changes it.
 */
export interface BotHost {
  readonly symbol: BotSymbol;
  /** The bot configuration, including margins kept from `position.set_margin`. */
  config(): BotConfig;
  /** Positions the bot holds (at most one per side). */
  positions(): readonly BotPositionSnapshot[];
  /** Active orders of the bot. */
  orders(): readonly BotOrderSnapshot[];
  /** The price programs see as `current_price`; null before the first price. */
  currentPrice(): number | null;
}

function numberOrNull(value: number | null): Value {
  if (value === null) {
    return NULL_VALUE;
  }
  return finiteNumber(value) ?? NULL_VALUE;
}

/**
 * The program view of a position (Rust `bot_position_snapshot_value`):
 * `side`, `direction` (the same text), `closed`, `quantity`, `entry_price`,
 * `pnl`, `unrealized_pnl`, `realized_pnl`, `fee`, `funding_fee`, `leverage`
 * and `updated_at`, in that order. A missing or non-finite number is null.
 */
export function positionSnapshotValue(position: BotPositionSnapshot): Value {
  const side = stringValue(position.side);
  return objectValue([
    ["side", side],
    ["direction", side],
    ["closed", booleanValue(position.closed)],
    ["quantity", numberOrNull(Math.abs(position.quantity))],
    ["entry_price", numberOrNull(position.entryPrice)],
    ["pnl", numberOrNull(position.pnl)],
    ["unrealized_pnl", numberOrNull(position.unrealizedPnl)],
    ["realized_pnl", numberOrNull(position.realizedPnl)],
    ["fee", numberOrNull(position.fee)],
    ["funding_fee", numberOrNull(position.fundingFee)],
    ["leverage", numberOrNull(position.leverage)],
    ["updated_at", numberOrNull(position.updatedAt)],
  ]);
}

/**
 * The configuration after `position.set_margin` results are kept for later
 * evaluations (live `BotTaskState::apply_position_margins`): later margins
 * of a side replace earlier ones.
 */
export function applyPositionMargins(
  config: BotConfig,
  margins: readonly PositionMarginAction[]
): BotConfig {
  if (margins.length === 0) {
    return config;
  }
  let long = config.positionMargins.long;
  let short = config.positionMargins.short;
  for (const action of margins) {
    if (action.side === "long") {
      long = action.margin;
    } else {
      short = action.margin;
    }
  }
  return { ...config, positionMargins: { long, short } };
}

/** The actions that work on the pending entry of a side. */
export type PendingEntryFunction =
  | "position.cancel"
  | "position.update_entry_price";

/**
 * The single pending entry of `side` (live `managed_entries_for_direction`):
 * an active order placed by `position.open` on the opening side of that
 * position. No entry, or more than one, is an error that aborts the action
 * batch.
 */
export function pendingEntry(
  orders: readonly BotOrderSnapshot[],
  side: PositionSide,
  functionName: PendingEntryFunction
): ValueResult<BotOrderSnapshot> {
  const entries = orders.filter(
    (order) =>
      order.origin === "position_open" &&
      order.positionSide === side &&
      order.side === openSide(side)
  );
  const [entry] = entries;
  if (entry === undefined) {
    return fail(`${functionName} found no pending ${side} entry`);
  }
  if (entries.length > 1) {
    return fail(`${functionName} found multiple pending ${side} entries`);
  }
  return ok(entry);
}
