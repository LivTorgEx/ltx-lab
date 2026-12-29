/**
 * Bot program actions (Rust `strategy_program` actions.rs, grid.rs
 * collectors and the host functions of program.rs).
 *
 * A program does not trade while it runs: every action function validates
 * its arguments and records an action, and the host applies the recorded
 * actions after the handler returns. When the handler fails, its actions are
 * discarded (the runner simply does not call `finish`).
 *
 * Host functions registered by `ProgramEffectsCollector.register`:
 * - `position.open(direction, quantity[, price, order_type, note, mark])`
 * - `position.close(direction[, reason])`
 * - `position.cancel(direction)`, `position.update_entry_price(direction, price)`
 * - `position.set_stop_loss|set_take_profit(direction, price)`
 * - `position.set_stop_loss_prc|set_take_profit_prc(direction, percent)`
 * - `position.set_margin(direction, margin)`
 * - `position.get(direction)`: the position snapshot or None
 * - `order.place(direction, side, quantity, price, mark[, reduce_only, note])`
 * - `order.cancel(mark)`, `bot.stop()`, `bot.report(payload)`
 * - `alert.info|warn|error(message)`
 * - `algo.grid.long|short(lower, upper, count, mode[, amount])`
 * - `algo.grid.set_count|set_lower_price|set_upper_price(direction, value[, raise_if_missing])`
 *
 * Error texts are the live texts. Numbers become decimals through their
 * shortest text (see `decimalArgument`), an intentional difference from live.
 */
import { assertNever } from "../assertNever";
import { trimRust } from "../syntax/text";
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { NULL_VALUE } from "../value/value";
import {
  MAX_GRID_LEVELS,
  gridCount,
  gridMode,
  resolveGridSizing,
} from "./grid";
import { POSITION_SIDES, positionSnapshotValue } from "./host";
import { decimalArgument, roundMargin } from "./sizing";
import type { FunctionRegistry } from "../runtime/registry";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  GridAction,
  GridStart,
  GridUpdate,
  GridUpdateAction,
} from "./grid";
import type {
  BotPositionSnapshot,
  OrderSide,
  PositionMarginAction,
  PositionSide,
} from "./host";
import type { PositionSizing } from "./sizing";

/** Order types of `position.open`. */
export type PositionOrderType = "market" | "limit" | "stop_market";

export type BotOpenPositionAction = {
  readonly type: "position.open";
  readonly side: PositionSide;
  readonly quantity: Decimal;
  /** Entry price; null uses the current price. */
  readonly price: Decimal | null;
  readonly orderType: PositionOrderType;
  readonly note: string;
  /** Order mark; null lets the host choose one. */
  readonly mark: string | null;
};

export type BotClosePositionAction = {
  readonly type: "position.close";
  readonly side: PositionSide;
  readonly reason: string;
};

/** Cancels the single pending entry of a side. */
export type BotCancelPositionAction = {
  readonly type: "position.cancel";
  readonly side: PositionSide;
};

/** Moves the single pending entry of a side to a new price. */
export type BotUpdateEntryPriceAction = {
  readonly type: "position.update_entry_price";
  readonly side: PositionSide;
  readonly price: Decimal;
};

export type ProtectionActionType =
  | "position.set_stop_loss"
  | "position.set_take_profit"
  | "position.set_stop_loss_prc"
  | "position.set_take_profit_prc";

/** A price (`set_stop_loss`, `set_take_profit`) or a percent (`_prc`). */
export type BotSetProtectionAction = {
  readonly type: ProtectionActionType;
  readonly side: PositionSide;
  readonly value: Decimal;
};

/** A limit order kept by mark (`order.place`). */
export type BotPlaceOrderAction = {
  readonly type: "order.place";
  readonly side: PositionSide;
  readonly orderSide: OrderSide;
  readonly quantity: Decimal;
  readonly price: Decimal;
  readonly mark: string;
  readonly reduceOnly: boolean;
  readonly note: string | null;
};

export type BotCancelOrderAction = {
  readonly type: "order.cancel";
  readonly mark: string;
};

export type BotStopAction = { readonly type: "bot.stop" };

export type BotAction =
  | BotOpenPositionAction
  | BotClosePositionAction
  | BotCancelPositionAction
  | BotUpdateEntryPriceAction
  | BotSetProtectionAction
  | BotPlaceOrderAction
  | BotCancelOrderAction
  | BotStopAction;

export type BotActionType = BotAction["type"];

/** Live alert severities: `alert.info`, `alert.warn`, `alert.error`. */
export type ProgramAlertSeverity = "info" | "warning" | "critical";

export type ProgramAlert = {
  readonly severity: ProgramAlertSeverity;
  readonly message: string;
};

/**
 * Which handler produced the effects. Grid actions and `position.set_margin`
 * are allowed only in `main`, `@on_signal` and `@on_action` handlers.
 */
export type EvaluationScope =
  | "main"
  | "signal"
  | "action"
  | "indicator"
  | "event";

/** Everything one successful evaluation asks the host to do. */
export type ProgramEffects = {
  /** Trading actions in live apply order (see `inApplyOrder`). */
  readonly actions: readonly BotAction[];
  /** Sized grid starts, at most one per side. */
  readonly grid: readonly GridAction[];
  readonly gridUpdates: readonly GridUpdateAction[];
  /** Margins to keep for later evaluations (`applyPositionMargins`). */
  readonly positionMargins: readonly PositionMarginAction[];
  readonly alerts: readonly ProgramAlert[];
  /** `bot.report` payloads; convert with `toJson` before posting them. */
  readonly reports: readonly Value[];
  /** The sizing after this evaluation's margins. */
  readonly sizing: PositionSizing;
};

const STOP_RANK = 7;

/**
 * Apply rank of an action. Live applies a batch in this order and stops at
 * the first error: close, cancel entry, update entry price, protections,
 * open, cancel orders, place orders, stop.
 */
export function applyRank(action: BotAction): number {
  switch (action.type) {
    case "position.close":
      return 0;
    case "position.cancel":
      return 1;
    case "position.update_entry_price":
      return 2;
    case "position.set_stop_loss":
    case "position.set_take_profit":
    case "position.set_stop_loss_prc":
    case "position.set_take_profit_prc":
      return 3;
    case "position.open":
      return 4;
    case "order.cancel":
      return 5;
    case "order.place":
      return 6;
    case "bot.stop":
      return STOP_RANK;
    default:
      return assertNever(action);
  }
}

/**
 * The actions in live apply order: grouped by `applyRank`, call order kept
 * inside a group, and a single `bot.stop` last however often it was called.
 */
export function inApplyOrder(actions: readonly BotAction[]): BotAction[] {
  const ordered: BotAction[] = [];
  for (let rank = 0; rank < STOP_RANK; rank += 1) {
    for (const action of actions) {
      if (applyRank(action) === rank) {
        ordered.push(action);
      }
    }
  }
  const stop = actions.find((action) => action.type === "bot.stop");
  if (stop !== undefined) {
    ordered.push(stop);
  }
  return ordered;
}

/**
 * The identity of an `order.place` request. Live keeps an order per mark: a
 * request with the same fingerprint as the active order of that mark is a
 * no-op, a changed one cancels and re-places it.
 */
export function orderFingerprint(action: BotPlaceOrderAction): string {
  return JSON.stringify([
    action.side,
    action.orderSide,
    action.quantity.toString(),
    action.price.toString(),
    action.mark,
    action.reduceOnly,
    action.note,
  ]);
}

const ONE_HUNDRED = new Decimal(BigInt(100), 0);

/**
 * The apply-time check of a protection action (live `remember_protection`):
 * prices must be positive and percents strictly between 0 and 100. Null when
 * the action is valid; an error aborts the batch.
 */
export function protectionError(action: BotSetProtectionAction): string | null {
  switch (action.type) {
    case "position.set_take_profit":
      return action.value.isPositive()
        ? null
        : "bot-program take-profit price must be positive";
    case "position.set_stop_loss":
      return action.value.isPositive()
        ? null
        : "bot-program stop-loss price must be positive";
    case "position.set_take_profit_prc":
      return isPercent(action.value)
        ? null
        : "bot-program take-profit percentage must be greater than zero and less than 100";
    case "position.set_stop_loss_prc":
      return isPercent(action.value)
        ? null
        : "bot-program stop-loss percentage must be greater than zero and less than 100";
    default:
      return assertNever(action.type);
  }
}

function isPercent(value: Decimal): boolean {
  return value.isPositive() && value.cmp(ONE_HUNDRED) < 0;
}

/**
 * `position.get(direction)`: the snapshot of the long or short position, or
 * None. `"both"` returns the only position, None without one, and fails
 * while more than one is active.
 */
export function positionGet(
  args: readonly Value[],
  positions: readonly BotPositionSnapshot[]
): ValueResult<Value> {
  const [direction] = args;
  if (args.length !== 1 || direction === undefined) {
    return fail("position.get expects one direction: long, short, or both");
  }
  if (direction.type !== "string") {
    return fail("position.get direction must be a string");
  }
  switch (direction.value) {
    case "long":
    case "short": {
      const side = direction.value;
      const position = positions.find((candidate) => candidate.side === side);
      return ok(
        position === undefined ? NULL_VALUE : positionSnapshotValue(position)
      );
    }
    case "both": {
      const [only] = positions;
      if (only === undefined) {
        return ok(NULL_VALUE);
      }
      return positions.length === 1
        ? ok(positionSnapshotValue(only))
        : fail(
            'position.get("both") is ambiguous while multiple positions are active'
          );
    }
    default:
      return fail(
        `position.get direction must be long, short, or both, got \`${direction.value}\``
      );
  }
}

type Args = readonly Value[];

function arityError(
  args: Args,
  minimum: number,
  maximum: number,
  message: string
): ValueResult<null> {
  return args.length < minimum || args.length > maximum
    ? fail(message)
    : ok(null);
}

function requiredString(
  args: Args,
  index: number,
  label: string
): ValueResult<string> {
  const value = args[index];
  return value !== undefined && value.type === "string"
    ? ok(value.value)
    : fail(`${label} must be a string`);
}

function optionalString(
  args: Args,
  index: number,
  label: string
): ValueResult<string | null> {
  const value = args[index];
  if (value === undefined || value.type === "null") {
    return ok(null);
  }
  return value.type === "string"
    ? ok(value.value)
    : fail(`${label} must be a string or None`);
}

function optionalNumber(
  args: Args,
  index: number,
  label: string
): ValueResult<Decimal | null> {
  const value = args[index];
  if (value === undefined || value.type === "null") {
    return ok(null);
  }
  const decimal = decimalArgument(value);
  return decimal !== null && decimal.isPositive()
    ? ok(decimal)
    : fail(`${label} must be a positive number or None`);
}

function requiredNumber(
  args: Args,
  index: number,
  label: string
): ValueResult<Decimal> {
  const value = optionalNumber(args, index, label);
  if (!value.ok) {
    return value;
  }
  return value.value === null
    ? fail(`${label} must be a positive number`)
    : ok(value.value);
}

/** Rust `concrete_direction`: "long" or "short"; "both" is rejected. */
function concreteSide(
  args: Args,
  index: number,
  functionName: string
): ValueResult<PositionSide> {
  const direction = requiredString(args, index, `${functionName} direction`);
  if (!direction.ok) {
    return direction;
  }
  switch (direction.value) {
    case "long":
      return ok("long");
    case "short":
      return ok("short");
    case "both":
      return fail(`${functionName} requires long or short direction`);
    default:
      return fail(
        `${functionName} direction must be long or short, got \`${direction.value}\``
      );
  }
}

/** The strict side of `position.set_margin` and the grid setters. */
function exactSide(
  value: Value | undefined,
  functionName: string
): ValueResult<PositionSide> {
  if (value !== undefined && value.type === "string") {
    if (value.value === "long") {
      return ok("long");
    }
    if (value.value === "short") {
      return ok("short");
    }
  }
  return fail(`${functionName} direction must be \`long\` or \`short\``);
}

function parsePositionOrderType(
  args: Args
): ValueResult<PositionOrderType | null> {
  const orderType = optionalString(args, 3, "position.open order type");
  if (!orderType.ok) {
    return orderType;
  }
  switch (orderType.value) {
    case null:
      return ok(null);
    case "market":
      return ok("market");
    case "limit":
      return ok("limit");
    case "stop_market":
      return ok("stop_market");
    default:
      return fail(`invalid order type: ${orderType.value}`);
  }
}

function parsePositionOpen(args: Args): ValueResult<BotOpenPositionAction> {
  const arity = arityError(
    args,
    2,
    6,
    "position.open expects direction, quantity, and optional price, order type, note, and mark"
  );
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, "position.open");
  if (!side.ok) {
    return side;
  }
  const quantity = requiredNumber(args, 1, "position.open quantity");
  if (!quantity.ok) {
    return quantity;
  }
  const price = optionalNumber(args, 2, "position.open price");
  if (!price.ok) {
    return price;
  }
  const orderType = parsePositionOrderType(args);
  if (!orderType.ok) {
    return orderType;
  }
  const note = optionalString(args, 4, "position.open note");
  if (!note.ok) {
    return note;
  }
  const mark = optionalString(args, 5, "position.open mark");
  if (!mark.ok) {
    return mark;
  }
  if (mark.value === "") {
    return fail("position.open mark must not be empty");
  }
  return ok({
    type: "position.open",
    side: side.value,
    quantity: quantity.value,
    price: price.value,
    orderType: orderType.value ?? "market",
    note: note.value ?? "",
    mark: mark.value,
  });
}

function parsePositionClose(args: Args): ValueResult<BotClosePositionAction> {
  const arity = arityError(
    args,
    1,
    2,
    "position.close expects direction and an optional reason"
  );
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, "position.close");
  if (!side.ok) {
    return side;
  }
  const reason = optionalString(args, 1, "position.close reason");
  if (!reason.ok) {
    return reason;
  }
  return ok({
    type: "position.close",
    side: side.value,
    reason: reason.value ?? "QuantFlow requested close",
  });
}

function parsePositionCancel(args: Args): ValueResult<BotCancelPositionAction> {
  const arity = arityError(args, 1, 1, "position.cancel expects a direction");
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, "position.cancel");
  return side.ok ? ok({ type: "position.cancel", side: side.value }) : side;
}

function parseUpdateEntryPrice(
  args: Args
): ValueResult<BotUpdateEntryPriceAction> {
  const arity = arityError(
    args,
    2,
    2,
    "position.update_entry_price expects direction and price"
  );
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, "position.update_entry_price");
  if (!side.ok) {
    return side;
  }
  const price = requiredNumber(args, 1, "position.update_entry_price price");
  if (!price.ok) {
    return price;
  }
  return ok({
    type: "position.update_entry_price",
    side: side.value,
    price: price.value,
  });
}

function parseProtection(
  args: Args,
  type: ProtectionActionType
): ValueResult<BotSetProtectionAction> {
  const arity = arityError(args, 2, 2, `${type} expects direction and value`);
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, type);
  if (!side.ok) {
    return side;
  }
  const value = requiredNumber(args, 1, `${type} value`);
  if (!value.ok) {
    return value;
  }
  return ok({ type, side: side.value, value: value.value });
}

function parseOrderSide(args: Args): ValueResult<OrderSide> {
  const side = requiredString(args, 1, "order.place side");
  if (!side.ok) {
    return side;
  }
  switch (side.value) {
    case "buy":
      return ok("buy");
    case "sell":
      return ok("sell");
    default:
      return fail(`invalid order side: ${side.value}`);
  }
}

function parseOrderPlace(args: Args): ValueResult<BotPlaceOrderAction> {
  const arity = arityError(
    args,
    5,
    7,
    "order.place expects direction, side, quantity, price, mark, and optional reduce-only and note"
  );
  if (!arity.ok) {
    return arity;
  }
  const side = concreteSide(args, 0, "order.place");
  if (!side.ok) {
    return side;
  }
  const orderSide = parseOrderSide(args);
  if (!orderSide.ok) {
    return orderSide;
  }
  const quantity = requiredNumber(args, 2, "order.place quantity");
  if (!quantity.ok) {
    return quantity;
  }
  const price = requiredNumber(args, 3, "order.place price");
  if (!price.ok) {
    return price;
  }
  const mark = requiredString(args, 4, "order.place mark");
  if (!mark.ok) {
    return mark;
  }
  if (mark.value === "") {
    return fail("order.place mark must not be empty");
  }
  const reduceOnlyArgument = args[5];
  if (
    reduceOnlyArgument !== undefined &&
    reduceOnlyArgument.type !== "boolean"
  ) {
    return fail("order.place reduce-only must be boolean");
  }
  const note = optionalString(args, 6, "order.place note");
  if (!note.ok) {
    return note;
  }
  return ok({
    type: "order.place",
    side: side.value,
    orderSide: orderSide.value,
    quantity: quantity.value,
    price: price.value,
    mark: mark.value,
    reduceOnly:
      reduceOnlyArgument === undefined ? false : reduceOnlyArgument.value,
    note: note.value,
  });
}

function parseOrderCancel(args: Args): ValueResult<BotCancelOrderAction> {
  const arity = arityError(args, 1, 1, "order.cancel expects one order mark");
  if (!arity.ok) {
    return arity;
  }
  const mark = requiredString(args, 0, "order.cancel mark");
  if (!mark.ok) {
    return mark;
  }
  return mark.value === ""
    ? fail("order.cancel mark must not be empty")
    : ok({ type: "order.cancel", mark: mark.value });
}

function parseBotStop(args: Args): ValueResult<BotStopAction> {
  return args.length === 0
    ? ok({ type: "bot.stop" })
    : fail("bot.stop does not accept arguments");
}

function parseSetMargin(args: Args): ValueResult<PositionMarginAction> {
  const functionName = "position.set_margin";
  if (args.length !== 2) {
    return fail(`${functionName} expects direction and margin`);
  }
  const side = exactSide(args[0], functionName);
  if (!side.ok) {
    return side;
  }
  const value = args[1];
  const decimal = value === undefined ? null : decimalArgument(value);
  const margin = decimal === null ? null : roundMargin(decimal);
  return margin !== null && margin.isPositive()
    ? ok({ side: side.value, margin })
    : fail(`${functionName} margin must be a positive USD/USDT amount`);
}

/** A finite grid bound in the decimal range, kept as an f64 (live). */
function gridBound(value: Value | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const decimal = decimalArgument(value);
  if (decimal === null) {
    return null;
  }
  return value.type === "number" ? value.value : decimal.toNumber();
}

function parseGridStart(
  args: Args,
  side: PositionSide,
  existing: readonly GridStart[]
): ValueResult<GridStart> {
  const functionName = `algo.grid.${side}`;
  if (args.length < 4 || args.length > 5) {
    return fail(
      `${functionName} expects lower, upper, count, mode, and an optional USD/USDT amount`
    );
  }
  const lower = gridBound(args[0]);
  if (lower === null) {
    return fail(`${functionName} lower must be numeric and finite`);
  }
  const upper = gridBound(args[1]);
  if (upper === null) {
    return fail(`${functionName} upper must be numeric and finite`);
  }
  const countArgument = args[2];
  const count =
    countArgument === undefined
      ? fail<number>("Grid count must be numeric")
      : gridCount(countArgument);
  if (!count.ok) {
    return count;
  }
  if (count.value < 2 || count.value > MAX_GRID_LEVELS) {
    return fail(
      `${functionName} count must be between 2 and ${MAX_GRID_LEVELS}`
    );
  }
  const modeArgument = args[3];
  const modeName = `${side} mode`;
  const spacing =
    modeArgument === undefined
      ? fail<GridStart["spacing"]>(`${modeName} must be numeric`)
      : gridMode(modeArgument, modeName);
  if (!spacing.ok) {
    return spacing;
  }
  let amount: Decimal | null = null;
  const amountArgument = args[4];
  if (amountArgument !== undefined) {
    const decimal = decimalArgument(amountArgument);
    if (decimal === null || !decimal.isPositive()) {
      return fail(`${functionName} amount must be a positive USD/USDT amount`);
    }
    amount = decimal.normalize();
  }
  if (existing.some((start) => start.side === side)) {
    return fail(
      `a Grid QuantFlow program may execute one action per direction; ${functionName} duplicates an existing direction`
    );
  }
  return ok({
    side,
    lower,
    upper,
    count: count.value,
    spacing: spacing.value,
    amount,
  });
}

type GridSetting = "count" | "lower_price" | "upper_price";

function gridUpdatePrice(
  value: Value,
  functionName: string
): ValueResult<number> {
  const decimal = decimalArgument(value);
  if (decimal === null || !decimal.isPositive()) {
    return fail(`${functionName} value must be a positive finite price`);
  }
  return ok(value.type === "number" ? value.value : decimal.toNumber());
}

function parseGridUpdate(
  args: Args,
  setting: GridSetting
): ValueResult<GridUpdateAction> {
  const functionName = `algo.grid.set_${setting}`;
  if (args.length < 2 || args.length > 3) {
    return fail(
      `${functionName} expects direction, value, and optional raise_if_missing`
    );
  }
  const side = exactSide(args[0], functionName);
  if (!side.ok) {
    return side;
  }
  const raiseArgument = args[2];
  if (raiseArgument !== undefined && raiseArgument.type !== "boolean") {
    return fail(`${functionName} raise_if_missing must be true or false`);
  }
  const raiseIfMissing =
    raiseArgument === undefined ? false : raiseArgument.value;
  const value = args[1];
  if (value === undefined) {
    return fail(
      `${functionName} expects direction, value, and optional raise_if_missing`
    );
  }
  const update = gridUpdateValue(value, setting, functionName);
  return update.ok
    ? ok({ side: side.value, update: update.value, raiseIfMissing })
    : update;
}

function gridUpdateValue(
  value: Value,
  setting: GridSetting,
  functionName: string
): ValueResult<GridUpdate> {
  switch (setting) {
    case "count": {
      const count = gridCount(value);
      if (!count.ok) {
        return count;
      }
      return count.value < 2 || count.value > MAX_GRID_LEVELS
        ? fail(`${functionName} count must be between 2 and ${MAX_GRID_LEVELS}`)
        : ok({ kind: "count", count: count.value });
    }
    case "lower_price": {
      const price = gridUpdatePrice(value, functionName);
      return price.ok ? ok({ kind: "lower_price", price: price.value }) : price;
    }
    case "upper_price": {
      const price = gridUpdatePrice(value, functionName);
      return price.ok ? ok({ kind: "upper_price", price: price.value }) : price;
    }
    default:
      return assertNever(setting);
  }
}

function parseAlert(args: Args, functionName: string): ValueResult<string> {
  const [message] = args;
  if (args.length !== 1 || message === undefined) {
    return fail(`${functionName} expects one message string`);
  }
  return message.type === "string" && trimRust(message.value) !== ""
    ? ok(message.value)
    : fail(`${functionName} message must be a non-empty string`);
}

const ALERT_FUNCTIONS: readonly (readonly [string, ProgramAlertSeverity])[] = [
  ["alert.info", "info"],
  ["alert.warn", "warning"],
  ["alert.error", "critical"],
];

const PROTECTION_FUNCTIONS: readonly ProtectionActionType[] = [
  "position.set_stop_loss",
  "position.set_take_profit",
  "position.set_stop_loss_prc",
  "position.set_take_profit_prc",
];

const GRID_SETTINGS: readonly GridSetting[] = [
  "count",
  "lower_price",
  "upper_price",
];

/**
 * Collects the effects of one handler evaluation. Use one collector per
 * evaluation: register its functions in a child registry, run the handler,
 * then call `finish` only when the handler succeeded.
 */
export class ProgramEffectsCollector {
  private readonly actions: BotAction[] = [];
  private readonly gridStarts: GridStart[] = [];
  private readonly gridUpdates: GridUpdateAction[] = [];
  private readonly positionMargins: PositionMarginAction[] = [];
  private readonly alerts: ProgramAlert[] = [];
  private readonly reports: Value[] = [];

  /**
   * Registers the bot host functions. `positions` answers `position.get`
   * for the whole evaluation.
   */
  register(
    registry: FunctionRegistry,
    positions: readonly BotPositionSnapshot[]
  ): void {
    registry.register("position.open", (args) =>
      this.record(parsePositionOpen(args))
    );
    registry.register("position.close", (args) =>
      this.record(parsePositionClose(args))
    );
    registry.register("position.cancel", (args) =>
      this.record(parsePositionCancel(args))
    );
    registry.register("position.update_entry_price", (args) =>
      this.record(parseUpdateEntryPrice(args))
    );
    for (const type of PROTECTION_FUNCTIONS) {
      registry.register(type, (args) =>
        this.record(parseProtection(args, type))
      );
    }
    registry.register("position.set_margin", (args) => {
      const margin = parseSetMargin(args);
      if (!margin.ok) {
        return margin;
      }
      this.positionMargins.push(margin.value);
      return ok(NULL_VALUE);
    });
    registry.register("position.get", (args) => positionGet(args, positions));
    registry.register("order.place", (args) =>
      this.record(parseOrderPlace(args))
    );
    registry.register("order.cancel", (args) =>
      this.record(parseOrderCancel(args))
    );
    registry.register("bot.stop", (args) => this.record(parseBotStop(args)));
    registry.register("bot.report", (args) => {
      const [payload] = args;
      if (args.length !== 1 || payload === undefined) {
        return fail("bot.report expects one payload");
      }
      this.reports.push(payload);
      return ok(NULL_VALUE);
    });
    for (const [name, severity] of ALERT_FUNCTIONS) {
      registry.register(name, (args) => {
        const message = parseAlert(args, name);
        if (!message.ok) {
          return message;
        }
        this.alerts.push({ severity, message: message.value });
        return ok(NULL_VALUE);
      });
    }
    for (const side of POSITION_SIDES) {
      registry.register(`algo.grid.${side}`, (args) => {
        const start = parseGridStart(args, side, this.gridStarts);
        if (!start.ok) {
          return start;
        }
        this.gridStarts.push(start.value);
        return ok(NULL_VALUE);
      });
    }
    for (const setting of GRID_SETTINGS) {
      registry.register(`algo.grid.set_${setting}`, (args) => {
        const update = parseGridUpdate(args, setting);
        if (!update.ok) {
          return update;
        }
        this.gridUpdates.push(update.value);
        return ok(NULL_VALUE);
      });
    }
  }

  private record(action: ValueResult<BotAction>): ValueResult<Value> {
    if (!action.ok) {
      return action;
    }
    this.actions.push(action.value);
    return ok(NULL_VALUE);
  }

  /**
   * The effects of the finished evaluation. In `main`, `@on_signal` and
   * `@on_action` handlers grid starts are sized from `sizing`
   * (`resolveGridSizing`); indicator and event handlers fail when they
   * requested a grid action or `position.set_margin`, which discards all
   * their effects.
   */
  finish(
    scope: EvaluationScope,
    sizing: PositionSizing
  ): ValueResult<ProgramEffects> {
    const actions = inApplyOrder(this.actions);
    const alerts = [...this.alerts];
    const reports = [...this.reports];
    switch (scope) {
      case "main":
      case "signal":
      case "action": {
        const resolved = resolveGridSizing(
          sizing,
          this.gridStarts,
          this.gridUpdates,
          this.positionMargins
        );
        if (!resolved.ok) {
          return resolved;
        }
        return ok({ actions, ...resolved.value, alerts, reports });
      }
      case "indicator":
      case "event": {
        if (
          this.gridStarts.length > 0 ||
          this.gridUpdates.length > 0 ||
          this.positionMargins.length > 0
        ) {
          return fail(
            `algo.grid and position.set_margin actions cannot run from an ${scope} handler`
          );
        }
        return ok({
          actions,
          grid: [],
          gridUpdates: [],
          positionMargins: [],
          alerts,
          reports,
          sizing,
        });
      }
      default:
        return assertNever(scope);
    }
  }
}
