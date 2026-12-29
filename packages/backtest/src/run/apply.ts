/**
 * The simulated bot of a run: the account, grid sessions and bot
 * configuration the program trades on, and how a handler's effects are
 * applied to them (live `apply_bot_actions`, `dispatch_bot_signal_action`,
 * `apply_bot_action_effects` and the startup `main` path).
 *
 * Order of a handler's effects (live):
 * - `main()` (startup) and `@on_signal` (the start signal and scenario
 *   signals): alerts and reports, grid updates, position margins, the action
 *   batch, then the grid starts.
 * - `@on_action`: alerts and reports, grid starts, grid updates, position
 *   margins, then the action batch.
 * - `@on_indicator` and event handlers: alerts and reports, the action batch
 *   (the engine refuses grid actions and margins there).
 * A failing step ends the handler's effects (live returns the error), except
 * for the startup `main`, whose steps fail one by one (live logs and goes
 * on). Every failure is a `handler_error` diagnostic and marker.
 *
 * The action batch is applied in the engine's live order (close, cancel
 * entry, update entry price, protections, open, cancel orders, place orders,
 * stop) and stops at the first error. After a batch the take-profit and
 * stop-loss levels are checked at the current price (live
 * `process_internal_protection_exit`).
 *
 * Action rules:
 * - `position.close`: market close of the whole side at the current price;
 *   no position = no-op.
 * - `position.cancel` / `position.update_entry_price`: need exactly one
 *   pending `position.open` entry of the side (engine `pendingEntry`).
 * - Protections: checked with the live texts, then kept per side.
 * - `position.open`: sized from the requested quantity, capped by
 *   `auto_max_amount / reference price` and floored to the quantity step.
 *   Below the symbol minimum it is skipped (`skipped_open`), as live. A
 *   market open fills at once at the current price; a limit or stop-market
 *   open rests at its price (default: the current price).
 * - `order.place`: a limit order kept per mark, sized like an open; a size
 *   problem is an error. The same request again is a no-op, a changed one
 *   replaces the order. A reduce-only order for a side without a position
 *   is not placed (live).
 * - `order.cancel`: cancels the program order or pending entry of the mark;
 *   an unknown mark is a no-op.
 * - `bot.stop`: the bot stops (no more handlers) and every resting order and
 *   grid session is cancelled. Positions stay open and are closed at the end
 *   of the run.
 *
 * Marks of the form `grid-{n}-{level}` and `grid-{n}-entry` are reserved for
 * grid orders: the account keeps one order per mark, so a program order
 * with such a mark would replace a grid level.
 *
 * Every fill also feeds the compounding of `auto_max_amount`: when a fill
 * closes a position, its net PnL (gross realized − fees) is added to the
 * configuration's realized PnL (live full-close-only compounding).
 */
import {
  applyPositionMargins,
  autoMaxAmount,
  decimalFromF64,
  ensureOrderSize,
  formatEngineError,
  openSide,
  orderFingerprint,
  pendingEntry,
  positionOpenQuantity,
  protectionError,
} from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import { handlerLabel } from "./events";
import type {
  BotAction,
  BotConfig,
  BotHost,
  BotOrderSnapshot,
  BotOpenPositionAction,
  BotPlaceOrderAction,
  BotPositionSnapshot,
  BotRunNote,
  BotRunOutcome,
  BotRunSuccess,
  BotSetProtectionAction,
  BotSymbol,
  GridAction,
  GridUpdateAction,
  PositionMarginAction,
} from "@ltx-lab/engine";
import type {
  BacktestAlertMarker,
  BacktestDiagnosticDraft,
  BacktestHandlerErrorMarker,
  BacktestReportMarker,
  BacktestScenarioMarker,
} from "../result";
import type { FillOutcome, SimAccount } from "../sim/fills";
import type { GridRebalance, GridRuntime } from "../sim/grid";
import type { PlaceOutcome } from "../sim/orders";
import type { ProtectionPatch } from "../sim/positions";
import type { RunEventQueue } from "./events";

/** Fields the result log fills in: the id, the repeat count and the bars. */
type MarkerLogFields =
  | "id"
  | "count"
  | "last_time"
  | "bar_time"
  | "last_bar_time";

/** One occurrence of a result marker, before the log lists it. */
export type BacktestMarkerDraft =
  | Omit<BacktestScenarioMarker, MarkerLogFields>
  | Omit<BacktestAlertMarker, MarkerLogFields>
  | Omit<BacktestReportMarker, MarkerLogFields>
  | Omit<BacktestHandlerErrorMarker, MarkerLogFields>;

/** Where the run records markers and diagnostics. */
export type RunLog = {
  marker(marker: BacktestMarkerDraft): void;
  diagnostic(diagnostic: BacktestDiagnosticDraft): void;
};

/** Which kind of handler produced the effects. */
export type ApplyMode = "startup" | "signal" | "action" | "indicator" | "event";

/** Marks of grid orders: `grid-{n}-{level}` and `grid-{n}-entry`. */
const RESERVED_MARK = /^grid-\d+-(\d+|entry)$/;

/** The error of a program mark reserved for grid orders; null when free. */
export function reservedMarkError(mark: string): string | null {
  return RESERVED_MARK.test(mark)
    ? `order mark \`${mark}\` is reserved for grid orders`
    : null;
}

export type SimBotOptions = {
  readonly symbol: BotSymbol;
  readonly account: SimAccount;
  readonly grid: GridRuntime;
  readonly events: RunEventQueue;
  readonly log: RunLog;
  readonly config: BotConfig;
  /** Clock of the startup run: time (ms) and current price. */
  readonly time: number;
  readonly price: number;
};

type Step = () => string | null;

/** Indexes of generated marks inside one action batch. */
type BatchMarks = {
  readonly batch: number;
  close: number;
  open: number;
};

/** The simulated bot: host of the program and target of its effects. */
export class SimBot implements BotHost {
  readonly symbol: BotSymbol;
  readonly account: SimAccount;
  readonly grid: GridRuntime;
  private readonly events: RunEventQueue;
  private readonly log: RunLog;
  private botConfig: BotConfig;
  private clockTime: number;
  private clockPrice: number;
  private halted = false;
  private batches = 0;

  constructor(options: SimBotOptions) {
    this.symbol = options.symbol;
    this.account = options.account;
    this.grid = options.grid;
    this.events = options.events;
    this.log = options.log;
    this.botConfig = options.config;
    this.clockTime = options.time;
    this.clockPrice = options.price;
  }

  config(): BotConfig {
    return this.botConfig;
  }

  positions(): readonly BotPositionSnapshot[] {
    return this.account.positionSnapshots(this.clockPrice);
  }

  orders(): readonly BotOrderSnapshot[] {
    return this.account.orderSnapshots();
  }

  currentPrice(): number {
    return this.clockPrice;
  }

  /** Milliseconds of the simulated clock (`datetime.now()`). */
  get time(): number {
    return this.clockTime;
  }

  /** Whether `bot.stop` ran. */
  get stopped(): boolean {
    return this.halted;
  }

  /** Moves the simulated clock. */
  at(time: number, price: number): void {
    this.clockTime = time;
    this.clockPrice = price;
  }

  /**
   * Books a fill outcome of the account: compounding on a full close, the
   * order and position events, and the grid refresh of the fill's side (the
   * cursor moves on a level fill).
   */
  recordFill(outcome: FillOutcome): void {
    this.events.filled(outcome);
    if (
      outcome.kind === "execution" &&
      outcome.closed &&
      outcome.closedNetPnl !== null
    ) {
      this.compound(outcome.closedNetPnl);
    }
    const moved = this.grid.onFill(outcome, outcome.time);
    if (moved !== null) {
      this.events.gridDelta(moved.orders, outcome.time);
    }
  }

  /**
   * The grid fast-move rebalance at the current price (the runner checks it
   * at the bar open and every path vertex): each rebalance fill is booked,
   * then its level orders.
   */
  rebalanceGrids(): void {
    this.recordRebalances(
      this.grid.rebalanceAt(this.clockPrice, this.clockTime)
    );
  }

  /** Applies the outcome of one handler run (see the module rules). */
  applyOutcome(outcome: BotRunOutcome, mode: ApplyMode): void {
    const label = handlerLabel(outcome.handler);
    if (outcome.kind === "error") {
      this.handlerError(label, formatEngineError(outcome.error));
      return;
    }
    this.notes(outcome.notes);
    for (const step of this.steps(outcome, mode)) {
      if (this.halted) {
        return;
      }
      const error = step();
      if (error !== null) {
        this.handlerError(label, error);
        if (mode !== "startup") {
          return;
        }
      }
    }
  }

  /**
   * Closes the positions whose take-profit or stop-loss the current price
   * reached (live internal protection check).
   */
  protectionCheck(): void {
    for (const execution of this.account.protectionExitsAtPrice(
      this.clockPrice,
      this.clockTime
    )) {
      this.recordFill(execution);
    }
  }

  private steps(outcome: BotRunSuccess, mode: ApplyMode): Step[] {
    const starts = outcome.grid.map(
      (action): Step =>
        () =>
          this.startGrid(action)
    );
    const updates: Step = () => this.updateGrids(outcome.gridUpdates);
    const margins: Step = () => this.applyMargins(outcome.positionMargins);
    const actions: Step = () => this.applyBatch(outcome.actions);
    switch (mode) {
      case "action":
        return [...starts, updates, margins, actions];
      case "startup":
      case "signal":
      case "indicator":
      case "event":
        return [updates, margins, actions, ...starts];
      default:
        return assertNever(mode);
    }
  }

  private notes(notes: readonly BotRunNote[]): void {
    for (const note of notes) {
      switch (note.kind) {
        case "alert":
          this.log.marker({
            kind: "alert",
            time: this.clockTime,
            price: this.clockPrice,
            severity: note.severity,
            message: note.message,
          });
          break;
        case "report":
          this.log.marker({
            kind: "report",
            time: this.clockTime,
            price: this.clockPrice,
            payload: note.payload,
          });
          break;
        default:
          assertNever(note);
      }
    }
  }

  private handlerError(handler: string, message: string): void {
    this.log.diagnostic({
      time: this.clockTime,
      kind: "handler_error",
      message: `${handler}: ${message}`,
    });
    this.log.marker({
      kind: "handler_error",
      time: this.clockTime,
      price: this.clockPrice,
      handler,
      message,
    });
  }

  private compound(netPnl: number): void {
    const pnl = decimalFromF64(netPnl, "closed position PnL");
    if (!pnl.ok) {
      return;
    }
    const realizedPnl = this.botConfig.realizedPnl.checkedAdd(pnl.value);
    if (realizedPnl !== null) {
      this.botConfig = { ...this.botConfig, realizedPnl };
    }
  }

  private startGrid(action: GridAction): string | null {
    const started = this.grid.start(action, this.clockPrice, this.clockTime);
    if (!started.ok) {
      return started.message;
    }
    const outcome = started.value;
    switch (outcome.kind) {
      case "ignored":
        return null;
      case "started":
        if (outcome.notModelled !== null) {
          this.log.diagnostic({
            time: this.clockTime,
            kind: "not_modelled",
            message: outcome.notModelled,
          });
        }
        if (outcome.entry !== null) {
          this.recordFill(outcome.entry);
        }
        this.events.gridDelta(outcome.orders, this.clockTime);
        return null;
      case "rebuilt":
        this.events.gridDelta(outcome.orders, this.clockTime);
        return null;
      default:
        return assertNever(outcome);
    }
  }

  private updateGrids(updates: readonly GridUpdateAction[]): string | null {
    if (updates.length === 0) {
      return null;
    }
    const updated = this.grid.update(updates, this.clockPrice, this.clockTime);
    if (!updated.ok) {
      return updated.message;
    }
    this.recordRebalances(updated.value.rebalances);
    this.events.gridDelta(updated.value.orders, this.clockTime);
    return null;
  }

  private recordRebalances(rebalances: readonly GridRebalance[]): void {
    for (const rebalance of rebalances) {
      this.recordFill(rebalance.execution);
      this.events.gridDelta(rebalance.orders, this.clockTime);
    }
  }

  private applyMargins(margins: readonly PositionMarginAction[]): null {
    this.botConfig = applyPositionMargins(this.botConfig, margins);
    return null;
  }

  private applyBatch(actions: readonly BotAction[]): string | null {
    this.batches += 1;
    const marks: BatchMarks = { batch: this.batches, close: 0, open: 0 };
    for (const action of actions) {
      const error = this.applyAction(action, marks);
      if (error !== null) {
        return error;
      }
    }
    this.protectionCheck();
    return null;
  }

  private applyAction(action: BotAction, marks: BatchMarks): string | null {
    switch (action.type) {
      case "position.close": {
        const index = marks.close;
        marks.close += 1;
        const closed = this.account.closePosition(
          action.side,
          this.clockPrice,
          this.clockTime,
          action.reason,
          `close-${marks.batch}-${index}`
        );
        if (!closed.ok) {
          return closed.message;
        }
        if (closed.value !== null) {
          this.recordFill(closed.value);
        }
        return null;
      }
      case "position.cancel": {
        const entry = pendingEntry(
          this.account.orderSnapshots(),
          action.side,
          "position.cancel"
        );
        if (!entry.ok) {
          return entry.message;
        }
        const cancelled = this.account.orders.cancelMark(
          entry.value.mark,
          this.clockTime
        );
        if (cancelled !== null) {
          this.events.cancelled(cancelled, this.clockTime);
        }
        return null;
      }
      case "position.update_entry_price": {
        const entry = pendingEntry(
          this.account.orderSnapshots(),
          action.side,
          "position.update_entry_price"
        );
        if (!entry.ok) {
          return entry.message;
        }
        const order = this.account.orders.byMark(entry.value.mark);
        if (order === undefined) {
          return `pending ${action.side} entry is missing from worker order state`;
        }
        const amended = this.account.orders.amendPrice(
          order.id,
          action.price.toNumber(),
          this.clockTime
        );
        if (!amended.ok) {
          return amended.message;
        }
        this.events.cancelled(order, this.clockTime);
        this.events.placed(amended.value, this.clockTime);
        return null;
      }
      case "position.set_stop_loss":
      case "position.set_take_profit":
      case "position.set_stop_loss_prc":
      case "position.set_take_profit_prc":
        return this.setProtection(action);
      case "position.open":
        return this.openPosition(action, marks);
      case "order.cancel": {
        const order = this.account.orders.byMark(action.mark);
        if (order === undefined || order.origin === "grid") {
          return null;
        }
        const cancelled = this.account.orders.cancel(order.id, this.clockTime);
        if (cancelled !== null) {
          this.events.cancelled(cancelled, this.clockTime);
        }
        return null;
      }
      case "order.place":
        return this.placeOrder(action);
      case "bot.stop":
        this.stop();
        return null;
      default:
        return assertNever(action);
    }
  }

  private setProtection(action: BotSetProtectionAction): string | null {
    const error = protectionError(action);
    if (error !== null) {
      return error;
    }
    const value = action.value.toNumber();
    let patch: ProtectionPatch;
    switch (action.type) {
      case "position.set_stop_loss":
        patch = { stopLoss: { kind: "price", price: value } };
        break;
      case "position.set_take_profit":
        patch = { takeProfit: { kind: "price", price: value } };
        break;
      case "position.set_stop_loss_prc":
        patch = { stopLoss: { kind: "percent", percent: value } };
        break;
      case "position.set_take_profit_prc":
        patch = { takeProfit: { kind: "percent", percent: value } };
        break;
      default:
        return assertNever(action.type);
    }
    const set = this.account.positions.setProtection(action.side, patch);
    return set.ok ? null : set.message;
  }

  private openPosition(
    action: BotOpenPositionAction,
    marks: BatchMarks
  ): string | null {
    const index = marks.open;
    marks.open += 1;
    let reference = action.price;
    if (reference === null) {
      const current = decimalFromF64(this.clockPrice, "current price");
      if (!current.ok) {
        return "position.open requires a current price";
      }
      reference = current.value;
    }
    const maximumAmount = autoMaxAmount(this.botConfig);
    if (!maximumAmount.ok) {
      return maximumAmount.message;
    }
    const sized = positionOpenQuantity({
      quantity: action.quantity,
      amount: null,
      referencePrice: reference,
      maximumAmount: maximumAmount.value,
      quantityStep: this.symbol.qtyStepSize,
    });
    if (!sized.ok) {
      return sized.message;
    }
    const quantity = sized.value;
    const minimum = this.symbol.minOrderQty;
    if (
      !quantity.isPositive() ||
      (minimum !== null && quantity.cmp(minimum) < 0)
    ) {
      this.log.diagnostic({
        time: this.clockTime,
        kind: "skipped_open",
        message: `position.open ${action.side} skipped: quantity ${quantity.toString()} is below the symbol minimum ${minimum === null ? "0" : minimum.toString()}`,
      });
      return null;
    }
    const sizeError = ensureOrderSize(
      quantity,
      minimum,
      this.symbol.maxOrderQty
    );
    if (sizeError !== null) {
      return sizeError;
    }
    const mark = action.mark ?? `open-${marks.batch}-${index}`;
    const reserved = reservedMarkError(mark);
    if (reserved !== null) {
      return reserved;
    }
    const note = action.note === "" ? null : action.note;
    switch (action.orderType) {
      case "market": {
        const executed = this.account.executeMarket(
          {
            positionSide: action.side,
            side: openSide(action.side),
            quantity: quantity.toNumber(),
            reduceOnly: false,
            mark,
            note,
          },
          this.clockPrice,
          this.clockTime
        );
        if (!executed.ok) {
          return executed.message;
        }
        this.recordFill(executed.value);
        return null;
      }
      case "limit":
      case "stop_market": {
        const placed = this.account.orders.place(
          {
            mark,
            origin: "position_open",
            positionSide: action.side,
            side: openSide(action.side),
            orderType: action.orderType,
            price: reference.toNumber(),
            quantity: quantity.toNumber(),
            reduceOnly: false,
            note,
            fingerprint: null,
          },
          this.clockTime
        );
        if (!placed.ok) {
          return placed.message;
        }
        this.placedEvents(placed.value);
        return null;
      }
      default:
        return assertNever(action.orderType);
    }
  }

  private placeOrder(action: BotPlaceOrderAction): string | null {
    const reserved = reservedMarkError(action.mark);
    if (reserved !== null) {
      return reserved;
    }
    const maximumAmount = autoMaxAmount(this.botConfig);
    if (!maximumAmount.ok) {
      return maximumAmount.message;
    }
    const sized = positionOpenQuantity({
      quantity: action.quantity,
      amount: null,
      referencePrice: action.price,
      maximumAmount: maximumAmount.value,
      quantityStep: this.symbol.qtyStepSize,
    });
    if (!sized.ok) {
      return sized.message;
    }
    const sizeError = ensureOrderSize(
      sized.value,
      this.symbol.minOrderQty,
      this.symbol.maxOrderQty
    );
    if (sizeError !== null) {
      return sizeError;
    }
    const fingerprint = orderFingerprint(action);
    const current = this.account.orders.byMark(action.mark);
    if (current !== undefined && current.fingerprint === fingerprint) {
      return null;
    }
    if (
      action.reduceOnly &&
      this.account.positions.get(action.side) === undefined
    ) {
      if (current !== undefined) {
        const cancelled = this.account.orders.cancel(
          current.id,
          this.clockTime
        );
        if (cancelled !== null) {
          this.events.cancelled(cancelled, this.clockTime);
        }
      }
      return null;
    }
    const placed = this.account.orders.place(
      {
        mark: action.mark,
        origin: "order_place",
        positionSide: action.side,
        side: action.orderSide,
        orderType: "limit",
        price: action.price.toNumber(),
        quantity: sized.value.toNumber(),
        reduceOnly: action.reduceOnly,
        note: action.note,
        fingerprint,
      },
      this.clockTime
    );
    if (!placed.ok) {
      return placed.message;
    }
    this.placedEvents(placed.value);
    return null;
  }

  private placedEvents(outcome: PlaceOutcome): void {
    switch (outcome.kind) {
      case "placed":
        if (outcome.replaced !== null) {
          this.events.cancelled(outcome.replaced, this.clockTime);
        }
        this.events.placed(outcome.order, this.clockTime);
        return;
      case "unchanged":
        return;
      default:
        return assertNever(outcome);
    }
  }

  /** `bot.stop`: no more handlers; resting orders and grids are cancelled. */
  private stop(): void {
    this.halted = true;
    this.grid.stop(this.clockTime);
    this.account.orders.cancelAll(this.clockTime);
    this.events.clear();
  }
}
