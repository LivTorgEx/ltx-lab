/**
 * Resting orders of the simulated account: program `order.place` orders,
 * `position.open` limit and stop-market entries, and grid levels.
 *
 * Rules:
 * - Every order has a unique, increasing `id`; an order placed later always
 *   has a higher id. The bar fill model uses this to keep orders placed while
 *   a bar is processed out of that bar (they can fill from the next bar).
 * - At most one active order per mark. Placing an order with the mark of an
 *   active order is idempotent when both carry the same non-null
 *   `fingerprint` (the request is a no-op, live `order.place`); otherwise the
 *   active order is cancelled and the new one placed. A filled or cancelled
 *   order frees its mark.
 * - Orders fill completely or not at all; there are no partial fills.
 * - Every order keeps a `BacktestOrder` record for the result (placed,
 *   filled or cancelled, with fee and realized PnL of its fill).
 * - A record carries the bar it was placed in and the bar it ended in
 *   (`barClock`).
 */
import { fail, ok, openSide } from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import { BarClock } from "./barClock";
import type {
  BotOrderOrigin,
  BotOrderSnapshot,
  OrderSide,
  PositionSide,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestOrder, BacktestOrderType } from "../result";
import type { CrossDirection } from "./pricePath";

/** What a resting order asks for. */
export type RestingOrderRequest = {
  /** Program mark, generated entry mark or grid mark; unique while active. */
  readonly mark: string;
  readonly origin: BotOrderOrigin;
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  readonly orderType: BacktestOrderType;
  /** Limit price, or the trigger price of a stop-market order. */
  readonly price: number;
  readonly quantity: number;
  readonly reduceOnly: boolean;
  readonly note: string | null;
  /**
   * The request identity of `order.place` (engine `orderFingerprint`). A
   * request with the same fingerprint as the active order of its mark is a
   * no-op. `null` never matches, so such a request always replaces.
   */
  readonly fingerprint: string | null;
};

/** An order resting in the book. */
export type RestingOrder = RestingOrderRequest & {
  readonly id: number;
  /** Milliseconds. */
  readonly placedAt: number;
};

/** The result of `OrderBook.place`. */
export type PlaceOutcome =
  /** A new order rests; `replaced` is the active order of the mark it cancelled. */
  | {
      readonly kind: "placed";
      readonly order: RestingOrder;
      readonly replaced: RestingOrder | null;
    }
  /** The active order of the mark has the same fingerprint; nothing changed. */
  | { readonly kind: "unchanged"; readonly order: RestingOrder };

/** How a resting order was executed (for its `BacktestOrder` record). */
export type OrderFillRecord = {
  readonly quantity: number;
  readonly fee: number;
  /** Gross realized PnL of a reducing fill; null for entries. */
  readonly realizedPnl: number | null;
  /** Milliseconds. */
  readonly time: number;
};

/**
 * Whether the order reduces its position side: reduce-only, or on the side
 * that closes the position (a sell for long, a buy for short).
 */
export function reducesPosition(
  order: Pick<RestingOrderRequest, "positionSide" | "side" | "reduceOnly">
): boolean {
  return order.reduceOnly || order.side !== openSide(order.positionSide);
}

/**
 * The way the price must move to trigger the order: a buy limit and a sell
 * stop trigger on the way down, a sell limit and a buy stop on the way up.
 */
export function triggerDirection(
  order: Pick<RestingOrderRequest, "side" | "orderType">
): CrossDirection {
  switch (order.orderType) {
    case "limit":
      return order.side === "buy" ? "down" : "up";
    case "stop_market":
      return order.side === "buy" ? "up" : "down";
    default:
      return assertNever(order.orderType);
  }
}

function requestError(request: RestingOrderRequest): string | null {
  if (request.mark.length === 0) {
    return "order mark must not be empty";
  }
  if (!Number.isFinite(request.price) || request.price <= 0) {
    return `order ${request.mark} price must be finite and positive`;
  }
  if (!Number.isFinite(request.quantity) || request.quantity <= 0) {
    return `order ${request.mark} quantity must be finite and positive`;
  }
  return null;
}

export type OrderBookOptions = {
  /** The bar the run is processing; by default a record's bar is its time. */
  readonly barClock?: BarClock;
};

/** The resting orders of the account and the records of the orders placed. */
export class OrderBook {
  private nextOrderId = 1;
  /** Active orders by id; a Map keeps placement order. */
  private readonly working = new Map<number, RestingOrder>();
  /** Id of the active order of each mark. */
  private readonly marks = new Map<string, number>();
  /** The order records, by id. */
  private readonly history = new Map<number, BacktestOrder>();
  private readonly barClock: BarClock;

  constructor(options: OrderBookOptions = {}) {
    this.barClock = options.barClock ?? new BarClock();
  }

  /** The id the next order gets; every active order has a lower id. */
  get nextId(): number {
    return this.nextOrderId;
  }

  /** Active orders in placement order. */
  active(): RestingOrder[] {
    return Array.from(this.working.values());
  }

  /** The active order `id`, if it is still working. */
  get(id: number): RestingOrder | undefined {
    return this.working.get(id);
  }

  /** The active order of `mark`. */
  byMark(mark: string): RestingOrder | undefined {
    const id = this.marks.get(mark);
    return id === undefined ? undefined : this.working.get(id);
  }

  /**
   * Places a resting order at `time` (see the mark rules above). Fails for an
   * empty mark or a non-positive or non-finite price or quantity.
   */
  place(request: RestingOrderRequest, time: number): ValueResult<PlaceOutcome> {
    const error = requestError(request);
    if (error !== null) {
      return fail(error);
    }
    const current = this.byMark(request.mark);
    if (
      current !== undefined &&
      request.fingerprint !== null &&
      current.fingerprint === request.fingerprint
    ) {
      return ok({ kind: "unchanged", order: current });
    }
    const replaced =
      current === undefined ? null : this.cancel(current.id, time);
    const order: RestingOrder = {
      ...request,
      id: this.nextOrderId,
      placedAt: time,
    };
    this.nextOrderId += 1;
    this.working.set(order.id, order);
    this.marks.set(order.mark, order.id);
    this.history.set(order.id, {
      id: order.id,
      mark: order.mark,
      position_side: order.positionSide,
      side: order.side,
      order_type: order.orderType,
      price: order.price,
      qty: order.quantity,
      filled_qty: 0,
      reduce_only: order.reduceOnly,
      placed_at: time,
      ended_at: null,
      status: "new",
      fee: null,
      realized_pnl: null,
      bar_time: this.barClock.barOf(time),
      ended_bar_time: null,
    });
    return ok({ kind: "placed", order, replaced });
  }

  /** Cancels the active order `id`; null when it is not working. */
  cancel(id: number, time: number): RestingOrder | null {
    const order = this.release(id);
    if (order === null) {
      return null;
    }
    const record = this.history.get(id);
    if (record !== undefined) {
      record.status = "canceled";
      record.ended_at = time;
      record.ended_bar_time = this.barClock.barOf(time);
    }
    return order;
  }

  /** Cancels the active order of `mark`; null when the mark has none. */
  cancelMark(mark: string, time: number): RestingOrder | null {
    const id = this.marks.get(mark);
    return id === undefined ? null : this.cancel(id, time);
  }

  /**
   * Cancels every active order `predicate` accepts (all by default), in
   * placement order, and returns them.
   */
  cancelAll(
    time: number,
    predicate: (order: RestingOrder) => boolean = () => true
  ): RestingOrder[] {
    const cancelled: RestingOrder[] = [];
    for (const order of this.active()) {
      if (predicate(order) && this.cancel(order.id, time) !== null) {
        cancelled.push(order);
      }
    }
    return cancelled;
  }

  /**
   * Moves the active order `id` to `price` (`position.update_entry_price`):
   * the order is cancelled and re-placed with the same mark at the new price
   * and a new id, so it can fill from the next bar. The fingerprint is
   * dropped, so a later `order.place` of that mark re-places it.
   */
  amendPrice(
    id: number,
    price: number,
    time: number
  ): ValueResult<RestingOrder> {
    const current = this.working.get(id);
    if (current === undefined) {
      return fail(`order ${id} is not active`);
    }
    const { id: _id, placedAt: _placedAt, ...request } = current;
    const placed = this.place({ ...request, price, fingerprint: null }, time);
    if (!placed.ok) {
      return placed;
    }
    return ok(placed.value.order);
  }

  /**
   * Removes the active order `id` after it executed and records the fill;
   * null when it is not working.
   */
  fill(id: number, fill: OrderFillRecord): RestingOrder | null {
    const order = this.release(id);
    if (order === null) {
      return null;
    }
    const record = this.history.get(id);
    if (record !== undefined) {
      record.status = "filled";
      record.filled_qty = fill.quantity;
      record.fee = fill.fee;
      record.realized_pnl = fill.realizedPnl;
      record.ended_at = fill.time;
      record.ended_bar_time = this.barClock.barOf(fill.time);
    }
    return order;
  }

  /** Active orders as the engine sees them (`BotHost.orders`). */
  snapshots(): BotOrderSnapshot[] {
    return this.active().map((order) => ({
      mark: order.mark,
      origin: order.origin,
      positionSide: order.positionSide,
      side: order.side,
      orderType: order.orderType,
      status: "new",
      price: order.price,
      quantity: order.quantity,
      filledQuantity: 0,
      reduceOnly: order.reduceOnly,
    }));
  }

  /** Copies of the order records, in placement order. */
  records(): BacktestOrder[] {
    return Array.from(this.history.values(), (record) => ({ ...record }));
  }

  private release(id: number): RestingOrder | null {
    const order = this.working.get(id);
    if (order === undefined) {
      return null;
    }
    this.working.delete(id);
    if (this.marks.get(order.mark) === id) {
      this.marks.delete(order.mark);
    }
    return order;
  }
}
