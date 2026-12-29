/**
 * Bot events of a browser run: what happens on the simulated account becomes
 * the order and position events the program's handlers receive (live
 * `@on_order_update`, `@on_position_opened`, `@on_position_closed`,
 * `@on_position_update`).
 *
 * Event rules:
 * - Every order update reaches `@on_order_update`: a resting order placed
 *   (`new`), cancelled or consumed without a fill (`canceled`), and every
 *   fill (`filled`), including market orders, protection exits and grid
 *   entries. A fill sends its order update first, then the position events.
 * - A fill that opens a position sends `@on_position_opened`, one that closes
 *   it `@on_position_closed`; every fill then sends `@on_position_update`.
 * - Only events the program has a handler for are queued (live skips
 *   events without a handler).
 * - The payload follows live `OrderUpdate`: the order id is the simulated
 *   order id (`market-{n}` for market orders, which rest nowhere), the
 *   client order id is the order mark, commission is the fee as a cash flow
 *   (negative = paid) and realized profit is the gross realized PnL.
 *
 * Handlers run in queue order (FIFO). Events that a handler's actions cause
 * are one level deeper than the event that ran the handler; a chain deeper
 * than `MAX_EVENT_DEPTH` is cut (the server limits chained module events to
 * 128 as well), so a program that answers every order update with a new
 * order cannot loop forever.
 */
import { positionEventKinds, positionEventSnapshot } from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import type {
  BotEventInput,
  BotHandlerRef,
  BotHandlerTable,
  BotOrderUpdate,
  PositionEventKind,
} from "@ltx-lab/engine";
import type { Execution, FillOutcome } from "../sim/fills";
import type { GridOrderDelta } from "../sim/grid";
import type { RestingOrder } from "../sim/orders";

/** Deepest chain of handler-caused events (server module event cap). */
export const MAX_EVENT_DEPTH = 128;

/** An event waiting for its handler. */
export type QueuedEvent = {
  readonly input: BotEventInput;
  /** 0 for account events; one more than the event whose handler caused it. */
  readonly depth: number;
};

/**
 * The handler name shown in markers and diagnostics: `main`, `on_signal`,
 * `on_indicator(300)`, `on_action(code)`, `on_order_update`.
 */
export function handlerLabel(handler: BotHandlerRef): string {
  switch (handler.kind) {
    case "main":
      return "main";
    case "signal":
      return "on_signal";
    case "indicator":
      return `on_indicator(${handler.timeframe})`;
    case "event":
      return `on_${handler.event}`;
    case "action":
      return `on_action(${handler.code})`;
    default:
      return assertNever(handler);
  }
}

/** The fee of a fill as an order-update cash flow: negative when paid, never -0. */
function commission(fee: number): number {
  return fee === 0 ? 0 : -fee;
}

/** The order update of a resting order that was placed or cancelled. */
export function restingOrderUpdate(
  order: RestingOrder,
  status: "new" | "canceled",
  symbolKey: string,
  time: number
): BotOrderUpdate {
  const stop = order.orderType === "stop_market";
  return {
    exchangeOrderId: String(order.id),
    clientOrderId: order.mark,
    symbolKey,
    side: order.side,
    positionSide: order.positionSide,
    orderType: order.orderType,
    status,
    quantity: order.quantity,
    filledQuantity: 0,
    price: stop ? null : order.price,
    triggerPrice: stop ? order.price : null,
    triggerPriceSource: stop ? "last" : null,
    averagePrice: null,
    commission: null,
    realizedProfit: null,
    updatedAt: time,
  };
}

/**
 * The `filled` order update of a fill. `exchangeOrderId` names the order:
 * the resting order id, or a generated id for a market order.
 */
export function executionOrderUpdate(
  execution: Execution,
  symbolKey: string,
  exchangeOrderId: string
): BotOrderUpdate {
  const order = execution.order;
  return {
    exchangeOrderId,
    clientOrderId: execution.mark,
    symbolKey,
    side: execution.side,
    positionSide: execution.positionSide,
    orderType: execution.orderType,
    status: "filled",
    quantity: order === null ? execution.requestedQuantity : order.quantity,
    filledQuantity: execution.quantity,
    price: order !== null && order.orderType === "limit" ? order.price : null,
    triggerPrice: execution.triggerPrice,
    triggerPriceSource: execution.triggerPrice === null ? null : "last",
    averagePrice: execution.price,
    commission: commission(execution.fee),
    realizedProfit: execution.realizedPnl ?? 0,
    updatedAt: execution.time,
  };
}

/**
 * The position events of a fill, in live order: opened or closed, then
 * update. The position payload keeps the size and entry of the position a
 * closing fill ended.
 */
export function executionPositionEvents(execution: Execution): BotEventInput[] {
  const previousQuantity =
    execution.previous === null ? 0 : execution.previous.quantity;
  const quantity = execution.closed ? 0 : execution.position.quantity;
  return positionEventKinds(previousQuantity, quantity).map(
    (kind): BotEventInput => positionEvent(kind, execution)
  );
}

function positionEvent(
  kind: PositionEventKind,
  execution: Execution
): BotEventInput {
  switch (kind) {
    case "position_opened":
    case "position_closed":
      return {
        kind,
        position: positionEventSnapshot(
          execution.position,
          execution.previous,
          execution.closed
        ),
      };
    case "position_update":
      return { kind };
    default:
      return assertNever(kind);
  }
}

/**
 * The queue of events for the program's handlers. Account changes are
 * reported through `placed`, `cancelled`, `filled` and `gridDelta`; events
 * without a handler are not queued. Without a handler table (a run without
 * a program) no event is queued.
 */
export class RunEventQueue {
  private readonly handlers: BotHandlerTable | null;
  private readonly symbolKey: string;
  private readonly queue: QueuedEvent[] = [];
  private nextMarketOrder = 1;
  private currentDepth = 0;
  private droppedEvents = 0;

  constructor(handlers: BotHandlerTable | null, symbolKey: string) {
    this.handlers = handlers;
    this.symbolKey = symbolKey;
  }

  /** Waiting events. */
  get length(): number {
    return this.queue.length;
  }

  /** Events cut by the depth limit so far. */
  get dropped(): number {
    return this.droppedEvents;
  }

  /**
   * Runs `apply` with new events one level below `parent` (the event whose
   * handler produced the changes), then restores account depth 0.
   */
  withParent(parent: QueuedEvent, apply: () => void): void {
    this.currentDepth = parent.depth + 1;
    try {
      apply();
    } finally {
      this.currentDepth = 0;
    }
  }

  /** The next event, oldest first. */
  shift(): QueuedEvent | undefined {
    return this.queue.shift();
  }

  /** Drops every waiting event and returns how many there were. */
  clear(): number {
    const count = this.queue.length;
    this.queue.length = 0;
    return count;
  }

  /** A resting order was placed. */
  placed(order: RestingOrder, time: number): void {
    this.orderUpdate(restingOrderUpdate(order, "new", this.symbolKey, time));
  }

  /** A resting order was cancelled. */
  cancelled(order: RestingOrder, time: number): void {
    this.orderUpdate(
      restingOrderUpdate(order, "canceled", this.symbolKey, time)
    );
  }

  /** Orders a grid start, update or fill cancelled and placed. */
  gridDelta(delta: GridOrderDelta, time: number): void {
    for (const order of delta.cancelled) {
      this.cancelled(order, time);
    }
    for (const order of delta.placed) {
      this.placed(order, time);
    }
  }

  /**
   * A fill outcome of the account: the order update and position events of
   * an execution, or the cancel of a resting order consumed without a
   * position.
   */
  filled(outcome: FillOutcome): void {
    switch (outcome.kind) {
      case "execution": {
        const exchangeOrderId =
          outcome.order === null
            ? `market-${this.nextMarketOrderId()}`
            : String(outcome.order.id);
        this.orderUpdate(
          executionOrderUpdate(outcome, this.symbolKey, exchangeOrderId)
        );
        for (const event of executionPositionEvents(outcome)) {
          this.push(event);
        }
        return;
      }
      case "no_position":
        if (outcome.order !== null) {
          this.cancelled(outcome.order, outcome.time);
        }
        return;
      default:
        return assertNever(outcome);
    }
  }

  private nextMarketOrderId(): number {
    const id = this.nextMarketOrder;
    this.nextMarketOrder += 1;
    return id;
  }

  private orderUpdate(order: BotOrderUpdate): void {
    this.push({ kind: "order_update", order });
  }

  private push(input: BotEventInput): void {
    if (
      this.handlers === null ||
      this.handlers.eventHandler(input.kind) === null
    ) {
      return;
    }
    if (this.currentDepth > MAX_EVENT_DEPTH) {
      this.droppedEvents += 1;
      return;
    }
    this.queue.push({ input, depth: this.currentDepth });
  }
}
