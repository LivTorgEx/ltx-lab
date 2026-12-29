/**
 * Order sizing for bot programs (Rust `strategy_program` program.rs:91-178,
 * schemas.rs:57-108, grid.rs:553-562 and the live bot `program_actions.rs`
 * size and protection rules).
 *
 * All sizing is decimal, as in live. Where live would panic on a decimal
 * overflow, these helpers return null or an error instead.
 *
 * Intentional difference from live: a program number becomes a decimal
 * through its shortest text (`decimalArgument`), so `0.3` is `0.3`. Live keeps
 * every binary digit (`0.2999999999999999888977697537`), which floors a
 * quantity of `0.3` at step `0.1` down to `0.2`.
 */
import { decimalFromNumberText } from "../functions/arguments";
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { NULL_VALUE, numberFromDecimal, objectValue } from "../value/value";
import { NO_POSITION_MARGINS } from "./host";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  BotConfig,
  PositionMarginAction,
  PositionMargins,
  PositionSide,
} from "./host";

/** Decimal places kept for position margins and grid amounts. */
export const MARGIN_DECIMALS = 16;

const OVERFLOW = "numeric result overflowed";
const ONE_HUNDRED = new Decimal(BigInt(100), 0);

/**
 * A program value as an action decimal: a decimal as is, a number through
 * its shortest text, a big integer when it fits; null for anything else.
 */
export function decimalArgument(value: Value): Decimal | null {
  switch (value.type) {
    case "decimal":
      return value.value;
    case "number":
      return decimalFromNumberText(value.value);
    case "bigint":
      return Decimal.fromBigInt(value.value);
    default:
      return null;
  }
}

/**
 * `value` rounded down to a multiple of `step` (Rust `floor_to_step`). A
 * non-positive step gives zero; null when the arithmetic overflows.
 */
export function floorToStep(value: Decimal, step: Decimal): Decimal | null {
  if (!step.isPositive()) {
    return Decimal.ZERO;
  }
  const units = value.checkedDiv(step);
  return units === null ? null : units.floor().checkedMul(step);
}

/**
 * `value` rounded to the nearest multiple of `step`, ties to even (Rust
 * `round_to_step`, banker's rounding). Null for a zero step or an overflow.
 */
export function roundToStep(value: Decimal, step: Decimal): Decimal | null {
  const units = value.checkedDiv(step);
  return units === null ? null : units.round().checkedMul(step);
}

/** A margin or grid amount rounded to 16 places, ties to even, normalized. */
export function roundMargin(value: Decimal): Decimal {
  return value.roundDp(MARGIN_DECIMALS).normalize();
}

/** The bot leverage as a decimal; it must be a positive whole number. */
export function leverageDecimal(leverage: number): ValueResult<Decimal> {
  if (!(leverage > 0)) {
    return fail("bot leverage must be positive");
  }
  if (!Number.isSafeInteger(leverage)) {
    return fail("bot leverage must be a whole number");
  }
  return ok(new Decimal(BigInt(leverage), 0));
}

/** `margin × leverage` (Rust `max_amount_from_margin`). */
export function maxAmountFromMargin(
  margin: Decimal,
  leverage: number
): ValueResult<Decimal> {
  if (!margin.isPositive()) {
    return fail("bot margin must be positive");
  }
  const factor = leverageDecimal(leverage);
  if (!factor.ok) {
    return factor;
  }
  const amount = margin.checkedMul(factor.value);
  return amount === null ? fail(OVERFLOW) : ok(amount);
}

/**
 * `max(0, base + realizedPnl × leverage)` (Rust `adjusted_max_amount`):
 * closed-position results compound the amount the bot may open.
 */
export function adjustedMaxAmount(
  baseAmount: Decimal,
  realizedPnl: Decimal,
  leverage: number
): ValueResult<Decimal> {
  const factor = leverageDecimal(leverage);
  if (!factor.ok) {
    return factor;
  }
  const compounded = realizedPnl.checkedMul(factor.value);
  const amount = compounded === null ? null : baseAmount.checkedAdd(compounded);
  return amount === null
    ? fail(OVERFLOW)
    : ok(Decimal.max(Decimal.ZERO, amount));
}

/** `$.bot.config.max_amount`: bot margin × leverage. */
export function botMaxAmount(config: BotConfig): ValueResult<Decimal> {
  return maxAmountFromMargin(config.margin, config.leverage);
}

/**
 * `$.bot.config.auto_max_amount`: the max amount compounded by the realized
 * PnL of fully closed positions (live `bot_auto_max_amount`).
 */
export function autoMaxAmount(config: BotConfig): ValueResult<Decimal> {
  const maxAmount = botMaxAmount(config);
  return maxAmount.ok
    ? adjustedMaxAmount(maxAmount.value, config.realizedPnl, config.leverage)
    : maxAmount;
}

/** The inputs of `positionOpenQuantity`. */
export type OpenQuantityRequest = {
  /** Requested quantity; ignored unless positive. */
  readonly quantity: Decimal | null;
  /** Requested USD/USDT amount, used when there is no quantity. */
  readonly amount: Decimal | null;
  /** The order price, or the current price for a market order. */
  readonly referencePrice: Decimal;
  /** Usually `auto_max_amount`; the order notional never exceeds it. */
  readonly maximumAmount: Decimal;
  readonly quantityStep: Decimal;
};

/**
 * The quantity to open (Rust `position_open_quantity`):
 * `floor_to_step(min(quantity, maximumAmount / referencePrice), step)`, where
 * the quantity is `amount / referencePrice` when only an amount is given.
 * Zero when neither is positive.
 */
export function positionOpenQuantity(
  request: OpenQuantityRequest
): ValueResult<Decimal> {
  const quantity =
    request.quantity !== null && request.quantity.isPositive()
      ? request.quantity
      : null;
  const amount =
    request.amount !== null && request.amount.isPositive()
      ? request.amount
      : null;
  if (quantity === null && amount === null) {
    return ok(Decimal.ZERO);
  }
  const price = request.referencePrice;
  if (!price.isPositive()) {
    return fail("position reference price must be positive");
  }
  if (!request.quantityStep.isPositive()) {
    return fail("symbol quantity step must be positive");
  }
  const requested =
    quantity ?? (amount === null ? null : amount.checkedDiv(price));
  const maximum = Decimal.max(Decimal.ZERO, request.maximumAmount).checkedDiv(
    price
  );
  if (requested === null || maximum === null) {
    return fail(OVERFLOW);
  }
  const sized = floorToStep(
    Decimal.min(requested, maximum),
    request.quantityStep
  );
  return sized === null ? fail(OVERFLOW) : ok(sized);
}

/**
 * The size check of `position.open` and `order.place` orders (live
 * `ensure_order_size`); null when the quantity is acceptable.
 */
export function ensureOrderSize(
  quantity: Decimal,
  minimum: Decimal | null,
  maximum: Decimal | null
): string | null {
  if (!quantity.isPositive()) {
    return "bot-program order quantity rounded to zero";
  }
  if (minimum !== null && quantity.cmp(minimum) < 0) {
    return "bot-program order quantity is below the symbol minimum";
  }
  if (maximum !== null && quantity.cmp(maximum) > 0) {
    return "bot-program order quantity exceeds the symbol maximum";
  }
  return null;
}

/**
 * The price of a percentage take-profit or stop-loss (live
 * `protection_price`). The percentage moves the entry price: up for a long
 * take-profit or a short stop-loss, down otherwise.
 */
export function protectionPrice(
  side: PositionSide,
  entryPrice: Decimal,
  percentage: Decimal,
  takeProfit: boolean
): ValueResult<Decimal> {
  if (!entryPrice.isPositive()) {
    return fail(
      "position entry price must be positive to resolve percentage protection"
    );
  }
  const increase = (side === "long") === takeProfit;
  const change = percentage.checkedDiv(ONE_HUNDRED);
  const multiplier =
    change === null
      ? null
      : increase
        ? Decimal.ONE.checkedAdd(change)
        : Decimal.ONE.checkedSub(change);
  const price = multiplier === null ? null : entryPrice.checkedMul(multiplier);
  if (price === null) {
    return fail(OVERFLOW);
  }
  if (!price.isPositive()) {
    return fail("percentage protection resolves to a non-positive price");
  }
  return ok(price);
}

/**
 * The leverage and per-side margins of one evaluation (Rust
 * `PositionSizing`). A grid amount is its side's margin × leverage.
 */
export type PositionSizing = {
  /** Positive bot leverage; null when the bot has none. */
  readonly leverage: Decimal | null;
  /** Margin of each side, rounded to 16 places; null when unknown. */
  readonly margins: PositionMargins;
};

/** Sizing with no leverage and no margins (Rust `PositionSizing::default`). */
export const EMPTY_POSITION_SIZING: PositionSizing = {
  leverage: null,
  margins: NO_POSITION_MARGINS,
};

/**
 * The sizing of a bot configuration: the margin set for a side, else the
 * bot margin (Rust `TryFrom<&BotProgramConfig> for PositionSizing`).
 */
export function positionSizingFromConfig(
  config: BotConfig
): ValueResult<PositionSizing> {
  const maxAmount = maxAmountFromMargin(config.margin, config.leverage);
  if (!maxAmount.ok) {
    return maxAmount;
  }
  const leverage = leverageDecimal(config.leverage);
  if (!leverage.ok) {
    return leverage;
  }
  const botMargin = maxAmount.value.checkedDiv(leverage.value);
  if (botMargin === null) {
    return fail(OVERFLOW);
  }
  return ok({
    leverage: leverage.value,
    margins: {
      long: roundMargin(config.positionMargins.long ?? botMargin),
      short: roundMargin(config.positionMargins.short ?? botMargin),
    },
  });
}

/** The sizing with `position.set_margin` results stored; later ones win. */
export function applySizingMargins(
  sizing: PositionSizing,
  margins: readonly PositionMarginAction[]
): PositionSizing {
  if (margins.length === 0) {
    return sizing;
  }
  let long = sizing.margins.long;
  let short = sizing.margins.short;
  for (const action of margins) {
    if (action.side === "long") {
      long = action.margin;
    } else {
      short = action.margin;
    }
  }
  return { leverage: sizing.leverage, margins: { long, short } };
}

/**
 * The grid amount of a side: its margin × the leverage, normalized (Rust
 * `PositionSizing::grid_amount`). Null without a margin or leverage, for a
 * non-positive result, or when the product overflows.
 */
export function gridAmount(
  sizing: PositionSizing,
  side: PositionSide
): Decimal | null {
  const margin = side === "long" ? sizing.margins.long : sizing.margins.short;
  if (margin === null || sizing.leverage === null) {
    return null;
  }
  const amount = margin.checkedMul(sizing.leverage);
  if (amount === null) {
    return null;
  }
  const normalized = amount.normalize();
  return normalized.isPositive() ? normalized : null;
}

/** `$.bot.config.position_margins`: `{long, short}` numbers or null. */
export function positionMarginsValue(sizing: PositionSizing): Value {
  const { long, short } = sizing.margins;
  return objectValue([
    ["long", long === null ? NULL_VALUE : numberFromDecimal(long)],
    ["short", short === null ? NULL_VALUE : numberFromDecimal(short)],
  ]);
}
