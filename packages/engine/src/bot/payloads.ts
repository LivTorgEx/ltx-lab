/**
 * Event values a bot program receives (Rust `signal_to_quantflow_value`,
 * `evaluate_bot_action_handler`, the live `order_update_argument` and
 * `quantflow_position_snapshot`).
 *
 * - Signal (the argument of `@on_signal() fn on_signal(signal)`):
 *   `{symbol_key, direction, code, price, leverage, margin, values,
 *   notify_user_ids}`. `main()` runs once at start without a signal.
 * - Action (`@on_action(code)` argument): the action values object, or None.
 * - Order update (`@on_order_update(order)`): the order update fields with
 *   decimals as strings, as live serializes them; there is no mark.
 * - Position (`@on_position_opened/closed(position)`): the position snapshot,
 *   falling back to the previous state for fields a closing update clears.
 */
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import { fromJson } from "../value/json";
import {
  NULL_VALUE,
  arrayValue,
  finiteNumber,
  objectValue,
  stringValue,
} from "../value/value";
import { positionSnapshotValue } from "./host";
import type { Decimal } from "../value/decimal";
import type { JsonObject } from "../value/json";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  BotDirection,
  BotPositionSnapshot,
  OrderSide,
  PositionSide,
} from "./host";

/** A strategy signal; it runs `@on_signal() fn on_signal(signal)`. */
export type BotSignal = {
  readonly symbolKey: string;
  readonly direction: BotDirection;
  readonly code: string;
  /** The signal price; scenario signals use the bar close. */
  readonly price: number;
  readonly leverage: number | null;
  readonly margin: number | null;
  /** Signal values; numbers stay numbers and strings stay strings. */
  readonly values: JsonObject;
};

function signalNumber(value: number | null, label: string): ValueResult<Value> {
  if (value === null) {
    return ok(NULL_VALUE);
  }
  const number = finiteNumber(value);
  return number === null
    ? fail(`external signal ${label} must be finite`)
    : ok(number);
}

function jsonObjectValue(values: JsonObject): Value {
  return objectValue(
    Object.entries(values).map(([key, value]): [string, Value] => [
      key,
      fromJson(value),
    ])
  );
}

/**
 * The `signal` argument of `@on_signal() fn on_signal(signal)` (Rust
 * `signal_to_quantflow_value`).
 */
export function signalValue(signal: BotSignal): ValueResult<Value> {
  const margin = signalNumber(signal.margin, "margin");
  if (!margin.ok) {
    return margin;
  }
  const leverage = signalNumber(signal.leverage, "leverage");
  if (!leverage.ok) {
    return leverage;
  }
  const price = signalNumber(signal.price, "price");
  if (!price.ok) {
    return price;
  }
  return ok(
    objectValue([
      ["symbol_key", stringValue(signal.symbolKey)],
      ["direction", stringValue(signal.direction)],
      ["code", stringValue(signal.code)],
      ["price", price.value],
      ["leverage", leverage.value],
      ["margin", margin.value],
      ["values", jsonObjectValue(signal.values)],
      ["notify_user_ids", arrayValue([])],
    ])
  );
}

/** The `values` argument of `@on_action(code)`: an object, or None. */
export function actionValuesValue(values: JsonObject | null): Value {
  return values === null ? NULL_VALUE : jsonObjectValue(values);
}

/** Order types of an order update (live `OrderType`). */
export type OrderUpdateType =
  | "limit"
  | "market"
  | "stop"
  | "stop_limit"
  | "stop_market"
  | "take_profit"
  | "take_profit_market"
  | "trailing_stop_market";

/** Order statuses of an order update (live `TradeStatus`). */
export type OrderUpdateStatus =
  | "pending"
  | "pending_trigger"
  | "submitted"
  | "new"
  | "partially_filled"
  | "filled"
  | "canceled"
  | "expired"
  | "rejected"
  | "failed";

/** Price feeds of a trigger (live `TriggerPriceSource`). */
export type TriggerPriceSource = "last" | "mark" | "index";

/** A decimal field; a number is written as its shortest text. */
export type DecimalAmount = Decimal | number;

/** One order update (live `OrderUpdate`). */
export type BotOrderUpdate = {
  readonly exchangeOrderId: string;
  readonly clientOrderId: string | null;
  readonly symbolKey: string;
  readonly side: OrderSide;
  /** Position side of the order; `both` for one-way orders. */
  readonly positionSide: PositionSide | "both" | null;
  readonly orderType: OrderUpdateType;
  readonly status: OrderUpdateStatus;
  readonly quantity: DecimalAmount;
  readonly filledQuantity: DecimalAmount;
  /** Limit price; null when the order has no fixed price. */
  readonly price: DecimalAmount | null;
  /** Trigger price of a conditional order. */
  readonly triggerPrice: DecimalAmount | null;
  readonly triggerPriceSource: TriggerPriceSource | null;
  readonly averagePrice: DecimalAmount | null;
  readonly commission: DecimalAmount | null;
  readonly realizedProfit: DecimalAmount | null;
  /** Milliseconds of the update. */
  readonly updatedAt: number;
};

function decimalText(
  value: DecimalAmount | null,
  field: string
): ValueResult<Value> {
  if (value === null) {
    return ok(NULL_VALUE);
  }
  if (typeof value !== "number") {
    return ok(stringValue(value.toString()));
  }
  return Number.isFinite(value)
    ? ok(stringValue(formatF64(value)))
    : fail(`order update ${field} must be finite`);
}

function optionalText(value: string | null): Value {
  return value === null ? NULL_VALUE : stringValue(value);
}

/**
 * The `order` argument of `@on_order_update` (live `order_update_argument`):
 * every order update field in declaration order; decimal fields are strings
 * and absent ones are None. Fails for a non-finite number.
 */
export function orderUpdateValue(order: BotOrderUpdate): ValueResult<Value> {
  const decimals: [string, DecimalAmount | null][] = [
    ["quantity", order.quantity],
    ["filled_quantity", order.filledQuantity],
    ["price", order.price],
    ["trigger_price", order.triggerPrice],
    ["average_price", order.averagePrice],
    ["commission", order.commission],
    ["realized_profit", order.realizedProfit],
  ];
  const texts = new Map<string, Value>();
  for (const [field, value] of decimals) {
    const text = decimalText(value, field);
    if (!text.ok) {
      return text;
    }
    texts.set(field, text.value);
  }
  const updatedAt = finiteNumber(order.updatedAt);
  if (updatedAt === null) {
    return fail("order update updated_at must be finite");
  }
  const decimal = (field: string): Value => texts.get(field) ?? NULL_VALUE;
  return ok(
    objectValue([
      ["exchange_order_id", stringValue(order.exchangeOrderId)],
      ["client_order_id", optionalText(order.clientOrderId)],
      ["symbol_key", stringValue(order.symbolKey)],
      ["side", stringValue(order.side)],
      ["position_side", optionalText(order.positionSide)],
      ["order_type", stringValue(order.orderType)],
      ["status", stringValue(order.status)],
      ["quantity", decimal("quantity")],
      ["filled_quantity", decimal("filled_quantity")],
      ["price", decimal("price")],
      ["trigger_price", decimal("trigger_price")],
      ["trigger_price_source", optionalText(order.triggerPriceSource)],
      ["average_price", decimal("average_price")],
      ["commission", decimal("commission")],
      ["realized_profit", decimal("realized_profit")],
      ["updated_at", updatedAt],
    ])
  );
}

/** Position events in live dispatch order. */
export type PositionEventKind =
  | "position_opened"
  | "position_closed"
  | "position_update";

/**
 * The position handlers a quantity change runs, in live order: opened
 * (zero to non-zero) or closed (non-zero to zero), then always update.
 */
export function positionEventKinds(
  previousQuantity: number,
  quantity: number
): PositionEventKind[] {
  const opened = previousQuantity === 0 && quantity !== 0;
  const closed = previousQuantity !== 0 && quantity === 0;
  const kinds: PositionEventKind[] = [];
  if (opened) {
    kinds.push("position_opened");
  } else if (closed) {
    kinds.push("position_closed");
  }
  kinds.push("position_update");
  return kinds;
}

function orPrevious<T>(
  current: T | null,
  previous: BotPositionSnapshot | null,
  read: (snapshot: BotPositionSnapshot) => T | null
): T | null {
  if (current !== null) {
    return current;
  }
  return previous === null ? null : read(previous);
}

/**
 * The snapshot an `@on_position_*` handler receives after `update` (live
 * `quantflow_position_snapshot`). A closing update keeps the previous size,
 * entry price and money fields it no longer carries; `pnl` is realized plus
 * unrealized PnL when either is known; `closed` is set when `closed` is true
 * or the update has no size.
 */
export function positionEventSnapshot(
  update: BotPositionSnapshot,
  previous: BotPositionSnapshot | null,
  closed: boolean
): BotPositionSnapshot {
  const flat = update.quantity === 0;
  const quantity = flat
    ? previous === null
      ? 0
      : Math.abs(previous.quantity)
    : Math.abs(update.quantity);
  const entryPrice =
    update.entryPrice > 0
      ? update.entryPrice
      : previous === null
        ? 0
        : previous.entryPrice;
  const realizedPnl = orPrevious(
    update.realizedPnl,
    previous,
    (snapshot) => snapshot.realizedPnl
  );
  const unrealizedPnl = orPrevious(
    update.unrealizedPnl,
    previous,
    (snapshot) => snapshot.unrealizedPnl
  );
  const pnl =
    realizedPnl === null && unrealizedPnl === null
      ? null
      : (realizedPnl ?? 0) + (unrealizedPnl ?? 0);
  return {
    side: update.side,
    closed: closed || flat,
    quantity,
    entryPrice,
    pnl,
    unrealizedPnl,
    realizedPnl,
    fee: orPrevious(update.fee, previous, (snapshot) => snapshot.fee),
    fundingFee: orPrevious(
      update.fundingFee,
      previous,
      (snapshot) => snapshot.fundingFee
    ),
    leverage: orPrevious(
      update.leverage,
      previous,
      (snapshot) => snapshot.leverage
    ),
    updatedAt: update.updatedAt,
  };
}

/** The `position` argument of `@on_position_opened` / `@on_position_closed`. */
export function positionEventValue(position: BotPositionSnapshot): Value {
  return positionSnapshotValue(position);
}
