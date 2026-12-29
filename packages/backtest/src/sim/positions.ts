/**
 * Positions of the simulated account (server backtest `trade.rs`
 * `SimPosition`, `fill_order`, `close_position`) and their take-profit and
 * stop-loss levels (live bot strategy protections).
 *
 * Positions:
 * - Hedge mode: at most one position per side; long and short can be open at
 *   the same time and never net against each other.
 * - An entry fill adds to the position of its side (opening it when there is
 *   none); the entry price is the volume-weighted average of the entry fills.
 * - A reducing fill closes `min(quantity, position quantity)` and realizes
 *   `(price − entry) · quantity` for long, `(entry − price) · quantity` for
 *   short (gross). The entry price does not change on a reduce.
 * - Close tolerance: a reduce of at least `position · (1 − 1e-9)` closes the
 *   whole position, so float residue (`0.1 + 0.2` reduced by `0.3`) never
 *   leaves dust behind. This replaces the server's absolute `f64::EPSILON`,
 *   which keeps dust for large quantities.
 * - Fees: `quantity · price · rate` on every fill, entries and exits.
 * - `max_profit` / `max_loss` follow the net PnL (realized − fees, plus
 *   unrealized at the bar close) at exits and bar closes only.
 * - Open, max and min notional are `quantity · price` at fills and bar closes.
 * - Every fill is recorded in the fill list of its position.
 * - Positions and fills carry the bar of their fill (`barClock`).
 * - A running bot's position (`restore`, a seeded run) opens without a fill,
 *   with the bot's quantity, entry price and open time; its realized PnL,
 *   fees and volume start at zero, and later fills add to it, realize
 *   against its entry price and close it as usual.
 *
 * Protections:
 * - Each side keeps one take-profit and one stop-loss level, set as a price
 *   or as a percent of the entry price. The levels persist across positions
 *   of that side until replaced (live `strategy_protections`); they act only
 *   while a position is open.
 * - A percent level resolves against the current entry price, so it follows
 *   the average entry as the position grows: long take-profit and short
 *   stop-loss at `entry · (1 + p/100)`, the others at `entry · (1 − p/100)`.
 *
 * Program view (`BotPositionSnapshot`): `realizedPnl` is the gross realized
 * PnL, `fee` is the fee cash flow (negative: paid), `fundingFee` is 0, and
 * `pnl` is realized plus unrealized PnL.
 */
import { fail, ok } from "@ltx-lab/engine";
import { assertNever } from "../assertNever";
import { BarClock } from "./barClock";
import type {
  BotPositionSnapshot,
  OrderSide,
  PositionSide,
  ValueResult,
} from "@ltx-lab/engine";
import type { BacktestSeedPosition } from "../protocol";
import type {
  BacktestFillOrderType,
  BacktestPosition,
  BacktestPositionOrder,
  BacktestPositionSeed,
} from "../result";
import type { AccountTotals, RunTotals } from "./pnl";

/** Relative tolerance of a full close. */
export const QUANTITY_TOLERANCE = 1e-9;

/** A take-profit or stop-loss level. */
export type ProtectionLevel =
  | { readonly kind: "price"; readonly price: number }
  /** Percent of the entry price; strictly between 0 and 100. */
  | { readonly kind: "percent"; readonly percent: number };

export type SideProtection = {
  readonly takeProfit: ProtectionLevel | null;
  readonly stopLoss: ProtectionLevel | null;
};

export const NO_PROTECTION: SideProtection = {
  takeProfit: null,
  stopLoss: null,
};

/** Levels to replace; an absent leg keeps its current level. */
export type ProtectionPatch = {
  readonly takeProfit?: ProtectionLevel;
  readonly stopLoss?: ProtectionLevel;
};

/** Protection levels resolved to prices for the open position. */
export type ProtectionPrices = {
  readonly takeProfit: number | null;
  readonly stopLoss: number | null;
};

const NO_PRICES: ProtectionPrices = { takeProfit: null, stopLoss: null };

/** A position as the account tracks it. */
export type PositionState = {
  readonly id: number;
  readonly side: PositionSide;
  /** Absolute size; 0 once closed. */
  readonly quantity: number;
  /** Volume-weighted average entry price. */
  readonly entryPrice: number;
  /** Gross realized PnL (server `total_profit`). */
  readonly realizedPnl: number;
  /** Fees paid; positive. */
  readonly fee: number;
  /** Traded notional of entries and exits (server `volume_realized`). */
  readonly volume: number;
  readonly maxProfit: number;
  readonly maxLoss: number;
  readonly openNotional: number;
  readonly maxNotional: number;
  readonly minNotional: number;
  /** Milliseconds of the first fill. */
  readonly openedAt: number;
  /** Milliseconds of the last fill. */
  readonly updatedAt: number;
  /** Milliseconds of the closing fill; null while open. */
  readonly closedAt: number | null;
};

/** One fill to apply to the position of `side`. */
export type PositionFillRequest = {
  /** The position side the fill belongs to. */
  readonly side: PositionSide;
  readonly orderSide: OrderSide;
  /** Reduces the position (reduce-only or the closing side). */
  readonly reduce: boolean;
  /** Requested quantity; a reduce executes at most the position size. */
  readonly quantity: number;
  readonly price: number;
  /** Fee rate as a fraction of the notional. */
  readonly feeRate: number;
  readonly orderType: BacktestFillOrderType;
  /** Trigger level of a stop, take-profit or stop-loss fill; 0 otherwise. */
  readonly stopPrice: number;
  /** Milliseconds the order was placed. */
  readonly createdAt: number;
  /** Milliseconds of the fill. */
  readonly time: number;
  readonly note: string | null;
  readonly mark: string | null;
};

/** A fill that changed a position. */
export type AppliedFill = {
  readonly kind: "applied";
  readonly positionId: number;
  /** Executed quantity. */
  readonly quantity: number;
  readonly fee: number;
  /** Gross realized PnL of a reduce; null for an entry. */
  readonly realizedPnl: number | null;
  /** The position before the fill, valued at the fill price; null when it opened. */
  readonly previous: BotPositionSnapshot | null;
  /** The position after the fill, valued at the fill price. */
  readonly position: BotPositionSnapshot;
  readonly opened: boolean;
  readonly closed: boolean;
  /**
   * Net PnL of the whole position (gross realized − fees) when this fill
   * closed it: the amount live compounds into `auto_max_amount`.
   */
  readonly closedNetPnl: number | null;
  /** Id of the recorded position order. */
  readonly orderId: number;
};

/** The result of `PositionBook.apply`. */
export type PositionFillResult =
  | AppliedFill
  /** A reduce found no position of its side; nothing changed. */
  | { readonly kind: "no_position" };

class SimPosition implements PositionState {
  readonly id: number;
  readonly side: PositionSide;
  readonly openedAt: number;
  /** Open time (ms) of the bar of the opening fill. */
  readonly barTime: number;
  /** Open time (ms) of the bar of the closing fill; null while open. */
  closedBarTime: number | null = null;
  /** The bot's position a seeded run started with; null when the run opened it. */
  seed: BacktestPositionSeed | null = null;
  quantity = 0;
  entryPrice = 0;
  realizedPnl = 0;
  fee = 0;
  volume = 0;
  maxProfit = 0;
  maxLoss = 0;
  openNotional = 0;
  maxNotional = 0;
  minNotional = 0;
  updatedAt: number;
  closedAt: number | null = null;
  readonly orders: BacktestPositionOrder[] = [];

  constructor(
    id: number,
    side: PositionSide,
    openedAt: number,
    barTime: number
  ) {
    this.id = id;
    this.side = side;
    this.openedAt = openedAt;
    this.updatedAt = openedAt;
    this.barTime = barTime;
  }
}

/** Unrealized gross PnL of `position` at `price`. */
export function unrealizedPnl(
  position: Pick<PositionState, "side" | "quantity" | "entryPrice">,
  price: number
): number {
  return position.side === "long"
    ? (price - position.entryPrice) * position.quantity
    : (position.entryPrice - price) * position.quantity;
}

/** Net PnL of `position` at `price`: realized + unrealized − fees. */
export function netPnl(position: PositionState, price: number): number {
  return position.realizedPnl + unrealizedPnl(position, price) - position.fee;
}

/**
 * The price of a protection level for a position of `side` entered at
 * `entryPrice`; null when a percent level has no positive entry or resolves
 * to a non-positive price.
 */
export function protectionLevelPrice(
  side: PositionSide,
  entryPrice: number,
  level: ProtectionLevel,
  takeProfit: boolean
): number | null {
  switch (level.kind) {
    case "price":
      return level.price;
    case "percent": {
      if (!(entryPrice > 0)) {
        return null;
      }
      const change = level.percent / 100;
      const increase = (side === "long") === takeProfit;
      const price = entryPrice * (increase ? 1 + change : 1 - change);
      return Number.isFinite(price) && price > 0 ? price : null;
    }
    default:
      return assertNever(level);
  }
}

function levelError(
  level: ProtectionLevel,
  takeProfit: boolean
): string | null {
  const name = takeProfit ? "take-profit" : "stop-loss";
  switch (level.kind) {
    case "price":
      return Number.isFinite(level.price) && level.price > 0
        ? null
        : `${name} price must be positive`;
    case "percent":
      return Number.isFinite(level.percent) &&
        level.percent > 0 &&
        level.percent < 100
        ? null
        : `${name} percentage must be greater than zero and less than 100`;
    default:
      return assertNever(level);
  }
}

function fillError(request: PositionFillRequest): string | null {
  if (!Number.isFinite(request.price) || request.price <= 0) {
    return "fill price must be finite and positive";
  }
  if (!Number.isFinite(request.quantity) || request.quantity <= 0) {
    return "fill quantity must be finite and positive";
  }
  if (!Number.isFinite(request.feeRate) || request.feeRate < 0) {
    return "fee rate must be finite and not negative";
  }
  return null;
}

/** Why a seed position is unusable; null when it is usable. */
export function seedPositionError(seed: BacktestSeedPosition): string | null {
  if (!Number.isFinite(seed.qty) || seed.qty <= 0) {
    return `the seed ${seed.side} position quantity must be finite and positive`;
  }
  if (!Number.isFinite(seed.entryPrice) || seed.entryPrice <= 0) {
    return `the seed ${seed.side} position entry price must be finite and positive`;
  }
  if (!Number.isSafeInteger(seed.openedAt)) {
    return `the seed ${seed.side} position open time must be whole milliseconds`;
  }
  return null;
}

/** `-value` without producing `-0`. */
function cashFlow(paid: number): number {
  return paid === 0 ? 0 : -paid;
}

function updateNotional(position: SimPosition, price: number): void {
  const notional = position.quantity * price;
  if (!Number.isFinite(notional) || notional <= 0) {
    return;
  }
  if (position.openNotional <= 0) {
    position.openNotional = notional;
    position.maxNotional = notional;
    position.minNotional = notional;
    return;
  }
  position.maxNotional = Math.max(position.maxNotional, notional);
  position.minNotional = Math.min(position.minNotional, notional);
}

function recordExtremes(position: SimPosition, pnl: number): void {
  position.maxProfit = Math.max(position.maxProfit, pnl);
  position.maxLoss = Math.min(position.maxLoss, pnl);
}

export type PositionBookOptions = {
  /** Bot leverage shown in position snapshots. */
  readonly leverage: number | null;
  /** The bar the run is processing; by default a record's bar is its time. */
  readonly barClock?: BarClock;
};

/** The positions of the account, one per side, and their protections. */
export class PositionBook {
  private readonly leverage: number | null;
  private readonly barClock: BarClock;
  private nextPositionId = 1;
  private nextFillId = 1;
  private readonly openBySide = new Map<PositionSide, SimPosition>();
  private readonly all: SimPosition[] = [];
  private readonly protections = new Map<PositionSide, SideProtection>();
  private closedProfit = 0;
  private closedFees = 0;
  private closedVolume = 0;
  private closedLongPnl = 0;
  private closedShortPnl = 0;
  /** Closed positions per side. */
  private readonly closedCount = new Map<PositionSide, number>();

  constructor(options: PositionBookOptions) {
    this.leverage = options.leverage;
    this.barClock = options.barClock ?? new BarClock();
  }

  /** The open position of `side`. */
  get(side: PositionSide): PositionState | undefined {
    return this.openBySide.get(side);
  }

  /**
   * The 0-based number of the position of `side` that what happens now
   * belongs to: the open position, or the next one when the side is flat.
   */
  ordinal(side: PositionSide): number {
    return this.closedCount.get(side) ?? 0;
  }

  /** Positions closed so far, both sides. */
  closedPositions(): number {
    let closed = 0;
    for (const count of this.closedCount.values()) {
      closed += count;
    }
    return closed;
  }

  /** Open positions, long first. */
  open(): PositionState[] {
    return this.openPositions();
  }

  /**
   * Opens a running bot's position without a fill (a seeded run): the seed's
   * quantity, entry price and open time, with figures at zero, in the bar
   * `barTime`. Fails when the side already has a position or a seed number
   * is unusable; nothing changes then.
   */
  restore(
    seed: BacktestSeedPosition,
    barTime: number
  ): ValueResult<PositionState> {
    const error = seedPositionError(seed);
    if (error !== null) {
      return fail(error);
    }
    if (this.openBySide.has(seed.side)) {
      return fail(`the seed has more than one ${seed.side} position`);
    }
    const position = new SimPosition(
      this.nextPositionId,
      seed.side,
      seed.openedAt,
      barTime
    );
    this.nextPositionId += 1;
    position.quantity = seed.qty;
    position.entryPrice = seed.entryPrice;
    position.seed = {
      opened_at: seed.openedAt,
      qty: seed.qty,
      entry_price: seed.entryPrice,
    };
    this.openBySide.set(seed.side, position);
    this.all.push(position);
    return ok(position);
  }

  /** Applies one fill (see the position rules above). */
  apply(request: PositionFillRequest): ValueResult<PositionFillResult> {
    const error = fillError(request);
    if (error !== null) {
      return fail(error);
    }
    return ok(request.reduce ? this.reduce(request) : this.enter(request));
  }

  /** The program view of the open position of `side` at `price`. */
  snapshot(
    side: PositionSide,
    price: number | null
  ): BotPositionSnapshot | null {
    const position = this.openBySide.get(side);
    return position === undefined ? null : this.openSnapshot(position, price);
  }

  /** Program views of the open positions at `price`, long first. */
  snapshots(price: number | null): BotPositionSnapshot[] {
    return this.openPositions().map((position) =>
      this.openSnapshot(position, price)
    );
  }

  /** Replaces the given protection legs of `side`. */
  setProtection(side: PositionSide, patch: ProtectionPatch): ValueResult<null> {
    const current = this.protection(side);
    const takeProfit = patch.takeProfit ?? current.takeProfit;
    const stopLoss = patch.stopLoss ?? current.stopLoss;
    const takeProfitError =
      patch.takeProfit === undefined
        ? null
        : levelError(patch.takeProfit, true);
    if (takeProfitError !== null) {
      return fail(takeProfitError);
    }
    const stopLossError =
      patch.stopLoss === undefined ? null : levelError(patch.stopLoss, false);
    if (stopLossError !== null) {
      return fail(stopLossError);
    }
    this.protections.set(side, { takeProfit, stopLoss });
    return ok(null);
  }

  /** The protection levels of `side`. */
  protection(side: PositionSide): SideProtection {
    return this.protections.get(side) ?? NO_PROTECTION;
  }

  /** The protection prices of the open position of `side`. */
  protectionPrices(side: PositionSide): ProtectionPrices {
    const position = this.openBySide.get(side);
    if (position === undefined) {
      return NO_PRICES;
    }
    const levels = this.protection(side);
    return {
      takeProfit:
        levels.takeProfit === null
          ? null
          : protectionLevelPrice(
              side,
              position.entryPrice,
              levels.takeProfit,
              true
            ),
      stopLoss:
        levels.stopLoss === null
          ? null
          : protectionLevelPrice(
              side,
              position.entryPrice,
              levels.stopLoss,
              false
            ),
    };
  }

  /** Bar close: notionals and PnL extremes of the open positions at `price`. */
  updateExtrema(price: number): void {
    if (!Number.isFinite(price) || price <= 0) {
      return;
    }
    for (const position of this.openPositions()) {
      updateNotional(position, price);
      recordExtremes(position, netPnl(position, price));
    }
  }

  /** Closed positions plus open positions valued at `price`. */
  totals(price: number): AccountTotals {
    let pnl = this.closedProfit - this.closedFees;
    let profit = this.closedProfit;
    let fee = this.closedFees;
    let volume = this.closedVolume;
    let longPnl = this.closedLongPnl;
    let shortPnl = this.closedShortPnl;
    for (const position of this.openPositions()) {
      const net = netPnl(position, price);
      pnl += net;
      profit += position.realizedPnl;
      fee += position.fee;
      volume += position.volume;
      if (position.side === "long") {
        longPnl += net;
      } else {
        shortPnl += net;
      }
    }
    return { pnl, profit, fee, volume, longPnl, shortPnl };
  }

  /** `totals(price).pnl` without the other totals (the same sums in the same order). */
  pnlAt(price: number): number {
    let pnl = this.closedProfit - this.closedFees;
    const long = this.openBySide.get("long");
    const short = this.openBySide.get("short");
    if (long !== undefined) {
      pnl += netPnl(long, price);
    }
    if (short !== undefined) {
      pnl += netPnl(short, price);
    }
    return pnl;
  }

  /** Realized totals of every position, open or closed. */
  runTotals(): RunTotals {
    let profit = 0;
    let fee = 0;
    let volume = 0;
    for (const position of this.all) {
      profit += position.realizedPnl;
      fee += position.fee;
      volume += position.volume;
    }
    return { profit, fee, volume };
  }

  /** Every position with its recorded fills, in opening order. */
  records(): BacktestPosition[] {
    return this.all.map((position) => ({
      id: position.id,
      side: position.side,
      total_profit: position.realizedPnl,
      fee: position.fee,
      max_profit: position.maxProfit,
      max_loss: position.maxLoss,
      open_notional: position.openNotional,
      max_notional: position.maxNotional,
      min_notional: position.minNotional,
      orders: position.orders.map((order) => ({ ...order })),
      bar_time: position.barTime,
      closed_bar_time: position.closedBarTime,
      seed: position.seed === null ? null : { ...position.seed },
    }));
  }

  private openPositions(): SimPosition[] {
    const positions: SimPosition[] = [];
    const long = this.openBySide.get("long");
    const short = this.openBySide.get("short");
    if (long !== undefined) {
      positions.push(long);
    }
    if (short !== undefined) {
      positions.push(short);
    }
    return positions;
  }

  private enter(request: PositionFillRequest): AppliedFill {
    const existing = this.openBySide.get(request.side);
    const previous =
      existing === undefined
        ? null
        : this.openSnapshot(existing, request.price);
    const position =
      existing ??
      new SimPosition(
        this.nextPositionId,
        request.side,
        request.time,
        this.barClock.barOf(request.time)
      );
    if (existing === undefined) {
      this.nextPositionId += 1;
      this.openBySide.set(request.side, position);
      this.all.push(position);
    }
    const quantity = request.quantity;
    const fee = quantity * request.price * request.feeRate;
    const total = position.quantity + quantity;
    position.entryPrice =
      position.quantity <= 0
        ? request.price
        : (position.entryPrice * position.quantity + request.price * quantity) /
          total;
    position.quantity = total;
    updateNotional(position, request.price);
    position.fee += fee;
    position.volume += quantity * request.price;
    position.updatedAt = request.time;
    const orderId = this.recordFill(position, request, quantity, fee, null);
    return {
      kind: "applied",
      positionId: position.id,
      quantity,
      fee,
      realizedPnl: null,
      previous,
      position: this.openSnapshot(position, request.price),
      opened: existing === undefined,
      closed: false,
      closedNetPnl: null,
      orderId,
    };
  }

  private reduce(request: PositionFillRequest): PositionFillResult {
    const position = this.openBySide.get(request.side);
    if (position === undefined) {
      return { kind: "no_position" };
    }
    const previous = this.openSnapshot(position, request.price);
    const closes =
      request.quantity >= position.quantity * (1 - QUANTITY_TOLERANCE);
    const quantity = closes ? position.quantity : request.quantity;
    updateNotional(position, request.price);
    const realized =
      position.side === "long"
        ? (request.price - position.entryPrice) * quantity
        : (position.entryPrice - request.price) * quantity;
    const fee = quantity * request.price * request.feeRate;
    position.realizedPnl += realized;
    position.fee += fee;
    position.volume += quantity * request.price;
    position.quantity = closes ? 0 : position.quantity - quantity;
    if (!closes) {
      updateNotional(position, request.price);
    }
    recordExtremes(position, position.realizedPnl - position.fee);
    position.updatedAt = request.time;
    const orderId = this.recordFill(position, request, quantity, fee, realized);
    if (closes) {
      this.close(position, request.time);
    }
    return {
      kind: "applied",
      positionId: position.id,
      quantity,
      fee,
      realizedPnl: realized,
      previous,
      position: closes
        ? this.closedSnapshot(position)
        : this.openSnapshot(position, request.price),
      opened: false,
      closed: closes,
      closedNetPnl: closes ? position.realizedPnl - position.fee : null,
      orderId,
    };
  }

  private close(position: SimPosition, time: number): void {
    position.closedAt = time;
    position.closedBarTime = this.barClock.barOf(time);
    this.openBySide.delete(position.side);
    this.closedCount.set(position.side, this.ordinal(position.side) + 1);
    const net = position.realizedPnl - position.fee;
    this.closedProfit += position.realizedPnl;
    this.closedFees += position.fee;
    this.closedVolume += position.volume;
    if (position.side === "long") {
      this.closedLongPnl += net;
    } else {
      this.closedShortPnl += net;
    }
  }

  private recordFill(
    position: SimPosition,
    request: PositionFillRequest,
    quantity: number,
    fee: number,
    realizedPnl: number | null
  ): number {
    const id = this.nextFillId;
    this.nextFillId += 1;
    position.orders.push({
      id,
      price: request.price,
      qty: request.orderSide === "buy" ? quantity : -quantity,
      side: request.orderSide,
      order_type: request.orderType,
      amount: quantity * request.price,
      fee,
      realized_pnl: realizedPnl,
      stop_price: request.stopPrice,
      created_at: request.createdAt,
      update_at: request.time,
      note: request.note,
      mark: request.mark,
      bar_time: this.barClock.barOf(request.time),
    });
    return id;
  }

  private openSnapshot(
    position: SimPosition,
    price: number | null
  ): BotPositionSnapshot {
    const unrealized = price === null ? null : unrealizedPnl(position, price);
    return {
      side: position.side,
      closed: false,
      quantity: position.quantity,
      entryPrice: position.entryPrice,
      pnl: position.realizedPnl + (unrealized ?? 0),
      unrealizedPnl: unrealized,
      realizedPnl: position.realizedPnl,
      fee: cashFlow(position.fee),
      fundingFee: 0,
      leverage: this.leverage,
      updatedAt: position.updatedAt,
    };
  }

  private closedSnapshot(position: SimPosition): BotPositionSnapshot {
    return {
      side: position.side,
      closed: true,
      quantity: 0,
      entryPrice: position.entryPrice,
      pnl: position.realizedPnl,
      unrealizedPnl: 0,
      realizedPnl: position.realizedPnl,
      fee: cashFlow(position.fee),
      fundingFee: 0,
      leverage: this.leverage,
      updatedAt: position.updatedAt,
    };
  }
}
