/**
 * Grid requests and the grid plan (Rust `strategy_program/src/grid.rs` and
 * `resolve_grid_sizing` in program.rs).
 *
 * - `algo.grid.long/short(lower, upper, count, mode[, amount])` starts a grid
 *   of `count + 1` levels between `lower` and `upper`; mode 0 is arithmetic,
 *   mode 1 geometric. Without an amount the grid is sized from the side's
 *   position margin × the bot leverage after the evaluation.
 * - The plan rounds every level to the price tick (ties to even), drops
 *   duplicate levels, needs at least 3 levels, and floors the quantity per
 *   level to the quantity step. The entry covers the levels above the anchor
 *   for a long grid and the levels below it for a short grid.
 * - The fast-move rebalance (`gridRebalancePlan`) sizes the position for the
 *   level nearest a price the same way the entry does for the anchor.
 *
 * Grid bounds are f64 as in live; levels and quantities are decimals. A
 * geometric level uses `Math.pow`, which may differ from Rust's libm `powf`
 * by one unit in the last place before the level is rounded to the tick.
 */
import { assertNever } from "../assertNever";
import { Decimal } from "../value/decimal";
import { fail, ok } from "../value/result";
import { formatF64 } from "../value/rustFloat";
import { POSITION_SIDES, closeSide, openSide } from "./host";
import {
  applySizingMargins,
  decimalArgument,
  floorToStep,
  gridAmount,
  roundMargin,
  roundToStep,
} from "./sizing";
import type { ValueResult } from "../value/result";
import type { Value } from "../value/value";
import type {
  BotDirection,
  BotSymbol,
  OrderSide,
  PositionMarginAction,
  PositionSide,
} from "./host";
import type { PositionSizing } from "./sizing";

/** Most grid levels a grid may request. */
export const MAX_GRID_LEVELS = 1000;

/** Extra places shown for an unrounded quantity estimate. */
const QUANTITY_ESTIMATE_EXTRA_DECIMALS = 4;

const OVERFLOW = "numeric result overflowed";
const U64_MAX = BigInt("18446744073709551615");

export type GridSpacing = "arithmetic" | "geometric";

/** An `algo.grid.long/short` request before sizing (Rust `GridStart`). */
export type GridStart = {
  readonly side: PositionSide;
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly spacing: GridSpacing;
  /** Explicit USD/USDT amount; null sizes the grid from the position margin. */
  readonly amount: Decimal | null;
};

/** A sized grid start (Rust `GridAction`). */
export type GridAction = {
  readonly side: PositionSide;
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly spacing: GridSpacing;
  /** USD/USDT amount the whole grid spends. */
  readonly amount: Decimal;
};

/** One change to an active grid (Rust `GridUpdate`). */
export type GridUpdate =
  | { readonly kind: "count"; readonly count: number }
  | { readonly kind: "amount"; readonly amount: Decimal }
  | { readonly kind: "lower_price"; readonly price: number }
  | { readonly kind: "upper_price"; readonly price: number };

/** `algo.grid.set_*` requests and margin resizes (Rust `GridUpdateAction`). */
export type GridUpdateAction = {
  readonly side: PositionSide;
  readonly update: GridUpdate;
  /** Fail when the side has no active grid; otherwise the update is skipped. */
  readonly raiseIfMissing: boolean;
};

/** The symbol increments and limits the plan uses. */
export type GridSymbol = Pick<
  BotSymbol,
  "priceTickSize" | "qtyStepSize" | "minOrderQty" | "maxOrderQty"
>;

/** A grid plan (Rust `GridPlan`). */
export type GridPlan = {
  /** Levels in ascending order. */
  readonly prices: readonly Decimal[];
  /** The level nearest the anchor price (the first one on a tie). */
  readonly currentIndex: number;
  /** Levels the initial entry covers. */
  readonly entryGridLevels: number;
  readonly unroundedQuantityPerLevel: Decimal;
  readonly quantityPerLevel: Decimal;
  readonly unroundedEntryQuantity: Decimal;
  readonly entryQuantity: Decimal;
  readonly quantityStep: Decimal;
  readonly minOrderQty: Decimal | null;
  readonly maxOrderQty: Decimal | null;
  readonly amount: Decimal;
  /** quantityPerLevel × the sum of the level prices. */
  readonly plannedGridNotional: Decimal;
  /** Distance from the current level to its nearest neighbour. */
  readonly step: Decimal;
};

/** A plan with every size problem found, for previews (Rust `GridPlanPreview`). */
export type GridPlanPreview = {
  readonly plan: GridPlan;
  readonly errors: readonly string[];
};

/** The market order of a grid rebalance. */
export type GridRebalanceOrder = {
  readonly side: OrderSide;
  /** True when the order reduces the grid position. */
  readonly reduceOnly: boolean;
};

/** A fast-move rebalance (Rust `GridRebalancePlan`). */
export type GridRebalancePlan = {
  /** The level nearest the price: the cursor after the rebalance. */
  readonly currentIndex: number;
  /**
   * The position the grid holds at that level: quantity per level × the
   * levels above it (long) or below it (short).
   */
  readonly targetQuantity: Decimal;
  /** targetQuantity − the position quantity; its size is the order quantity. */
  readonly quantityDelta: Decimal;
  /** The market order to the target; null when the delta is zero. */
  readonly order: GridRebalanceOrder | null;
};

/** Rust `grid_count`: a whole, non-negative grid level count. */
export function gridCount(value: Value): ValueResult<number> {
  const count = decimalArgument(value);
  if (count === null) {
    return fail("Grid count must be numeric");
  }
  if (!count.isInteger()) {
    return fail("Grid count must be an integer");
  }
  const whole = count.truncToBigInt();
  if (whole < BigInt(0) || whole > U64_MAX) {
    return fail("Grid count is out of range");
  }
  return ok(Number(whole));
}

/** Rust `grid_mode`: 0 is arithmetic, 1 is geometric. */
export function gridMode(value: Value, name: string): ValueResult<GridSpacing> {
  const mode = decimalArgument(value);
  if (mode === null) {
    return fail(`${name} must be numeric`);
  }
  if (mode.isZero()) {
    return ok("arithmetic");
  }
  if (mode.equals(Decimal.ONE)) {
    return ok("geometric");
  }
  return fail(`${name} must be 0 (arithmetic) or 1 (geometric)`);
}

/**
 * The sides a grid may start on (Rust `execution_directions`): the sides
 * allowed by both the bot direction and the signal direction. Hosts pass
 * `"both"` as the signal direction outside `@on_signal() fn on_signal(signal)`
 * (`main()` runs once at start without a signal).
 */
export function executionDirections(
  configured: BotDirection,
  signaled: BotDirection
): PositionSide[] {
  return POSITION_SIDES.filter(
    (side) =>
      (configured === "both" || configured === side) &&
      (signaled === "both" || signaled === side)
  );
}

/**
 * The sides whose updates apply, in first-update order (Rust
 * `grid_update_directions`). A side without an active grid is skipped unless
 * one of its updates sets `raiseIfMissing`; then the whole update fails.
 */
export function gridUpdateDirections(
  updates: readonly GridUpdateAction[],
  hasActiveGrid: (side: PositionSide) => boolean
): ValueResult<PositionSide[]> {
  const sides: PositionSide[] = [];
  for (const update of updates) {
    if (sides.includes(update.side)) {
      continue;
    }
    if (hasActiveGrid(update.side)) {
      sides.push(update.side);
    } else if (
      updates.some(
        (other) => other.side === update.side && other.raiseIfMissing
      )
    ) {
      return fail(
        `cannot update ${update.side} Grid because no active Grid exists`
      );
    }
  }
  return ok(sides);
}

/** An f64 as a decimal through its Rust display text (Rust `decimal_from_f64`). */
export function decimalFromF64(
  value: number,
  label: string
): ValueResult<Decimal> {
  if (!Number.isFinite(value)) {
    return fail(`${label} must be finite`);
  }
  const parsed = Decimal.parse(formatF64(value));
  return parsed.ok ? parsed : fail(`invalid ${label}: ${parsed.message}`);
}

/**
 * The index of the level nearest `price`; the first one on a tie, 0 for no
 * levels (Rust `nearest_grid_index`).
 */
export function nearestGridIndex(
  prices: readonly Decimal[],
  price: Decimal
): number {
  let bestIndex = 0;
  let bestDistance: Decimal | null = null;
  for (let index = 0; index < prices.length; index += 1) {
    const difference = prices[index]?.checkedSub(price) ?? null;
    if (difference === null) {
      continue;
    }
    const distance = difference.abs();
    if (bestDistance === null || distance.cmp(bestDistance) < 0) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

/**
 * The rebalance of a `side` grid at `price` (Rust `grid_rebalance_plan`):
 * the cursor moves to the level nearest the price, and the position moves to
 * the quantity the grid holds there. A positive delta opens more (long buys,
 * short sells); a negative one reduces (long sells, short buys).
 *
 * `positionQuantity` is the size of the side's position (0 when flat). Null
 * when there are no levels, the price or the quantity per level is not
 * positive, or the target quantity or the delta overflows the decimal range
 * (Rust panics there).
 */
export function gridRebalancePlan(
  side: PositionSide,
  prices: readonly Decimal[],
  price: Decimal,
  quantityPerLevel: Decimal,
  positionQuantity: Decimal
): GridRebalancePlan | null {
  if (
    prices.length === 0 ||
    !price.isPositive() ||
    !quantityPerLevel.isPositive()
  ) {
    return null;
  }
  const currentIndex = nearestGridIndex(prices, price);
  const targetLevels =
    side === "long"
      ? Math.max(0, prices.length - (currentIndex + 1))
      : currentIndex;
  const targetQuantity = quantityPerLevel.checkedMul(
    new Decimal(BigInt(targetLevels), 0)
  );
  if (targetQuantity === null) {
    return null;
  }
  const quantityDelta = targetQuantity.checkedSub(positionQuantity);
  if (quantityDelta === null) {
    return null;
  }
  let order: GridRebalanceOrder | null = null;
  if (quantityDelta.isPositive()) {
    order = { side: openSide(side), reduceOnly: false };
  } else if (quantityDelta.isNegative()) {
    order = { side: closeSide(side), reduceOnly: true };
  }
  return { currentIndex, targetQuantity, quantityDelta, order };
}

/**
 * The grid levels (Rust `grid_prices`): `count + 1` raw levels, each rounded
 * to `tick` with ties to even; a level equal to the previous one is dropped.
 * The last raw level is exactly `upper`.
 */
export function gridPrices(
  lower: Decimal,
  upper: Decimal,
  count: number,
  spacing: GridSpacing,
  tick: Decimal
): ValueResult<Decimal[]> {
  if (
    !lower.isPositive() ||
    upper.cmp(lower) <= 0 ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > MAX_GRID_LEVELS ||
    !tick.isPositive()
  ) {
    return fail("Grid price range, count, or tick is invalid");
  }
  const lowerF64 = lower.toNumber();
  const ratio = Math.pow(upper.toNumber() / lowerF64, 1 / count);
  const span = upper.checkedSub(lower);
  const arithmeticStep =
    span === null ? null : span.checkedDiv(new Decimal(BigInt(count), 0));
  if (arithmeticStep === null) {
    return fail(OVERFLOW);
  }
  const prices: Decimal[] = [];
  for (let index = 0; index <= count; index += 1) {
    const raw = rawGridPrice(
      spacing,
      lower,
      arithmeticStep,
      lowerF64,
      ratio,
      index
    );
    if (!raw.ok) {
      return raw;
    }
    const price = roundToStep(index === count ? upper : raw.value, tick);
    if (price === null) {
      return fail(OVERFLOW);
    }
    const last = prices[prices.length - 1];
    if (last === undefined || !last.equals(price)) {
      prices.push(price);
    }
  }
  const increasing = prices.every((price, index) => {
    const previous = index === 0 ? undefined : prices[index - 1];
    return previous === undefined || previous.cmp(price) < 0;
  });
  if (prices.length < 3 || !increasing) {
    return fail("Grid range is too narrow for the configured price tick");
  }
  return ok(prices);
}

function rawGridPrice(
  spacing: GridSpacing,
  lower: Decimal,
  arithmeticStep: Decimal,
  lowerF64: number,
  ratio: number,
  index: number
): ValueResult<Decimal> {
  switch (spacing) {
    case "arithmetic": {
      const offset = arithmeticStep.checkedMul(new Decimal(BigInt(index), 0));
      const price = offset === null ? null : lower.checkedAdd(offset);
      return price === null ? fail(OVERFLOW) : ok(price);
    }
    case "geometric":
      return decimalFromF64(
        lowerF64 * Math.pow(ratio, index),
        "geometric Grid price"
      );
    default:
      return assertNever(spacing);
  }
}

/** Decimal places of a quantity step: `1` → 0, `0.001` → 3. */
function quantityPrecision(quantityStep: Decimal): number {
  return quantityStep.normalize().scale;
}

/** A quantity rounded half away from zero to `decimals`, without trailing zeros. */
function formatQuantity(value: Decimal, decimals: number): string {
  return value
    .roundDp(decimals, "midpoint_away_from_zero")
    .normalize()
    .toString();
}

/**
 * The smallest quantity that is a multiple of the step and at least the
 * symbol minimum (Rust `minimum_executable_quantity`). Null for a
 * non-positive step or an overflow.
 */
export function minimumExecutableQuantity(
  quantityStep: Decimal,
  minOrderQty: Decimal | null
): Decimal | null {
  const minimum = Decimal.max(minOrderQty ?? quantityStep, quantityStep);
  const steps = minimum.checkedDiv(quantityStep);
  return steps === null ? null : steps.ceil().checkedMul(quantityStep);
}

function gridPlanSizeError(
  label: string,
  unroundedQuantity: Decimal,
  quantity: Decimal,
  quantityStep: Decimal,
  minimum: Decimal | null,
  maximum: Decimal | null
): string | null {
  const precision = quantityPrecision(quantityStep);
  const quantityText = formatQuantity(quantity, precision);
  const estimateText = formatQuantity(
    unroundedQuantity,
    precision + QUANTITY_ESTIMATE_EXTRA_DECIMALS
  );
  const stepText = formatQuantity(quantityStep, precision);
  if (!quantity.isPositive()) {
    const executable =
      minimumExecutableQuantity(quantityStep, minimum) ??
      Decimal.max(minimum ?? quantityStep, quantityStep);
    return `${label} estimate ${estimateText} rounds down to ${quantityText} at quantity step ${stepText}; minimum executable quantity is ${formatQuantity(executable, precision)}`;
  }
  if (minimum !== null && quantity.cmp(minimum) < 0) {
    return `${label} ${quantityText} (estimate ${estimateText}) is below symbol minimum ${formatQuantity(minimum, precision)} at quantity step ${stepText}`;
  }
  if (maximum !== null && quantity.cmp(maximum) > 0) {
    return `${label} ${quantityText} (estimate ${estimateText}) exceeds symbol maximum ${formatQuantity(maximum, precision)}`;
  }
  return null;
}

/**
 * The plan with every size problem listed (Rust `grid_plan_preview`).
 * `anchorPrice` replaces the market price when choosing the current level.
 * Invalid bounds, increments or levels fail the whole preview.
 */
export function gridPlanPreview(
  action: GridAction,
  marketPrice: number,
  anchorPrice: Decimal | null,
  symbol: GridSymbol
): ValueResult<GridPlanPreview> {
  if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
    return fail("current market price must be finite and positive");
  }
  const lower = decimalFromF64(action.lower, "grid lower price");
  if (!lower.ok) {
    return lower;
  }
  const upper = decimalFromF64(action.upper, "grid upper price");
  if (!upper.ok) {
    return upper;
  }
  const market = decimalFromF64(marketPrice, "current market price");
  if (!market.ok) {
    return market;
  }
  const tick = symbol.priceTickSize;
  const quantityStep = symbol.qtyStepSize;
  if (
    !lower.value.isPositive() ||
    upper.value.cmp(lower.value) <= 0 ||
    !tick.isPositive() ||
    !quantityStep.isPositive()
  ) {
    return fail("Grid price bounds or symbol increments are invalid");
  }
  if (action.count < 2 || action.count > MAX_GRID_LEVELS) {
    return fail(`Grid level count must be between 2 and ${MAX_GRID_LEVELS}`);
  }
  const levels = gridPrices(
    lower.value,
    upper.value,
    action.count,
    action.spacing,
    tick
  );
  if (!levels.ok) {
    return levels;
  }
  const prices = levels.value;
  let priceSum: Decimal | null = Decimal.ZERO;
  for (const price of prices) {
    priceSum = priceSum === null ? null : priceSum.checkedAdd(price);
  }
  const unroundedQuantityPerLevel =
    priceSum === null ? null : action.amount.checkedDiv(priceSum);
  const quantityPerLevel =
    unroundedQuantityPerLevel === null
      ? null
      : floorToStep(unroundedQuantityPerLevel, quantityStep);
  const plannedGridNotional =
    quantityPerLevel === null || priceSum === null
      ? null
      : quantityPerLevel.checkedMul(priceSum);
  if (
    unroundedQuantityPerLevel === null ||
    quantityPerLevel === null ||
    plannedGridNotional === null
  ) {
    return fail(OVERFLOW);
  }
  const errors: string[] = [];
  const levelError = gridPlanSizeError(
    "Grid quantity per level",
    unroundedQuantityPerLevel,
    quantityPerLevel,
    quantityStep,
    symbol.minOrderQty,
    symbol.maxOrderQty
  );
  if (levelError !== null) {
    errors.push(levelError);
  }

  const currentIndex = nearestGridIndex(prices, anchorPrice ?? market.value);
  const entryGridLevels =
    action.side === "long"
      ? Math.max(0, prices.length - (currentIndex + 1))
      : currentIndex;
  const entryLevels = new Decimal(BigInt(entryGridLevels), 0);
  const unroundedEntryQuantity =
    unroundedQuantityPerLevel.checkedMul(entryLevels);
  const entryProduct = quantityPerLevel.checkedMul(entryLevels);
  const entryQuantity =
    entryProduct === null ? null : floorToStep(entryProduct, quantityStep);
  if (unroundedEntryQuantity === null || entryQuantity === null) {
    return fail(OVERFLOW);
  }
  if (entryGridLevels > 0) {
    const entryError = gridPlanSizeError(
      "Grid initial entry quantity",
      unroundedEntryQuantity,
      entryQuantity,
      quantityStep,
      symbol.minOrderQty,
      symbol.maxOrderQty
    );
    if (entryError !== null) {
      errors.push(entryError);
    }
  }

  const current = prices[currentIndex];
  let step: Decimal | null = null;
  if (current !== undefined) {
    for (const neighbour of [
      prices[currentIndex - 1],
      prices[currentIndex + 1],
    ]) {
      const difference =
        neighbour === undefined ? null : neighbour.checkedSub(current);
      if (difference !== null) {
        const distance = difference.abs();
        step = step === null ? distance : Decimal.min(step, distance);
      }
    }
  }

  return ok({
    plan: {
      prices,
      currentIndex,
      entryGridLevels,
      unroundedQuantityPerLevel,
      quantityPerLevel,
      unroundedEntryQuantity,
      entryQuantity,
      quantityStep,
      minOrderQty: symbol.minOrderQty,
      maxOrderQty: symbol.maxOrderQty,
      amount: action.amount,
      plannedGridNotional,
      step: step ?? Decimal.ZERO,
    },
    errors,
  });
}

/** The plan, or the first size problem (Rust `grid_plan`). */
export function gridPlan(
  action: GridAction,
  marketPrice: number,
  anchorPrice: Decimal | null,
  symbol: GridSymbol
): ValueResult<GridPlan> {
  const preview = gridPlanPreview(action, marketPrice, anchorPrice, symbol);
  if (!preview.ok) {
    return preview;
  }
  const [error] = preview.value.errors;
  return error === undefined ? ok(preview.value.plan) : fail(error);
}

/**
 * The size check of one grid order (Rust grid `ensure_order_size`); null
 * when the quantity is acceptable.
 */
export function ensureGridOrderSize(
  quantity: Decimal,
  minimum: Decimal | null,
  maximum: Decimal | null
): string | null {
  if (!quantity.isPositive()) {
    return `Grid order quantity ${quantity.toString()} rounded to zero`;
  }
  if (minimum !== null && quantity.cmp(minimum) < 0) {
    return `Grid order quantity ${quantity.toString()} is below the symbol minimum ${minimum.toString()}`;
  }
  if (maximum !== null && quantity.cmp(maximum) > 0) {
    return `Grid order quantity ${quantity.toString()} exceeds the symbol maximum ${maximum.toString()}`;
  }
  return null;
}

/** The sized grid effects of one `main` or `@on_action` evaluation. */
export type GridSizing = {
  readonly grid: readonly GridAction[];
  readonly gridUpdates: readonly GridUpdateAction[];
  /** `position.set_margin` results plus margins implied by grid amounts. */
  readonly positionMargins: readonly PositionMarginAction[];
  /** The sizing with the margins stored, for later evaluations. */
  readonly sizing: PositionSizing;
};

/**
 * Links `position.set_margin` and grid sizing after an evaluation (Rust
 * `resolve_grid_sizing`):
 * 1. A grid start with an explicit amount and no `position.set_margin` for
 *    its side sets that side's margin to amount / leverage.
 * 2. The margins are stored in the sizing (later ones win).
 * 3. Each start is sized with its amount, else its side's final margin ×
 *    leverage.
 * 4. A side whose margin changed without a start in this evaluation gets an
 *    amount update for its active grid (skipped when there is none).
 */
export function resolveGridSizing(
  sizing: PositionSizing,
  starts: readonly GridStart[],
  gridUpdates: readonly GridUpdateAction[],
  margins: readonly PositionMarginAction[]
): ValueResult<GridSizing> {
  if (margins.length > 0 && sizing.leverage === null) {
    return fail("position.set_margin requires a positive bot leverage");
  }
  const allMargins: PositionMarginAction[] = [...margins];
  for (const start of starts) {
    if (
      start.amount === null ||
      margins.some((action) => action.side === start.side)
    ) {
      continue;
    }
    const functionName = `algo.grid.${start.side}`;
    if (sizing.leverage === null) {
      return fail(`${functionName} amount requires a positive bot leverage`);
    }
    const quotient = start.amount.checkedDiv(sizing.leverage);
    const margin = quotient === null ? null : roundMargin(quotient);
    if (margin === null || !margin.isPositive()) {
      return fail(
        `${functionName} amount is too small for a positive position margin`
      );
    }
    allMargins.push({ side: start.side, margin });
  }
  const stored = applySizingMargins(sizing, allMargins);
  const grid: GridAction[] = [];
  for (const start of starts) {
    const amount = start.amount ?? gridAmount(stored, start.side);
    if (amount === null) {
      return fail(
        `algo.grid.${start.side} requires a positive ${start.side} position margin and bot leverage`
      );
    }
    grid.push({
      side: start.side,
      lower: start.lower,
      upper: start.upper,
      count: start.count,
      spacing: start.spacing,
      amount,
    });
  }
  const updates: GridUpdateAction[] = [...gridUpdates];
  const resized: PositionSide[] = [];
  for (const action of allMargins) {
    if (
      resized.includes(action.side) ||
      grid.some((start) => start.side === action.side)
    ) {
      continue;
    }
    resized.push(action.side);
    const amount = gridAmount(stored, action.side);
    if (amount !== null) {
      updates.push({
        side: action.side,
        update: { kind: "amount", amount },
        raiseIfMissing: false,
      });
    }
  }
  return ok({
    grid,
    gridUpdates: updates,
    positionMargins: allMargins,
    sizing: stored,
  });
}
