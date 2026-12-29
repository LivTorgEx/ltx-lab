/**
 * Grid sessions of the simulated account. Browser grids follow the live bot
 * (`workers/bot` `bot_runtime/grid.rs` and `grid_orders.rs`, and
 * `strategy_program/src/grid.rs`), not the server backtest. A session runs
 * one grid on one side; its plan (levels, quantity per level, anchor, entry)
 * comes from the engine (`gridPlan`).
 *
 * Start (`GridRuntime.start`, `algo.grid.long/short`):
 * - A side the bot direction excludes is ignored.
 * - In cash margin mode a short grid is refused with the live text "Grid
 *   short entries are not supported in cash margin mode"; nothing opens.
 * - The plan is anchored at the reference price (the level nearest to it).
 * - With entry levels (long: levels above the anchor, short: levels below
 *   it) the entry quantity is bought (long) or sold (short) at once as a
 *   market order at the reference price, with the market fee, mark
 *   `grid-{n}-entry` and note "QuantFlow grid entry".
 * - Without entry levels (a long grid anchored at its top level, a short
 *   grid at its bottom level) the session waits for the price: its entry is
 *   a limit order at the anchor level (the live range entry).
 * - `n` is a run-local session number (1, 2, …); live uses the command id.
 * - Not modelled: live adopts a position the side already holds, or refuses
 *   the start. The browser keeps that position and plans the grid at the
 *   reference price; the outcome carries a `not_modelled` note.
 *
 * Level orders (live `grid_level_order_plan` and `GridOrderWindow`):
 * - The window is `[cursor − 4, cursor + 4)`: 4 levels below the cursor and
 *   3 above it (the server backtest uses 4 on each side).
 * - Levels above the cursor sell, levels below it buy. The side that closes
 *   the grid position (sells for long, buys for short) is reduce-only and
 *   rests only while the side has an open position.
 * - The cursor level holds an order only while the entry has not filled and
 *   the side is flat, and only at the boundary: a long grid buys at its top
 *   level, a short grid sells at its bottom level (the range entry).
 * - Missing orders are placed nearest the cursor first. A reduce-only level
 *   is placed only while the open position, minus the side's resting
 *   reducing orders, still covers one more quantity per level.
 * - A level whose notional (quantity per level × price) is below the symbol
 *   `minNotional` is skipped.
 * - Every level rests as a limit order of the quantity per level, mark
 *   `grid-{n}-{level}`, note "QuantFlow grid level".
 *
 * Refresh (after a start, an update, a rebalance and every fill of the
 * session's side):
 * - The entry counts as filled once the side holds a position (live marks it
 *   on an opening level fill and on a position update); it stays filled.
 * - Session orders outside the window or no longer matching their level are
 *   cancelled, then missing levels are placed. An order that still matches
 *   stays as it is (same id, it may still fill in the current bar). New
 *   orders get new ids, so they fill only from the next bar: counter orders
 *   re-arm on the next bar (live re-arms within milliseconds).
 *
 * Fills (`GridRuntime.onFill`): a level order of the session that executed
 * moves the cursor to its level. A level order consumed without a fill (a
 * reduce-only order without a position) leaves the cursor where it is (live
 * treats it as a terminal update without a fill).
 *
 * Fast-move rebalance (`GridRuntime.rebalanceAt`, live
 * `reconcile_grid_cursor_from_position`): when the level nearest a price is
 * outside the cursor's window, a session whose entry filled moves its
 * position to the quantity the grid holds at that level (engine
 * `gridRebalancePlan`):
 * - A zero delta keeps the cursor.
 * - An order quantity below the symbol `minOrderQty`, or a notional below
 *   `minNotional`, changes nothing (live defers).
 * - Otherwise one market order of the delta executes at that price with the
 *   market fee, mark `grid-{n}-{level}`, note "QuantFlow grid rebalance".
 *   The cursor moves to the level, and the session's level orders are
 *   cancelled and placed again, so they fill from the next bar.
 * The runner checks it at the bar open and at each path vertex (first
 * extreme, second extreme, close), after the fills before it; live checks
 * every price event.
 *
 * Second start on an active side (live): the session is planned again at
 * the reference price. It keeps its session number, its position and its
 * entry state, and sends no entry order. A session still waiting for its
 * range entry keeps its cursor when the grid configuration is the same.
 *
 * Restore (`GridRuntime.restore`, a seeded run; live Grid recovery on a
 * worker restart, without in-flight orders):
 * - The saved session is planned at the reference price P0: levels and
 *   quantity per level from its amount. There is no entry order.
 * - The cursor is the saved one while it is a level, otherwise the level
 *   nearest P0.
 * - The entry counts as filled when the side holds a position or the cursor
 *   has entry levels (long: levels above it, short: levels below it).
 * - When the quantity the grid holds at the saved cursor (engine
 *   `gridRebalancePlan` at the cursor level) differs from the side's
 *   position by at least the symbol `minOrderQty`, the outcome carries a
 *   `not_modelled` note; the session goes on from the state as saved.
 * - The session gets a new run-local number, and its level orders are
 *   derived from the cursor and the position (refresh).
 *
 * Updates (`GridRuntime.update`, `algo.grid.set_count|set_lower_price|
 * set_upper_price` and the amount change of `position.set_margin`; live
 * `apply_grid_updates_with_price`):
 * - Updates of a side without an active session are skipped, unless one of
 *   them sets `raiseIfMissing`; then the whole update fails (engine
 *   `gridUpdateDirections`).
 * - Each updated side applies its updates in order, is checked, and is
 *   planned again at the reference price: new levels, quantity per level and
 *   cursor. All updated sides are checked and planned before any of them
 *   changes; on the first error nothing changes.
 * - Then every session whose entry filled is rebalanced at the reference
 *   price, also inside its window (live `force_rebalance`), and the orders of
 *   every session are refreshed.
 */
import {
  Decimal,
  MAX_GRID_LEVELS,
  POSITION_SIDES,
  closeSide,
  decimalFromF64,
  ensureGridOrderSize,
  executionDirections,
  fail,
  gridPlan,
  gridRebalancePlan,
  gridUpdateDirections,
  ok,
  openSide,
  roundToStep,
} from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import { QUANTITY_TOLERANCE } from "./positions";
import type {
  BotDirection,
  BotSymbol,
  GridAction,
  GridPlan,
  GridSymbol,
  GridUpdateAction,
  OrderSide,
  PositionSide,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestMarginMode, BacktestSeedGrid } from "../protocol";
import type { FillOutcome, SimAccount } from "./fills";
import type { RestingOrder, RestingOrderRequest } from "./orders";

/**
 * Levels below the cursor that hold level orders (live
 * `VISIBLE_GRID_LEVELS`); the window reaches one level less above it.
 */
export const GRID_VISIBLE_LEVELS = 4;

/** Note of the market entry of a grid. */
export const GRID_ENTRY_NOTE = "QuantFlow grid entry";

/** Note of a grid level order. */
export const GRID_LEVEL_NOTE = "QuantFlow grid level";

/** Note of the market order of a fast-move rebalance. */
export const GRID_REBALANCE_NOTE = "QuantFlow grid rebalance";

/** The live refusal of a short grid in cash margin mode. */
const CASH_SHORT_ERROR =
  "Grid short entries are not supported in cash margin mode";

/** Relative margin around a level midpoint where f64 cannot decide. */
const MIDPOINT_MARGIN = 1e-9;

const GRID_MARK_PREFIX = "grid-";
const LEVEL_MARK = /^grid-(\d+)-(\d+)$/;

/** The symbol increments and limits grid sessions use. */
export type GridRuntimeSymbol = GridSymbol & Pick<BotSymbol, "minNotional">;

/** The account operations grid sessions use; `SimAccount` fits. */
export type GridAccount = Pick<
  SimAccount,
  "orders" | "positions" | "executeMarket"
>;

export type GridRuntimeOptions = {
  readonly account: GridAccount;
  readonly symbol: GridRuntimeSymbol;
  /** The bot direction; a start on a side it excludes is ignored. */
  readonly direction: BotDirection;
  /**
   * The bot's margin mode; null or omitted counts as non-cash. In cash mode
   * a short grid is refused.
   */
  readonly marginMode?: BacktestMarginMode | null;
};

/** An active grid session. */
export type GridSession = {
  /** Run-local session number `n` of the marks `grid-{n}-…`. */
  readonly id: number;
  readonly side: PositionSide;
  /** The grid configuration the plan was built from. */
  readonly action: GridAction;
  /** The plan of the last start or update. */
  readonly plan: GridPlan;
  /** Level prices in ascending order (f64 of the plan levels). */
  readonly prices: readonly number[];
  /** The cursor level; it moves to every executed level and rebalance. */
  readonly currentIndex: number;
  /** Quantity of every level order (f64 of the plan quantity). */
  readonly quantityPerLevel: number;
  /**
   * The entry filled (live `entry_filled`): the market entry executed, or the
   * side has held a position since the start. Until then the session waits
   * for its range entry and is never rebalanced.
   */
  readonly entryFilled: boolean;
  /** Milliseconds of the start. */
  readonly startedAt: number;
  /** Milliseconds of the last start, update, cursor move or rebalance. */
  readonly updatedAt: number;
};

/** Levels of a visible window: `start` inclusive, `end` exclusive. */
export type GridLevelRange = {
  readonly start: number;
  readonly end: number;
};

/** What decides the order of each level (live `GridOrderWindow`). */
export type GridOrderWindow = {
  readonly side: PositionSide;
  /** Number of levels. */
  readonly gridLength: number;
  readonly currentIndex: number;
  readonly entryFilled: boolean;
  readonly hasOpenPosition: boolean;
};

/** The order a level keeps (live `GridLevelOrderPlan`). */
export type GridLevelOrderPlan = {
  readonly side: OrderSide;
  /** The order closes the grid position. */
  readonly reduceOnly: boolean;
};

/** Level orders a refresh cancelled and placed. */
export type GridOrderDelta = {
  /** Cancelled orders. */
  readonly cancelled: readonly RestingOrder[];
  /** Newly placed orders, in level order. */
  readonly placed: readonly RestingOrder[];
};

/** A fast-move rebalance that executed. */
export type GridRebalance = {
  /** The session with its cursor at the target level. */
  readonly session: GridSession;
  /** The cursor before the rebalance. */
  readonly fromIndex: number;
  /** The market order to the target quantity. */
  readonly execution: FillOutcome;
  /** The level orders cancelled and placed again after it. */
  readonly orders: GridOrderDelta;
};

/** The result of `GridRuntime.start`. */
export type GridStartOutcome =
  /** The bot direction excludes the side; nothing changed. */
  | { readonly kind: "ignored"; readonly side: PositionSide }
  /** A new session; `entry` is the market entry, null without entry levels. */
  | {
      readonly kind: "started";
      readonly session: GridSession;
      readonly entry: FillOutcome | null;
      readonly orders: GridOrderDelta;
      /**
       * A `not_modelled` message when the side already held a position (live
       * adopts or refuses it); null otherwise.
       */
      readonly notModelled: string | null;
    }
  /** The active session of the side was planned again. */
  | {
      readonly kind: "rebuilt";
      readonly session: GridSession;
      readonly orders: GridOrderDelta;
    };

/** The result of `GridRuntime.restore`. */
export type GridRestoreOutcome = {
  readonly session: GridSession;
  readonly orders: GridOrderDelta;
  /**
   * A `not_modelled` message when the saved cursor and the side's position
   * do not match; null otherwise.
   */
  readonly notModelled: string | null;
};

/** The result of `GridRuntime.update`. */
export type GridUpdateOutcome = {
  /** Sides whose session was planned again, in first-update order. */
  readonly applied: readonly PositionSide[];
  /** Sides skipped because they had no active session. */
  readonly skipped: readonly PositionSide[];
  /** The updated sessions after the refresh, in `applied` order. */
  readonly sessions: readonly GridSession[];
  /** Sessions the update rebalanced, long first. */
  readonly rebalances: readonly GridRebalance[];
  /** Level orders of the sessions the update did not rebalance. */
  readonly orders: GridOrderDelta;
};

/** The result of `GridRuntime.onFill` for a fill of a side with a session. */
export type GridFill = {
  /** The session after the fill. */
  readonly session: GridSession;
  /** The level whose order executed; null for any other fill of the side. */
  readonly level: number | null;
  readonly orders: GridOrderDelta;
};

/** A parsed level mark `grid-{n}-{level}`. */
export type GridLevelMark = {
  readonly sessionId: number;
  readonly level: number;
};

/** The mark of a level order or a rebalance: `grid-{n}-{level}`. */
export function gridLevelMark(sessionId: number, level: number): string {
  return `${GRID_MARK_PREFIX}${sessionId}-${level}`;
}

/** The mark of the market entry of a session: `grid-{n}-entry`. */
export function gridEntryMark(sessionId: number): string {
  return `${GRID_MARK_PREFIX}${sessionId}-entry`;
}

/** Session number and level of a level mark; null for any other mark. */
export function parseGridLevelMark(mark: string): GridLevelMark | null {
  const match = LEVEL_MARK.exec(mark);
  if (match === null) {
    return null;
  }
  const sessionId = Number(match[1]);
  const level = Number(match[2]);
  if (!Number.isSafeInteger(sessionId) || !Number.isSafeInteger(level)) {
    return null;
  }
  return { sessionId, level };
}

/**
 * The visible window around the cursor (live `grid_visible_levels`): from
 * `GRID_VISIBLE_LEVELS` levels below it up to, but not including,
 * `GRID_VISIBLE_LEVELS` levels above it.
 */
export function gridVisibleLevels(
  currentIndex: number,
  gridLength: number
): GridLevelRange {
  return {
    start: Math.max(0, currentIndex - GRID_VISIBLE_LEVELS),
    end: Math.min(gridLength, currentIndex + GRID_VISIBLE_LEVELS),
  };
}

/**
 * Whether the price moved past the resting level orders (live
 * `grid_price_index_is_anomaly`): the level nearest it, `observedIndex`, is
 * outside the window of the cursor at `currentIndex`.
 */
export function gridPriceIndexIsAnomaly(
  currentIndex: number,
  observedIndex: number,
  gridLength: number
): boolean {
  if (
    gridLength === 0 ||
    currentIndex >= gridLength ||
    observedIndex >= gridLength
  ) {
    return false;
  }
  const window = gridVisibleLevels(currentIndex, gridLength);
  return observedIndex < window.start || observedIndex >= window.end;
}

/** Long grids close their position above the cursor, short grids below it. */
function reducesAt(side: PositionSide, aboveCursor: boolean): boolean {
  switch (side) {
    case "long":
      return aboveCursor;
    case "short":
      return !aboveCursor;
    default:
      return assertNever(side);
  }
}

/**
 * The order level `index` keeps (live `grid_level_order_plan`); null when it
 * holds none. See the level order rules above.
 */
export function gridLevelOrderPlan(
  window: GridOrderWindow,
  index: number
): GridLevelOrderPlan | null {
  if (index === window.currentIndex) {
    if (window.entryFilled || window.hasOpenPosition) {
      return null;
    }
    switch (window.side) {
      case "long":
        return index + 1 === window.gridLength
          ? { side: "buy", reduceOnly: false }
          : null;
      case "short":
        return index === 0 ? { side: "sell", reduceOnly: false } : null;
      default:
        return assertNever(window.side);
    }
  }
  const aboveCursor = index > window.currentIndex;
  const closes = reducesAt(window.side, aboveCursor);
  if (closes && !window.hasOpenPosition) {
    return null;
  }
  return { side: aboveCursor ? "sell" : "buy", reduceOnly: closes };
}

/** Levels of the visible window that hold an order, ascending. */
export function gridDesiredLevels(window: GridOrderWindow): number[] {
  const { start, end } = gridVisibleLevels(
    window.currentIndex,
    window.gridLength
  );
  const levels: number[] = [];
  for (let index = start; index < end; index += 1) {
    if (gridLevelOrderPlan(window, index) !== null) {
      levels.push(index);
    }
  }
  return levels;
}

/**
 * Of the levels without an order (`missing`), the ones to place now,
 * ascending (live `GridOrderWindow::levels_to_place`). Levels nearest the
 * cursor go first; a reduce-only level only while `availableReduction`
 * still covers its `quantityPerLevel`.
 */
export function gridLevelsToPlace(
  window: GridOrderWindow,
  missing: readonly number[],
  availableReduction: number,
  quantityPerLevel: number
): number[] {
  const cursor = window.currentIndex;
  const ordered = [...missing].sort(
    (left, right) =>
      Math.abs(left - cursor) - Math.abs(right - cursor) || left - right
  );
  let available = availableReduction;
  const allowed: number[] = [];
  for (const index of ordered) {
    const plan = gridLevelOrderPlan(window, index);
    if (plan === null) {
      continue;
    }
    if (plan.reduceOnly) {
      if (available < quantityPerLevel * (1 - QUANTITY_TOLERANCE)) {
        continue;
      }
      available -= quantityPerLevel;
    }
    allowed.push(index);
  }
  return allowed.sort((left, right) => left - right);
}

/** The configuration after `updates` (all of one side), in order. */
function updatedAction(
  action: GridAction,
  updates: readonly GridUpdateAction[]
): GridAction {
  let updated = action;
  for (const { update } of updates) {
    switch (update.kind) {
      case "count":
        updated = { ...updated, count: update.count };
        break;
      case "amount":
        updated = { ...updated, amount: update.amount };
        break;
      case "lower_price":
        updated = { ...updated, lower: update.price };
        break;
      case "upper_price":
        updated = { ...updated, upper: update.price };
        break;
      default:
        return assertNever(update);
    }
  }
  return updated;
}

/** The live checks of an updated configuration; null when it is valid. */
function updatedActionError(action: GridAction): string | null {
  const side = action.side;
  if (!(action.lower > 0) || !(action.upper > action.lower)) {
    return `updated ${side} Grid upper price must be greater than its positive lower price`;
  }
  if (!(action.count >= 2 && action.count <= MAX_GRID_LEVELS)) {
    return `updated ${side} Grid count must be between 2 and ${MAX_GRID_LEVELS}`;
  }
  if (!action.amount.isPositive()) {
    return `updated ${side} Grid amount must be positive`;
  }
  return null;
}

/** Live compares the whole grid configuration. */
function sameAction(left: GridAction, right: GridAction): boolean {
  return (
    left.side === right.side &&
    left.lower === right.lower &&
    left.upper === right.upper &&
    left.count === right.count &&
    left.spacing === right.spacing &&
    left.amount.equals(right.amount)
  );
}

/** The note of a restored session whose cursor and position do not match. */
export const GRID_SEED_MISMATCH_NOTE =
  "The bot's saved Grid cursor and position do not match; the forecast starts from them as saved.";

function adoptionNote(side: PositionSide): string {
  return `${side} Grid started while a ${side} position was open: live adopts or refuses that position; the browser keeps it and plans the grid at the current price`;
}

type SessionPlan = {
  readonly id: number;
  readonly action: GridAction;
  readonly plan: GridPlan;
  readonly currentIndex: number;
  readonly entryFilled: boolean;
  readonly startedAt: number;
  readonly updatedAt: number;
};

function planSession(input: SessionPlan): GridSession {
  return {
    id: input.id,
    side: input.action.side,
    action: input.action,
    plan: input.plan,
    prices: input.plan.prices.map((price) => price.toNumber()),
    currentIndex: input.currentIndex,
    quantityPerLevel: input.plan.quantityPerLevel.toNumber(),
    entryFilled: input.entryFilled,
    startedAt: input.startedAt,
    updatedAt: input.updatedAt,
  };
}

/**
 * Whether the level nearest `price` is surely inside the session's window,
 * decided in f64. Prices within a tiny margin of the midpoint between the
 * window's edge level and the level beyond it are left to the exact
 * decimal check (a tie goes to the lower level).
 */
function surelyInsideWindow(session: GridSession, price: number): boolean {
  const { prices, currentIndex } = session;
  const { start, end } = gridVisibleLevels(currentIndex, prices.length);
  const below = prices[start - 1];
  const first = prices[start];
  if (below !== undefined && first !== undefined) {
    const midpoint = (below + first) / 2;
    if (!(price > midpoint + Math.abs(midpoint) * MIDPOINT_MARGIN)) {
      return false;
    }
  }
  const last = prices[end - 1];
  const above = prices[end];
  if (last !== undefined && above !== undefined) {
    const midpoint = (last + above) / 2;
    if (!(price < midpoint - Math.abs(midpoint) * MIDPOINT_MARGIN)) {
      return false;
    }
  }
  return Number.isFinite(price);
}

/** The grid sessions of one run, at most one per side. */
export class GridRuntime {
  private readonly account: GridAccount;
  private readonly symbol: GridRuntimeSymbol;
  private readonly sides: readonly PositionSide[];
  private readonly marginMode: BacktestMarginMode | null;
  private readonly active = new Map<PositionSide, GridSession>();
  private nextSessionId = 1;

  constructor(options: GridRuntimeOptions) {
    this.account = options.account;
    this.symbol = options.symbol;
    this.sides = executionDirections(options.direction, "both");
    this.marginMode = options.marginMode ?? null;
  }

  /** The active session of `side`. */
  session(side: PositionSide): GridSession | undefined {
    return this.active.get(side);
  }

  /** Active sessions, long first. */
  sessions(): GridSession[] {
    const sessions: GridSession[] = [];
    for (const side of POSITION_SIDES) {
      const session = this.active.get(side);
      if (session !== undefined) {
        sessions.push(session);
      }
    }
    return sessions;
  }

  /** Whether `side` has an active session. */
  hasActiveGrid(side: PositionSide): boolean {
    return this.active.has(side);
  }

  /**
   * Starts a grid at `referencePrice` and `time`, or plans the active session
   * of its side again (see the start rules above). Fails with the cash-mode
   * refusal, the plan error (bounds, count, sizes) or when the amount is not
   * positive; nothing changes then.
   */
  start(
    action: GridAction,
    referencePrice: number,
    time: number
  ): ValueResult<GridStartOutcome> {
    if (!this.sides.includes(action.side)) {
      return ok({ kind: "ignored", side: action.side });
    }
    if (this.marginMode === "cash" && action.side === "short") {
      return fail(CASH_SHORT_ERROR);
    }
    if (!action.amount.isPositive()) {
      return fail("Grid USD/USDT amount must be positive");
    }
    const planned = gridPlan(action, referencePrice, null, this.symbol);
    if (!planned.ok) {
      return planned;
    }
    const plan = planned.value;
    const current = this.active.get(action.side);
    if (current !== undefined) {
      const keepWaiting =
        !current.entryFilled && sameAction(current.action, action);
      const refreshed = this.refresh(
        planSession({
          id: current.id,
          action,
          plan,
          currentIndex: keepWaiting ? current.currentIndex : plan.currentIndex,
          entryFilled: current.entryFilled,
          startedAt: current.startedAt,
          updatedAt: time,
        }),
        time,
        false
      );
      return ok({ kind: "rebuilt", ...refreshed });
    }
    const id = this.nextSessionId;
    const notModelled =
      this.account.positions.get(action.side) === undefined
        ? null
        : adoptionNote(action.side);
    let entry: FillOutcome | null = null;
    if (plan.entryGridLevels > 0) {
      const executed = this.account.executeMarket(
        {
          positionSide: action.side,
          side: openSide(action.side),
          quantity: plan.entryQuantity.toNumber(),
          reduceOnly: false,
          mark: gridEntryMark(id),
          note: GRID_ENTRY_NOTE,
        },
        referencePrice,
        time
      );
      if (!executed.ok) {
        return executed;
      }
      entry = executed.value;
    }
    this.nextSessionId += 1;
    const refreshed = this.refresh(
      planSession({
        id,
        action,
        plan,
        currentIndex: plan.currentIndex,
        entryFilled: entry !== null,
        startedAt: time,
        updatedAt: time,
      }),
      time,
      false
    );
    return ok({ kind: "started", ...refreshed, entry, notModelled });
  }

  /**
   * Continues a running bot's Grid session at `referencePrice` (P0) and
   * `time` (see the restore rules above). Restore the side's position first.
   * Fails when the bot direction excludes the side, with the cash-mode
   * refusal, when the side already has a session, the amount is not a
   * positive decimal, the cursor is not a non-negative whole number, or the
   * plan fails; nothing changes then.
   */
  restore(
    seed: BacktestSeedGrid,
    referencePrice: number,
    time: number
  ): ValueResult<GridRestoreOutcome> {
    if (!this.sides.includes(seed.side)) {
      return fail(`the bot direction does not allow a ${seed.side} Grid`);
    }
    if (this.marginMode === "cash" && seed.side === "short") {
      return fail(CASH_SHORT_ERROR);
    }
    if (this.active.has(seed.side)) {
      return fail(`the seed has more than one ${seed.side} Grid`);
    }
    const amount = Decimal.parse(seed.amount);
    if (!amount.ok || !amount.value.isPositive()) {
      return fail(
        `the seed ${seed.side} Grid amount must be a positive decimal`
      );
    }
    if (!Number.isSafeInteger(seed.currentIndex) || seed.currentIndex < 0) {
      return fail(
        `the seed ${seed.side} Grid cursor must be a non-negative whole number`
      );
    }
    const action: GridAction = {
      side: seed.side,
      lower: seed.lower,
      upper: seed.upper,
      count: seed.count,
      spacing: seed.spacing,
      amount: amount.value,
    };
    const planned = gridPlan(action, referencePrice, null, this.symbol);
    if (!planned.ok) {
      return planned;
    }
    const plan = planned.value;
    const levels = plan.prices.length;
    const currentIndex =
      seed.currentIndex < levels ? seed.currentIndex : plan.currentIndex;
    const entryLevels =
      seed.side === "long" ? levels - currentIndex - 1 : currentIndex;
    const hasPosition = this.account.positions.get(seed.side) !== undefined;
    const notModelled = this.seedMatches(seed.side, plan, currentIndex)
      ? null
      : GRID_SEED_MISMATCH_NOTE;
    const id = this.nextSessionId;
    this.nextSessionId += 1;
    const refreshed = this.refresh(
      planSession({
        id,
        action,
        plan,
        currentIndex,
        entryFilled: hasPosition || entryLevels > 0,
        startedAt: time,
        updatedAt: time,
      }),
      time,
      false
    );
    return ok({ ...refreshed, notModelled });
  }

  /**
   * Applies grid updates at `referencePrice` and `time` (see the update
   * rules above). Fails without any change when a side with
   * `raiseIfMissing` has no session, or an updated configuration or its
   * plan is invalid.
   */
  update(
    updates: readonly GridUpdateAction[],
    referencePrice: number,
    time: number
  ): ValueResult<GridUpdateOutcome> {
    const directions = gridUpdateDirections(updates, (side) =>
      this.active.has(side)
    );
    if (!directions.ok) {
      return directions;
    }
    const replanned: GridSession[] = [];
    for (const side of directions.value) {
      const current = this.active.get(side);
      if (current === undefined) {
        return fail(`cannot update ${side} Grid because no active Grid exists`);
      }
      const action = updatedAction(
        current.action,
        updates.filter((update) => update.side === side)
      );
      const error = updatedActionError(action);
      if (error !== null) {
        return fail(error);
      }
      const planned = gridPlan(action, referencePrice, null, this.symbol);
      if (!planned.ok) {
        return planned;
      }
      replanned.push(
        planSession({
          id: current.id,
          action,
          plan: planned.value,
          currentIndex: planned.value.currentIndex,
          entryFilled: current.entryFilled,
          startedAt: current.startedAt,
          updatedAt: time,
        })
      );
    }
    const skipped: PositionSide[] = [];
    for (const update of updates) {
      if (
        !directions.value.includes(update.side) &&
        !skipped.includes(update.side)
      ) {
        skipped.push(update.side);
      }
    }
    if (replanned.length === 0) {
      return ok({
        applied: [],
        skipped,
        sessions: [],
        rebalances: [],
        orders: { cancelled: [], placed: [] },
      });
    }
    for (const session of replanned) {
      this.active.set(session.side, session);
    }
    const rebalances: GridRebalance[] = [];
    const cancelled: RestingOrder[] = [];
    const placed: RestingOrder[] = [];
    for (const side of POSITION_SIDES) {
      const session = this.active.get(side);
      if (session === undefined) {
        continue;
      }
      const rebalanced = this.rebalance(session, referencePrice, time, true);
      if (rebalanced !== null) {
        rebalances.push(rebalanced);
        continue;
      }
      const { orders } = this.refresh(session, time, false);
      cancelled.push(...orders.cancelled);
      placed.push(...orders.placed);
    }
    const sessions: GridSession[] = [];
    for (const side of directions.value) {
      const session = this.active.get(side);
      if (session !== undefined) {
        sessions.push(session);
      }
    }
    return ok({
      applied: directions.value,
      skipped,
      sessions,
      rebalances,
      orders: { cancelled, placed },
    });
  }

  /**
   * Books a fill outcome of the account at `time`: a level order of the
   * session that executed moves the cursor, then the session of the fill's
   * side is refreshed. Call it for every fill outcome; null when the side
   * has no session.
   */
  onFill(outcome: FillOutcome, time: number): GridFill | null {
    const session = this.active.get(outcome.positionSide);
    if (session === undefined) {
      return null;
    }
    const level = executedLevel(session, outcome);
    const moved =
      level === null || level === session.currentIndex
        ? session
        : { ...session, currentIndex: level, updatedAt: time };
    const refreshed = this.refresh(moved, time, false);
    return { ...refreshed, level };
  }

  /**
   * The fast-move rebalance of every session at `price` and `time` (see the
   * rebalance rules above), long first; the rebalances that executed.
   */
  rebalanceAt(price: number, time: number): GridRebalance[] {
    const rebalances: GridRebalance[] = [];
    for (const side of POSITION_SIDES) {
      const session = this.active.get(side);
      if (session === undefined) {
        continue;
      }
      const rebalanced = this.rebalance(session, price, time, false);
      if (rebalanced !== null) {
        rebalances.push(rebalanced);
      }
    }
    return rebalances;
  }

  /**
   * Ends every session (`bot.stop`): cancels their level orders at `time`
   * and returns them. Positions stay open.
   */
  stop(time: number): RestingOrder[] {
    const cancelled: RestingOrder[] = [];
    for (const session of this.sessions()) {
      for (const order of this.sessionOrders(session.id)) {
        const removed = this.account.orders.cancel(order.id, time);
        if (removed !== null) {
          cancelled.push(removed);
        }
      }
    }
    this.active.clear();
    return cancelled;
  }

  /**
   * The rebalance of `session` at `price`; null when nothing executes. With
   * `force` the price need not be outside the window (live
   * `force_rebalance`).
   */
  private rebalance(
    session: GridSession,
    price: number,
    time: number,
    force: boolean
  ): GridRebalance | null {
    const { plan } = session;
    if (
      !session.entryFilled ||
      plan.prices.length === 0 ||
      !plan.quantityPerLevel.isPositive() ||
      (!force && surelyInsideWindow(session, price))
    ) {
      return null;
    }
    const mark = decimalFromF64(price, "grid rebalance price");
    const positionQuantity = this.positionQuantity(session.side);
    if (!mark.ok || positionQuantity === null) {
      return null;
    }
    const target = gridRebalancePlan(
      session.side,
      plan.prices,
      mark.value,
      plan.quantityPerLevel,
      positionQuantity
    );
    if (
      target === null ||
      target.order === null ||
      (!force &&
        !gridPriceIndexIsAnomaly(
          session.currentIndex,
          target.currentIndex,
          plan.prices.length
        ))
    ) {
      return null;
    }
    const delta = target.quantityDelta.abs();
    const maximum = this.symbol.maxOrderQty;
    const quantity = maximum === null ? delta : Decimal.min(delta, maximum);
    if (
      ensureGridOrderSize(quantity, this.symbol.minOrderQty, maximum) !==
        null ||
      this.belowMinNotional(quantity, mark.value)
    ) {
      return null;
    }
    const executed = this.account.executeMarket(
      {
        positionSide: session.side,
        side: target.order.side,
        quantity: quantity.toNumber(),
        reduceOnly: target.order.reduceOnly,
        mark: gridLevelMark(session.id, target.currentIndex),
        note: GRID_REBALANCE_NOTE,
      },
      price,
      time
    );
    if (!executed.ok) {
      return null;
    }
    const refreshed = this.refresh(
      { ...session, currentIndex: target.currentIndex, updatedAt: time },
      time,
      true
    );
    return {
      session: refreshed.session,
      fromIndex: session.currentIndex,
      execution: executed.value,
      orders: refreshed.orders,
    };
  }

  /**
   * Whether the side's position is the quantity the grid holds at level
   * `currentIndex` of `plan`, within the symbol `minOrderQty` (below it live
   * changes nothing).
   */
  private seedMatches(
    side: PositionSide,
    plan: GridPlan,
    currentIndex: number
  ): boolean {
    const level = plan.prices[currentIndex];
    const positionQuantity = this.positionQuantity(side);
    if (level === undefined || positionQuantity === null) {
      return true;
    }
    const target = gridRebalancePlan(
      side,
      plan.prices,
      level,
      plan.quantityPerLevel,
      positionQuantity
    );
    return (
      target === null ||
      ensureGridOrderSize(
        target.quantityDelta.abs(),
        this.symbol.minOrderQty,
        null
      ) !== null
    );
  }

  /** The side's position as an exact decimal on the quantity step; 0 when flat. */
  private positionQuantity(side: PositionSide): Decimal | null {
    const position = this.account.positions.get(side);
    if (position === undefined) {
      return Decimal.ZERO;
    }
    const quantity = decimalFromF64(position.quantity, "grid position");
    return quantity.ok
      ? roundToStep(quantity.value, this.symbol.qtyStepSize)
      : null;
  }

  private belowMinNotional(quantity: Decimal, price: Decimal): boolean {
    const minimum = this.symbol.minNotional;
    if (minimum === null) {
      return false;
    }
    const notional = quantity.checkedMul(price);
    return notional === null || notional.cmp(minimum) < 0;
  }

  /**
   * The open position of `side` minus the remaining quantity of its resting
   * reducing orders (live `available_reduction_quantity`).
   */
  private availableReduction(side: PositionSide): number {
    const position = this.account.positions.get(side);
    if (position === undefined) {
      return 0;
    }
    const reducing = closeSide(side);
    let reserved = 0;
    for (const order of this.account.orders.active()) {
      if (order.positionSide === side && order.side === reducing) {
        reserved += order.quantity;
      }
    }
    return Math.max(0, position.quantity - reserved);
  }

  /** Active level orders of session `sessionId`, in placement order. */
  private sessionOrders(sessionId: number): RestingOrder[] {
    return this.account.orders
      .active()
      .filter(
        (order) =>
          order.origin === "grid" &&
          parseGridLevelMark(order.mark)?.sessionId === sessionId
      );
  }

  /** The level order request of `level`, or null when it holds none. */
  private levelRequest(
    session: GridSession,
    window: GridOrderWindow,
    level: number
  ): RestingOrderRequest | null {
    const plan = gridLevelOrderPlan(window, level);
    const price = session.prices[level];
    const quantity = session.quantityPerLevel;
    if (
      plan === null ||
      price === undefined ||
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      return null;
    }
    return {
      mark: gridLevelMark(session.id, level),
      origin: "grid",
      positionSide: session.side,
      side: plan.side,
      orderType: "limit",
      price,
      quantity,
      reduceOnly: plan.reduceOnly,
      note: GRID_LEVEL_NOTE,
      fingerprint: `${plan.side}:${price}:${quantity}:${
        plan.reduceOnly ? "reduce" : "open"
      }`,
    };
  }

  /**
   * Stores `session` and brings its level orders to the window (see the
   * refresh rules above). With `rearm` every session order is cancelled and
   * placed again.
   */
  private refresh(
    session: GridSession,
    time: number,
    rearm: boolean
  ): { readonly session: GridSession; readonly orders: GridOrderDelta } {
    const hasOpenPosition =
      this.account.positions.get(session.side) !== undefined;
    const current =
      session.entryFilled || !hasOpenPosition
        ? session
        : { ...session, entryFilled: true };
    this.active.set(current.side, current);
    const window: GridOrderWindow = {
      side: current.side,
      gridLength: current.prices.length,
      currentIndex: current.currentIndex,
      entryFilled: current.entryFilled,
      hasOpenPosition,
    };
    const desired = new Map<number, RestingOrderRequest>();
    for (const level of gridDesiredLevels(window)) {
      const request = this.levelRequest(current, window, level);
      if (request !== null) {
        desired.set(level, request);
      }
    }
    const cancelled: RestingOrder[] = [];
    const resting = new Set<number>();
    for (const order of this.sessionOrders(current.id)) {
      const level = parseGridLevelMark(order.mark)?.level;
      const wanted = level === undefined ? undefined : desired.get(level);
      if (
        !rearm &&
        level !== undefined &&
        wanted !== undefined &&
        wanted.fingerprint === order.fingerprint
      ) {
        resting.add(level);
        continue;
      }
      const removed = this.account.orders.cancel(order.id, time);
      if (removed !== null) {
        cancelled.push(removed);
      }
    }
    const missing = [...desired.keys()].filter((level) => !resting.has(level));
    const placed: RestingOrder[] = [];
    for (const level of gridLevelsToPlace(
      window,
      missing,
      this.availableReduction(current.side),
      current.quantityPerLevel
    )) {
      const request = desired.get(level);
      const price = current.plan.prices[level];
      if (
        request === undefined ||
        price === undefined ||
        this.belowMinNotional(current.plan.quantityPerLevel, price)
      ) {
        continue;
      }
      // Requests always have a mark and a finite, positive price and
      // quantity, so the book accepts them.
      const outcome = this.account.orders.place(request, time);
      if (!outcome.ok || outcome.value.kind === "unchanged") {
        continue;
      }
      if (outcome.value.replaced !== null) {
        cancelled.push(outcome.value.replaced);
      }
      placed.push(outcome.value.order);
    }
    return { session: current, orders: { cancelled, placed } };
  }
}

/** The level of a session level order that executed; null otherwise. */
function executedLevel(
  session: GridSession,
  outcome: FillOutcome
): number | null {
  if (
    outcome.kind !== "execution" ||
    outcome.order === null ||
    outcome.order.origin !== "grid"
  ) {
    return null;
  }
  const mark = parseGridLevelMark(outcome.order.mark);
  if (
    mark === null ||
    mark.sessionId !== session.id ||
    mark.level >= session.prices.length
  ) {
    return null;
  }
  return mark.level;
}
