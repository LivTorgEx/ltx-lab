/**
 * The fill model of the simulated account (server backtest `trade.rs`
 * `begin_candle`, `process_pending_orders`, `process_position_protection`,
 * `close_open_positions`, plus the stop-market rule the server lacks).
 *
 * Per bar (`SimAccount.barFills`), at the bar open time, everything happens
 * in the order the assumed price path (see `pricePath.ts`) reaches it: first
 * what the bar opened through, then by path leg and the fraction along it.
 * - Resting orders placed before the bar began (lower id than the book's
 *   `nextId` at the bar start) trigger when the path reaches their price:
 *   - limit buy: `low ≤ price`; fills at `min(open, price)`, limit fee;
 *   - limit sell: `high ≥ price`; fills at `max(open, price)`, limit fee;
 *   - stop-market buy: `high ≥ trigger`; fills at `max(open, trigger)`,
 *     market fee;
 *   - stop-market sell: `low ≤ trigger`; fills at `min(open, trigger)`,
 *     market fee.
 *   Ties: the order reached first on its way wins (a buy limit or sell stop
 *   with the higher price, a sell limit or buy stop with the lower price),
 *   then the mark in code point order, then the id.
 *   A reducing order closes at most the position; with no position of its
 *   side it is consumed without a fill (cancelled).
 * - Protection exits: an open position whose stop-loss or take-profit the
 *   path reaches is closed in full at market fee, at the level, or at the
 *   open when the bar opened through it (gap rule: long stop-loss
 *   `min(open, level)`, long take-profit `max(open, level)`, mirrored for
 *   short). Levels are checked only on the rest of the path: a position
 *   opened, or a level set, partway through the bar sees only the prices
 *   after that point, never the bar's earlier high or low.
 * - At the same path point a protection exit goes before resting orders,
 *   the stop-loss before the take-profit, and long before short.
 *
 * Intentional difference from the server backtest, which first closes every
 * position whose level the bar reaches at all (the stop-loss winning
 * whenever both are reached) and then checks every level again over the
 * whole bar after the resting orders: that sees prices from before an entry
 * and inflates take-profit exits.
 *
 * `barFills` is a generator: every fill is applied before it is yielded, so
 * the runner can run event handlers and apply their actions between fills.
 * `barSteps` also yields the path vertices (the open, the first extreme, the
 * second extreme and the close), each after the fills at or before it, so
 * the runner can check prices there (the grid fast-move rebalance).
 * An order cancelled meanwhile no longer fills; an order placed meanwhile
 * waits for the next bar. Market orders the handlers send execute at once,
 * at the current path price; levels they set apply from that point on.
 *
 * At the bar close the runner calls `completeBar` (position extremes, the
 * hourly PnL row and the bar's entry of the equity columns); at the end
 * `finish` closes every position at the last close with market fee and note
 * "backtest end".
 *
 * The bar's lowest and highest net PnL (`BacktestEquity` `min_pnl` /
 * `max_pnl`) come from the prices `barSteps` walks: the account is valued at
 * each path point it reaches (a vertex, a fill, a protection exit) before
 * anything happens there, and again when the walk goes on from it (after the
 * fill and the actions of the handlers there); `completeBar` adds the close
 * after the close actions. Between two such points the positions do not
 * change and the price moves one way, so the PnL moves one way too; at one
 * price the actions only pay fees.
 */
import { POSITION_SIDES, compareCodePoints, fail, ok } from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import { EquityRecorder } from "./equity";
import { OrderBook, reducesPosition, triggerDirection } from "./orders";
import { PnlTracker, widenPnlRange } from "./pnl";
import { PositionBook } from "./positions";
import {
  AT_OPEN,
  barPath,
  comparePathPoints,
  firstTouch,
  pathStart,
  reaches,
  touchFrom,
  touchPrice,
} from "./pricePath";
import type {
  BotOrderSnapshot,
  BotPositionSnapshot,
  OrderSide,
  PositionSide,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestFees } from "../protocol";
import type {
  BacktestEquity,
  BacktestFillOrderType,
  BacktestOpenPositions,
  BacktestOrder,
  BacktestPnlRow,
  BacktestPosition,
} from "../result";
import type { BarClock } from "./barClock";
import type { RestingOrder } from "./orders";
import type { PnlRange, RunTotals } from "./pnl";
import type { ProtectionPrices } from "./positions";
import type {
  CrossDirection,
  PathPoint,
  PathPosition,
  SimBar,
} from "./pricePath";

/** Note of a stop-loss exit. */
export const STOP_LOSS_NOTE = "stop loss";
/** Note of a take-profit exit. */
export const TAKE_PROFIT_NOTE = "take profit";
/** Note of the closes at the end of the run. */
export const END_OF_RUN_NOTE = "backtest end";
/** Note of a reducing fill whose order has no note. */
export const REDUCE_ONLY_NOTE = "reduce-only order";

/**
 * What caused a fill: a resting order, a market order of the runner, or a
 * protection exit.
 */
export type ExecutionCause = "resting" | "market" | "take_profit" | "stop_loss";

/** A fill that changed a position. */
export type Execution = {
  readonly kind: "execution";
  readonly cause: ExecutionCause;
  /** The resting order that filled; null for market fills and exits. */
  readonly order: RestingOrder | null;
  readonly mark: string;
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  readonly orderType: BacktestFillOrderType;
  /** The fill reduced the position. */
  readonly reduce: boolean;
  readonly requestedQuantity: number;
  /** Executed quantity; a reduce never exceeds the position. */
  readonly quantity: number;
  readonly price: number;
  /** Stop trigger or protection level; null otherwise. */
  readonly triggerPrice: number | null;
  readonly fee: number;
  /** Gross realized PnL of a reduce; null for an entry. */
  readonly realizedPnl: number | null;
  readonly note: string | null;
  /** Milliseconds. */
  readonly time: number;
  readonly positionId: number;
  /** Id of the recorded position order. */
  readonly fillId: number;
  /** The position before the fill at the fill price; null when it opened. */
  readonly previous: BotPositionSnapshot | null;
  /** The position after the fill at the fill price. */
  readonly position: BotPositionSnapshot;
  readonly opened: boolean;
  readonly closed: boolean;
  /** Net PnL of the whole position when this fill closed it. */
  readonly closedNetPnl: number | null;
};

/** A reducing order that found no position of its side; nothing changed. */
export type SkippedReduce = {
  readonly kind: "no_position";
  readonly cause: ExecutionCause;
  /** The resting order, now cancelled; null for a market order. */
  readonly order: RestingOrder | null;
  readonly mark: string;
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  /** The price the order triggered or was sent at. */
  readonly price: number;
  readonly time: number;
};

export type FillOutcome = Execution | SkippedReduce;

/** A vertex of a bar's price path: the open, an extreme or the close. */
export type PathVertex = {
  readonly kind: "vertex";
  readonly point: PathPoint;
  readonly price: number;
};

/** One step of a bar (`SimAccount.barSteps`): a fill outcome or a vertex. */
export type BarStep = FillOutcome | PathVertex;

/** The open, the first extreme, the second extreme and the close of `bar`. */
export function pathVertices(bar: SimBar): PathVertex[] {
  const [open, first, second, close] = barPath(bar);
  return [
    { kind: "vertex", point: AT_OPEN, price: open },
    { kind: "vertex", point: { segment: 1, progress: 1 }, price: first },
    { kind: "vertex", point: { segment: 2, progress: 1 }, price: second },
    { kind: "vertex", point: { segment: 3, progress: 1 }, price: close },
  ];
}

/** A market order of the runner (`position.open` market, `position.close`, grid entry). */
export type MarketOrderRequest = {
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  readonly quantity: number;
  readonly reduceOnly: boolean;
  readonly mark: string;
  readonly note: string | null;
};

/** A resting order the bar triggers. */
export type FillCandidate = {
  readonly order: RestingOrder;
  readonly direction: CrossDirection;
  readonly point: PathPoint;
  /** Fill price (gap rule). */
  readonly price: number;
};

/** A protection exit a bar or a price triggers. */
export type ProtectionExit = {
  readonly side: PositionSide;
  readonly cause: "stop_loss" | "take_profit";
  readonly level: number;
  readonly price: number;
};

/** A protection exit where the bar's path reaches it. */
export type PathProtectionExit = ProtectionExit & {
  readonly point: PathPoint;
};

/** The way the price moves to reach the stop-loss of `side`. */
export function stopLossDirection(side: PositionSide): CrossDirection {
  return side === "long" ? "down" : "up";
}

/** The way the price moves to reach the take-profit of `side`. */
export function takeProfitDirection(side: PositionSide): CrossDirection {
  return side === "long" ? "up" : "down";
}

/**
 * Tie-break inside one path point: the order reached first on its way. A
 * level reached moving down is reached earlier the higher it is, a level
 * reached moving up the lower it is.
 */
export function fillPriority(order: RestingOrder): number {
  return triggerDirection(order) === "down" ? -order.price : order.price;
}

/** Path point, then priority, then mark (code points), then id. */
export function compareCandidates(
  left: FillCandidate,
  right: FillCandidate
): number {
  return (
    comparePathPoints(left.point, right.point) ||
    fillPriority(left.order) - fillPriority(right.order) ||
    compareCodePoints(left.order.mark, right.order.mark) ||
    left.order.id - right.order.id
  );
}

/** The orders `bar` triggers, in fill order. */
export function restingCandidates(
  orders: readonly RestingOrder[],
  bar: SimBar
): FillCandidate[] {
  const candidates: FillCandidate[] = [];
  for (const order of orders) {
    const direction = triggerDirection(order);
    if (!reaches(bar, order.price, direction)) {
      continue;
    }
    const point = firstTouch(bar, order.price, direction);
    if (point === null) {
      continue;
    }
    candidates.push({
      order,
      direction,
      point,
      price: touchPrice(bar.open, order.price, direction),
    });
  }
  return candidates.sort(compareCandidates);
}

function pathExit(
  side: PositionSide,
  cause: ProtectionExit["cause"],
  level: number | null,
  bar: SimBar,
  from: PathPosition
): PathProtectionExit | null {
  if (level === null) {
    return null;
  }
  const direction =
    cause === "stop_loss" ? stopLossDirection(side) : takeProfitDirection(side);
  const touch = touchFrom(bar, level, direction, from);
  return touch === null
    ? null
    : { side, cause, level, price: touch.price, point: touch.point };
}

/**
 * The exit of a position of `side` with protection `prices` on the path of
 * `bar` from `from` on (the open by default): the level the path reaches
 * first, the stop-loss when both are reached at the same point; null when
 * the rest of the path reaches neither.
 */
export function barProtectionExit(
  side: PositionSide,
  prices: ProtectionPrices,
  bar: SimBar,
  from: PathPosition = pathStart(bar)
): PathProtectionExit | null {
  const stop = pathExit(side, "stop_loss", prices.stopLoss, bar, from);
  const take = pathExit(side, "take_profit", prices.takeProfit, bar, from);
  if (stop === null || take === null) {
    return stop ?? take;
  }
  return comparePathPoints(take.point, stop.point) < 0 ? take : stop;
}

/**
 * The exit a market price triggers (live internal protection check): long
 * stop-loss at `price ≤ level`, long take-profit at `price ≥ level`,
 * mirrored for short; the stop-loss wins. The exit fills at `price`.
 */
export function priceProtectionExit(
  side: PositionSide,
  prices: ProtectionPrices,
  price: number
): ProtectionExit | null {
  const crossed = (level: number, direction: CrossDirection): boolean =>
    direction === "down" ? price <= level : price >= level;
  const stop = prices.stopLoss;
  if (stop !== null && crossed(stop, stopLossDirection(side))) {
    return { side, cause: "stop_loss", level: stop, price };
  }
  const take = prices.takeProfit;
  if (take !== null && crossed(take, takeProfitDirection(side))) {
    return { side, cause: "take_profit", level: take, price };
  }
  return null;
}

function exitMark(exit: ProtectionExit, positionId: number): string {
  return exit.cause === "stop_loss"
    ? `stop-loss-${positionId}`
    : `take-profit-${positionId}`;
}

export type SimAccountOptions = {
  readonly fees: BacktestFees;
  /** Bot leverage shown in position snapshots. */
  readonly leverage: number | null;
  /** The bar the run is processing; by default a record's bar is its time. */
  readonly barClock?: BarClock;
};

/** Everything the account contributes to the run result. */
export type SimAccountResult = {
  readonly orders: BacktestOrder[];
  readonly positions: BacktestPosition[];
  readonly pnl: BacktestPnlRow[];
  readonly totals: RunTotals;
  /** One entry per `completeBar`. */
  readonly equity: BacktestEquity;
  /** One entry per `completeBar`. */
  readonly openPositions: BacktestOpenPositions;
};

type ExecuteInput = {
  readonly cause: ExecutionCause;
  readonly order: RestingOrder | null;
  readonly mark: string;
  readonly positionSide: PositionSide;
  readonly side: OrderSide;
  readonly orderType: BacktestFillOrderType;
  readonly reduce: boolean;
  readonly quantity: number;
  readonly price: number;
  readonly feeRate: number;
  readonly triggerPrice: number | null;
  readonly createdAt: number;
  readonly time: number;
  readonly note: string | null;
};

/** The simulated account: resting orders, positions and PnL rows. */
export class SimAccount {
  readonly orders: OrderBook;
  readonly positions: PositionBook;
  readonly pnl: PnlTracker;
  private readonly fees: BacktestFees;
  private readonly equity = new EquityRecorder();
  /** The lowest and highest net PnL of the bar so far; null before its first price. */
  private barPnl: PnlRange | null = null;

  constructor(options: SimAccountOptions) {
    this.fees = options.fees;
    this.positions = new PositionBook({
      leverage: options.leverage,
      barClock: options.barClock,
    });
    this.orders = new OrderBook({ barClock: options.barClock });
    this.pnl = new PnlTracker();
  }

  /**
   * The fills of one bar in price-path order (resting orders and protection
   * exits, see the module rules). Each fill is applied before it is
   * yielded, and the protection levels are read again after every fill, so
   * handler changes between fills apply from that path point on. The bar
   * starts at the first `next()`: orders placed from then on wait for the
   * next bar. Fills carry the bar open time.
   */
  *barFills(bar: SimBar): Generator<FillOutcome, void, undefined> {
    for (const step of this.barSteps(bar)) {
      if (step.kind !== "vertex") {
        yield step;
      }
    }
  }

  /**
   * The fills of one bar as `barFills` yields them, and the path vertices
   * (`pathVertices`) in path order. A vertex comes after every fill at or
   * before its point; the rest of the bar goes on from the vertex.
   */
  *barSteps(bar: SimBar): Generator<BarStep, void, undefined> {
    const cutoff = this.orders.nextId;
    const time = bar.timestamp;
    const eligible = this.orders.active().filter((order) => order.id < cutoff);
    const candidates = restingCandidates(eligible, bar);
    const vertices = pathVertices(bar);
    // Sides whose exit could not execute; skipped for the rest of the bar.
    const failed = new Set<PositionSide>();
    let cursor = pathStart(bar);
    let next = 0;
    let nextVertex = 0;
    for (;;) {
      // The account where the walk goes on: after the fills and the handler
      // actions at the cursor.
      this.samplePnl(cursor.price);
      const candidate = candidates[next];
      const exit = this.nextPathExit(bar, cursor, failed);
      const exitFirst =
        exit !== null &&
        (candidate === undefined ||
          comparePathPoints(exit.point, candidate.point) <= 0);
      const event = exitFirst ? exit.point : candidate?.point;
      const vertex = vertices[nextVertex];
      if (
        vertex !== undefined &&
        (event === undefined || comparePathPoints(vertex.point, event) < 0)
      ) {
        nextVertex += 1;
        cursor = { point: vertex.point, price: vertex.price };
        this.samplePnl(vertex.price);
        yield vertex;
        continue;
      }
      if (exitFirst) {
        cursor = { point: exit.point, price: exit.price };
        this.samplePnl(exit.price);
        const execution = this.exitPosition(exit, time);
        if (execution === null) {
          failed.add(exit.side);
        } else {
          yield execution;
        }
        continue;
      }
      if (candidate === undefined) {
        return;
      }
      next += 1;
      cursor = { point: candidate.point, price: candidate.price };
      this.samplePnl(candidate.price);
      const outcome = this.fillCandidate(candidate, time);
      if (outcome !== null) {
        yield outcome;
      }
    }
  }

  /** All fills of one bar, without stopping between them. */
  processBar(bar: SimBar): FillOutcome[] {
    return Array.from(this.barFills(bar));
  }

  /**
   * Fills one triggered resting order at its candidate price; null when the
   * order is no longer active or the price is unusable.
   */
  fillCandidate(candidate: FillCandidate, time: number): FillOutcome | null {
    const order = this.orders.get(candidate.order.id);
    if (order === undefined) {
      return null;
    }
    const executed = this.execute({
      cause: "resting",
      order,
      mark: order.mark,
      positionSide: order.positionSide,
      side: order.side,
      orderType: order.orderType,
      reduce: reducesPosition(order),
      quantity: order.quantity,
      price: candidate.price,
      feeRate: order.orderType === "limit" ? this.fees.limit : this.fees.market,
      triggerPrice: order.orderType === "stop_market" ? order.price : null,
      createdAt: order.placedAt,
      time,
      note: order.note,
    });
    if (!executed.ok) {
      return null;
    }
    const outcome = executed.value;
    switch (outcome.kind) {
      case "execution":
        this.orders.fill(order.id, {
          quantity: outcome.quantity,
          fee: outcome.fee,
          realizedPnl: outcome.realizedPnl,
          time,
        });
        break;
      case "no_position":
        this.orders.cancel(order.id, time);
        break;
      default:
        return assertNever(outcome);
    }
    return outcome;
  }

  /** Executes a market order at `price` with market fee. */
  executeMarket(
    request: MarketOrderRequest,
    price: number,
    time: number
  ): ValueResult<FillOutcome> {
    if (request.mark.length === 0) {
      return fail("order mark must not be empty");
    }
    return this.execute({
      cause: "market",
      order: null,
      mark: request.mark,
      positionSide: request.positionSide,
      side: request.side,
      orderType: "market",
      reduce: reducesPosition(request),
      quantity: request.quantity,
      price,
      feeRate: this.fees.market,
      triggerPrice: null,
      createdAt: time,
      time,
      note: request.note,
    });
  }

  /**
   * Closes the whole position of `side` at `price` with market fee
   * (`position.close`); null when the side has no position.
   */
  closePosition(
    side: PositionSide,
    price: number,
    time: number,
    note: string,
    mark: string
  ): ValueResult<Execution | null> {
    const position = this.positions.get(side);
    if (position === undefined) {
      return ok(null);
    }
    const closed = this.executeMarket(
      {
        positionSide: side,
        side: side === "long" ? "sell" : "buy",
        quantity: position.quantity,
        reduceOnly: true,
        mark,
        note,
      },
      price,
      time
    );
    if (!closed.ok) {
      return closed;
    }
    return ok(closed.value.kind === "execution" ? closed.value : null);
  }

  /**
   * Protection exits `price` triggers (the check after a batch of actions at
   * the bar close), long first.
   */
  protectionExitsAtPrice(price: number, time: number): Execution[] {
    const executions: Execution[] = [];
    for (const side of POSITION_SIDES) {
      const exit = priceProtectionExit(
        side,
        this.positions.protectionPrices(side),
        price
      );
      const execution = exit === null ? null : this.exitPosition(exit, time);
      if (execution !== null) {
        executions.push(execution);
      }
    }
    return executions;
  }

  /**
   * Bar close: notionals and PnL extremes of the open positions at the close
   * price, the hourly PnL row of `closeTime` and the bar's equity entry (with
   * the bar's lowest and highest net PnL, the close included). The next bar
   * starts a new range.
   */
  completeBar(closeTime: number, closePrice: number): BacktestPnlRow {
    this.positions.updateExtrema(closePrice);
    const totals = this.positions.totals(closePrice);
    const range = widenPnlRange(this.barPnl, totals.pnl);
    this.barPnl = null;
    this.equity.record(
      totals,
      range,
      this.positions.get("long"),
      this.positions.get("short")
    );
    return this.pnl.sample(closeTime, totals);
  }

  /**
   * End of the run: closes every open position at `finalPrice` with market
   * fee and note "backtest end" (long first), then refreshes the PnL row of
   * `finalTime`. Resting orders stay `new` in the result.
   */
  finish(finalTime: number, finalPrice: number): Execution[] {
    const executions: Execution[] = [];
    for (const side of POSITION_SIDES) {
      const position = this.positions.get(side);
      if (position === undefined) {
        continue;
      }
      const closed = this.closePosition(
        side,
        finalPrice,
        finalTime,
        END_OF_RUN_NOTE,
        `backtest-end-${position.id}`
      );
      if (closed.ok && closed.value !== null) {
        executions.push(closed.value);
      }
    }
    this.positions.updateExtrema(finalPrice);
    this.pnl.sample(finalTime, this.positions.totals(finalPrice));
    return executions;
  }

  /** Open positions as the engine sees them, valued at `price`. */
  positionSnapshots(price: number | null): BotPositionSnapshot[] {
    return this.positions.snapshots(price);
  }

  /** Active orders as the engine sees them. */
  orderSnapshots(): BotOrderSnapshot[] {
    return this.orders.snapshots();
  }

  /** Orders, positions, PnL rows and totals for the run result. */
  result(): SimAccountResult {
    return {
      orders: this.orders.records(),
      positions: this.positions.records(),
      pnl: this.pnl.rows(),
      totals: this.positions.runTotals(),
      equity: this.equity.equity(),
      openPositions: this.equity.openPositions(),
    };
  }

  /** Widens the bar's PnL range to the account valued at `price`. */
  private samplePnl(price: number): void {
    this.barPnl = widenPnlRange(this.barPnl, this.positions.pnlAt(price));
  }

  /**
   * The first protection exit of the open positions on the path of `bar`
   * from `cursor` on; long first at the same point.
   */
  private nextPathExit(
    bar: SimBar,
    cursor: PathPosition,
    skip: ReadonlySet<PositionSide>
  ): PathProtectionExit | null {
    let first: PathProtectionExit | null = null;
    for (const side of POSITION_SIDES) {
      if (skip.has(side)) {
        continue;
      }
      const exit = barProtectionExit(
        side,
        this.positions.protectionPrices(side),
        bar,
        cursor
      );
      if (
        exit !== null &&
        (first === null || comparePathPoints(exit.point, first.point) < 0)
      ) {
        first = exit;
      }
    }
    return first;
  }

  private exitPosition(exit: ProtectionExit, time: number): Execution | null {
    const position = this.positions.get(exit.side);
    if (position === undefined) {
      return null;
    }
    const executed = this.execute({
      cause: exit.cause,
      order: null,
      mark: exitMark(exit, position.id),
      positionSide: exit.side,
      side: exit.side === "long" ? "sell" : "buy",
      orderType: "market",
      reduce: true,
      quantity: position.quantity,
      price: exit.price,
      feeRate: this.fees.market,
      triggerPrice: exit.level,
      createdAt: time,
      time,
      note: exit.cause === "stop_loss" ? STOP_LOSS_NOTE : TAKE_PROFIT_NOTE,
    });
    return executed.ok && executed.value.kind === "execution"
      ? executed.value
      : null;
  }

  private execute(input: ExecuteInput): ValueResult<FillOutcome> {
    const note = input.reduce ? (input.note ?? REDUCE_ONLY_NOTE) : input.note;
    const applied = this.positions.apply({
      side: input.positionSide,
      orderSide: input.side,
      reduce: input.reduce,
      quantity: input.quantity,
      price: input.price,
      feeRate: input.feeRate,
      orderType: input.orderType,
      stopPrice: input.triggerPrice ?? 0,
      createdAt: input.createdAt,
      time: input.time,
      note,
      mark: input.mark,
    });
    if (!applied.ok) {
      return applied;
    }
    const fill = applied.value;
    if (fill.kind === "no_position") {
      return ok({
        kind: "no_position",
        cause: input.cause,
        order: input.order,
        mark: input.mark,
        positionSide: input.positionSide,
        side: input.side,
        price: input.price,
        time: input.time,
      });
    }
    return ok({
      kind: "execution",
      cause: input.cause,
      order: input.order,
      mark: input.mark,
      positionSide: input.positionSide,
      side: input.side,
      orderType: input.orderType,
      reduce: input.reduce,
      requestedQuantity: input.quantity,
      quantity: fill.quantity,
      price: input.price,
      triggerPrice: input.triggerPrice,
      fee: fill.fee,
      realizedPnl: fill.realizedPnl,
      note,
      time: input.time,
      positionId: fill.positionId,
      fillId: fill.orderId,
      previous: fill.previous,
      position: fill.position,
      opened: fill.opened,
      closed: fill.closed,
      closedNetPnl: fill.closedNetPnl,
    });
  }
}
