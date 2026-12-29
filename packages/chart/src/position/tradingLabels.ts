/**
 * What the trading layers and the price-alert layer draw and say under the Display menu:
 * which parts are drawn, why a row or a choice cannot be used,
 * the liquidation and breakeven lines, the TP/SL and position P&L texts in Value, Ticks or
 * Percentage, where a line's label sits (Extend lines left, Label alignment; clear of the legend
 * in `legend/legendArea.ts`, `placeLineLabel`), the fill details of a clicked fill marker and
 * the price alert lines.
 */
import type { FilledOrderSelectedDetail } from "../types/chartEvents";
import type {
  ChartSettings,
  ChartSettingsDisplay,
  ChartTradingLabelUnit,
} from "../types/client/chart";
import type { KLineChartAlertLine } from "../types/client/dataAdapter";
import { PositionDirection } from "../types/client/direction";
import type { PositionOrder, PositionOrderType } from "../types/client/order";
import type { TradePosition } from "../types/client/trade";
import type { DisplayItemState } from "../display/displayItems";
import { colorWithAlpha } from "../display/chartType";
import type { LineLabelAnchor } from "../legend/legendArea";
import { formatChartDate } from "../utils/date";
import { formatBigNumber, formatNum } from "../utils/number";

// ---------------------------------------------------------------------------------------------
// Parts drawn

/** What the trading layers draw now: each Display row's part, all off while hidden. */
export type TradingParts = {
  /** Open order lines and the preview orders (Open orders). */
  openOrders: boolean;
  /** Position lines and their fills, the preview positions and a run's positions (Cost of positions). */
  positions: boolean;
  liquidationPrice: boolean;
  breakevenPrice: boolean;
  /** Filled-order markers (Historical orders). */
  orderHistory: boolean;
  /** Finished positions (Historical positions). */
  positionHistory: boolean;
};

/**
 * The parts the trading layers draw: each by its Display row, and none while Hide options
 * "Hide positions and orders" is on (`drawings.tradingVisible` off).
 */
export function tradingParts(
  settings: Pick<
    ChartSettings,
    "display" | "orderHistory" | "position" | "drawings"
  >
): TradingParts {
  const shown = settings.drawings.tradingVisible;
  const { display } = settings;
  return {
    openOrders: shown && display.openOrders,
    positions: shown && display.positions,
    liquidationPrice: shown && display.liquidationPrice,
    breakevenPrice: shown && display.breakevenPrice,
    orderHistory: shown && settings.orderHistory.show,
    positionHistory: shown && settings.position.showFinished,
  };
}

// ---------------------------------------------------------------------------------------------
// Row states

/** Reason of the Ticks choice on a symbol without a price tick size. */
export const NO_TICK_SIZE_REASON = "No tick size for this symbol";

/** Reason of the Breakeven price row while no position of the chart carries a breakeven price. */
export const BREAKEVEN_UNAVAILABLE_REASON = "Not provided for this account";

/** Reason of the rows of a layer that a bar replay pauses. */
export const PAUSED_DURING_REPLAY_REASON = "Paused during replay";

const NO_DISABLED_OPTIONS: DisplayItemState["disabledOptions"] = [];
const TICKS_DISABLED: DisplayItemState["disabledOptions"] = [
  { value: "ticks", reason: NO_TICK_SIZE_REASON },
];

/** A price that can be drawn: finite and above 0. */
function isPrice(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** `tickSize` when it can count ticks, else `null`. */
export function usableTickSize(
  tickSize: number | null | undefined
): number | null {
  return isPrice(tickSize) ? tickSize : null;
}

/** The choices of a TP/SL or P&L row the symbol cannot show: Ticks without a tick size. */
export function labelUnitDisabledOptions(
  tickSize: number | null
): DisplayItemState["disabledOptions"] {
  return usableTickSize(tickSize) === null
    ? TICKS_DISABLED
    : NO_DISABLED_OPTIONS;
}

/** Why the Breakeven price row is disabled: while no position carries a breakeven price. */
export function breakevenRowReason(
  positions: readonly Pick<TradePosition, "breakeven_price">[]
): string | null {
  return positions.some((position) => isPrice(position.breakeven_price))
    ? null
    : BREAKEVEN_UNAVAILABLE_REASON;
}

// ---------------------------------------------------------------------------------------------
// Liquidation and breakeven lines

export type PositionPriceLineKind = "liquidation" | "breakeven";

/** A liquidation or breakeven line of a position (`priceLevel` overlay). */
export type PositionPriceLine = {
  /** Overlay id. */
  id: string;
  kind: PositionPriceLineKind;
  price: number;
};

/**
 * The liquidation and breakeven lines of the open positions of `symbolKey`: one per position
 * and price above 0, for the parts that are on.
 */
export function positionPriceLines(
  positions: readonly TradePosition[],
  symbolKey: string,
  parts: Pick<TradingParts, "liquidationPrice" | "breakevenPrice">
): PositionPriceLine[] {
  return positions.flatMap((position): PositionPriceLine[] => {
    if (position.symbol_key !== symbolKey || position.quantity === 0) {
      return [];
    }
    const lines: PositionPriceLine[] = [];
    if (parts.liquidationPrice && isPrice(position.liquidation_price)) {
      lines.push({
        id: `trade_position_liquidation_${position.position_id}`,
        kind: "liquidation",
        price: position.liquidation_price,
      });
    }
    if (parts.breakevenPrice && isPrice(position.breakeven_price)) {
      lines.push({
        id: `trade_position_breakeven_${position.position_id}`,
        kind: "breakeven",
        price: position.breakeven_price,
      });
    }
    return lines;
  });
}

// ---------------------------------------------------------------------------------------------
// TP/SL and position P&L texts

/** The position a P&L is measured against: its side and average entry price. */
export type PnlBasis = {
  side: typeof PositionDirection.LONG | typeof PositionDirection.SHORT;
  entryPrice: number;
};

/** How the labels of one layer state a profit or loss. */
export type TradingLabelOptions = {
  /** TP/SL display; Ticks only with a tick size (`tradingLabelOptions`). */
  tpSl: ChartTradingLabelUnit;
  /** Position P&L; Ticks only with a tick size. */
  positionPnl: ChartTradingLabelUnit;
  /** The symbol's price tick size; `null` without one. */
  tickSize: number | null;
};

/**
 * The label units of the Display rows for a symbol with `tickSize`. A stored Ticks choice on a
 * symbol without a tick size shows Value, the row's Ticks being disabled there.
 */
export function tradingLabelOptions(
  display: Pick<ChartSettingsDisplay, "tpSlLabel" | "positionPnl">,
  tickSize: number | null | undefined
): TradingLabelOptions {
  const usable = usableTickSize(tickSize);
  const unit = (choice: ChartTradingLabelUnit): ChartTradingLabelUnit =>
    choice === "ticks" && usable === null ? "value" : choice;
  return {
    tpSl: unit(display.tpSlLabel),
    positionPnl: unit(display.positionPnl),
    tickSize: usable,
  };
}

function sideSign(basis: PnlBasis): 1 | -1 {
  return basis.side === PositionDirection.LONG ? 1 : -1;
}

/** PnL relative to the entry price, in percent: `((price − entry) / entry) × 100 × sign`. */
export function pnlPercent(price: number, basis: PnlBasis): number | null {
  if (!isPrice(basis.entryPrice) || !Number.isFinite(price)) {
    return null;
  }
  return (
    ((price - basis.entryPrice) / basis.entryPrice) * 100 * sideSign(basis)
  );
}

/** PnL in price ticks: `((price − entry) × sign) / tickSize`. */
export function pnlTicks(
  price: number,
  basis: PnlBasis,
  tickSize: number | null
): number | null {
  if (
    !isPrice(basis.entryPrice) ||
    !Number.isFinite(price) ||
    tickSize === null ||
    !isPrice(tickSize)
  ) {
    return null;
  }
  return ((price - basis.entryPrice) * sideSign(basis)) / tickSize;
}

/** The money PnL of `quantity` closed at `price`: `(price − entry) × sign × quantity`. */
export function pnlValue(
  price: number,
  basis: PnlBasis,
  quantity: number
): number | null {
  if (
    !isPrice(basis.entryPrice) ||
    !Number.isFinite(price) ||
    !Number.isFinite(quantity)
  ) {
    return null;
  }
  return (price - basis.entryPrice) * sideSign(basis) * Math.abs(quantity);
}

function signed(text: string, value: number): string {
  return value > 0 ? `+${text}` : text;
}

function percentText(percent: number): string {
  return `${signed(formatNum(percent, 2), percent)}%`;
}

function ticksText(ticks: number): string {
  const rounded = Math.round(ticks);
  // `Math.round(-0.4)` is -0: shown as 0.
  const whole = rounded === 0 ? 0 : rounded;
  const unit = Math.abs(whole) === 1 ? "tick" : "ticks";
  return `${signed(formatNum(whole, 0), whole)} ${unit}`;
}

/**
 * The P&L part of a position line's label at the last price: Value is the money PnL as
 * today's label shows it, Percentage and Ticks measure the move from the entry price. `null` without a last price
 * (or a zero Value, which today's label leaves out).
 */
export function positionPnlText(
  options: Pick<TradingLabelOptions, "positionPnl" | "tickSize">,
  lastPrice: number | null,
  basis: PnlBasis,
  quantity: number
): string | null {
  if (lastPrice === null || !isPrice(lastPrice)) {
    return null;
  }
  switch (options.positionPnl) {
    case "value": {
      const value = pnlValue(lastPrice, basis, quantity);
      const text = value === null ? "" : formatBigNumber(value, "");
      return text === "" ? null : text;
    }
    case "percentage": {
      const percent = pnlPercent(lastPrice, basis);
      return percent === null ? null : percentText(percent);
    }
    case "ticks": {
      const ticks = pnlTicks(lastPrice, basis, options.tickSize);
      return ticks === null ? null : ticksText(ticks);
    }
  }
}

/** Order types whose label is a TP/SL label: the orders that wait for a trigger price. */
const TP_SL_ORDER_TYPES: ReadonlySet<PositionOrderType> = new Set([
  "stop_market",
  "stop_limit",
  "take_profit",
  "take_profit_market",
]);

/** Whether an order of `orderType` is a take profit or stop loss (TP/SL display applies). */
export function isTpSlOrderType(orderType: PositionOrderType): boolean {
  return TP_SL_ORDER_TYPES.has(orderType);
}

/** What an order line's "Est. PnL" part is computed from. */
export type OrderPnlLabel = {
  /** The unit of this order's label: TP/SL display for a TP/SL, Value otherwise. */
  unit: ChartTradingLabelUnit;
  /** The position the order closes, or `null` when it closes none. */
  basis: PnlBasis | null;
  tickSize: number | null;
};

/** The label of an order of `orderType` under `options`, measured against `basis`. */
export function orderPnlLabel(
  orderType: PositionOrderType,
  options: Pick<TradingLabelOptions, "tpSl" | "tickSize">,
  basis: PnlBasis | null
): OrderPnlLabel {
  return {
    unit: isTpSlOrderType(orderType) ? options.tpSl : "value",
    basis,
    tickSize: options.tickSize,
  };
}

/** The price a TP/SL label measures: the trigger price, or the order price without one. */
export function orderTriggerPrice(order: {
  display_price: number;
  price: number | null;
  stop_price: number | null;
}): number {
  return order.price !== null && isPrice(order.stop_price)
    ? order.stop_price
    : order.display_price;
}

/**
 * The "Est. PnL" part of an order line's label: Value is today's estimated close PnL
 * (`closePnl`), Percentage and Ticks measure the move from the entry price to the trigger price. Empty when the order
 * closes no position.
 */
export function orderPnlText(
  closePnl: number | null,
  triggerPrice: number,
  label: OrderPnlLabel | null | undefined
): string {
  if (closePnl === null) {
    return "";
  }
  const unit = label?.unit ?? "value";
  const basis = label?.basis ?? null;
  if (unit !== "value" && basis !== null) {
    const measure =
      unit === "percentage"
        ? pnlPercent(triggerPrice, basis)
        : pnlTicks(triggerPrice, basis, label?.tickSize ?? null);
    if (measure !== null) {
      return `Est. PnL ${unit === "percentage" ? percentText(measure) : ticksText(measure)}`;
    }
  }
  return `Est. PnL ${closePnl > 0 ? "+" : ""}${closePnl === 0 ? "0" : formatBigNumber(closePnl, "")}`;
}

// ---------------------------------------------------------------------------------------------
// Line geometry (Extend lines left, Label alignment)

export type TradingLineAlignment = ChartSettingsDisplay["lineAlignment"];

/** Extend lines left and Label alignment of the order and position lines. */
export type TradingLineOptions = {
  extendLeft: boolean;
  alignment: TradingLineAlignment;
};

/** Today's lines: the label at 20 % of the width, order lines from the label to the right edge. */
export const DEFAULT_TRADING_LINES: TradingLineOptions = {
  extendLeft: false,
  alignment: "left",
};

export function tradingLineOptions(
  display: Pick<ChartSettingsDisplay, "extendLinesLeft" | "lineAlignment">
): TradingLineOptions {
  return {
    extendLeft: display.extendLinesLeft,
    alignment: display.lineAlignment,
  };
}

/** Share of the pane width a left-aligned label (and today's order line) starts at. */
const LABEL_EDGE_SHARE = 0.2;

/**
 * Where a left-aligned position line shows its TP/SL button (today's place) while that is clear
 * of its label (`leftActionX`).
 */
const LEFT_ACTION_SHARE = 0.55;

/** Gap between a label and the button beside it, px. */
const LABEL_ACTION_GAP = 4;

/**
 * Where the button (`actionWidth` wide) of a left-aligned label from `labelX`, `labelWidth`
 * wide, sits in a pane `width` wide, so it never covers the label: at 55 % of the width (today's
 * place) while that is clear of the label; else right after the label where it fits in the
 * pane; else right before it, at the pane's left edge at the least.
 */
function leftActionX(
  width: number,
  labelX: number,
  labelWidth: number,
  actionWidth: number
): number {
  const today = width * LEFT_ACTION_SHARE;
  const afterLabel = labelX + labelWidth + LABEL_ACTION_GAP;
  if (today >= afterLabel) {
    return today;
  }
  if (afterLabel + actionWidth <= width) {
    return afterLabel;
  }
  return Math.max(0, labelX - LABEL_ACTION_GAP - actionWidth);
}

/**
 * A place of the button beside a line's label (`tradingActionPlaces`): where it is (`side`: at
 * 55 % of the pane, right after the label or right before it) and its left edge.
 */
export type TradingActionPlace = {
  side: "share" | "after" | "before";
  x: number;
};

/**
 * The places, best first, of the button (`actionWidth` wide) beside a line's label from
 * `labelX`, `labelWidth` wide, wherever the label is on its line, in a pane `width` wide, by
 * Label alignment (`alignment`): with Left at 55 % of the width while that is right of the label
 * (`leftActionX`), then right after the label, then right before it; with Center right after the
 * label, then right before it; with Right right before it, then right after it. One that has
 * room is taken (`placeLineButton`).
 */
export function tradingActionPlaces(
  width: number,
  labelX: number,
  labelWidth: number,
  alignment: TradingLineAlignment,
  actionWidth: number
): TradingActionPlace[] {
  const after: TradingActionPlace = {
    side: "after",
    x: labelX + labelWidth + LABEL_ACTION_GAP,
  };
  const before: TradingActionPlace = {
    side: "before",
    x: labelX - LABEL_ACTION_GAP - actionWidth,
  };
  switch (alignment) {
    case "left": {
      const share = width * LEFT_ACTION_SHARE;
      return share >= after.x
        ? [{ side: "share", x: share }, after, before]
        : [after, before];
    }
    case "center":
      return [after, before];
    case "right":
      return [before, after];
  }
}

/**
 * The part of a line label's place that stays where it is while the label's width changes, in a
 * pane `width` wide, by Label alignment (`tradingLineLayout`): with Left its left edge at 20 % of
 * the width, with Center its middle in the middle of the pane, with Right its right edge at the
 * price axis.
 */
export function tradingLabelAnchor(
  width: number,
  alignment: TradingLineAlignment
): LineLabelAnchor {
  switch (alignment) {
    case "left":
      return { edge: "left", x: width * LABEL_EDGE_SHARE };
    case "center":
      return { edge: "middle", x: width / 2 };
    case "right":
      return { edge: "right", x: width };
  }
}

/** Where a line's label sits and where an order line starts, in pane pixels. */
export type TradingLineLayout = {
  /** Left edge of the label. */
  labelX: number;
  /** Start of an order line (its end is the right edge of the pane). */
  lineStartX: number;
  /** Left edge of the button beside the label (a position's TP/SL button). */
  actionX: number;
};

/**
 * The label place of an order or position line in a pane `width` wide, for a label
 * `labelWidth` wide: Left at 20 % of the width (today's place), Center in the middle, Right
 * at the right end of the line, next to the price axis (TradingView Trading tab). An order
 * line starts at its label (Left, Center) or, with Right, where a Left line starts (the label
 * at its right end); at the left edge with Extend lines left. The button beside the label
 * (`actionWidth` wide) sits at 55 % with Left, or beside the label where 55 % would cover it
 * (`leftActionX`), after the label with Center and before it with Right, so it stays in the
 * pane.
 */
export function tradingLineLayout(
  width: number,
  labelWidth: number,
  options: TradingLineOptions,
  actionWidth = 0
): TradingLineLayout {
  const fitted = (x: number) =>
    Math.max(0, Math.min(x, Math.max(0, width - labelWidth)));
  const lineStart = (labelX: number) => (options.extendLeft ? 0 : labelX);
  switch (options.alignment) {
    case "left": {
      const labelX = width * LABEL_EDGE_SHARE;
      return {
        labelX,
        lineStartX: lineStart(labelX),
        actionX: leftActionX(width, labelX, labelWidth, actionWidth),
      };
    }
    case "center": {
      const labelX = fitted(width / 2 - labelWidth / 2);
      return {
        labelX,
        lineStartX: lineStart(labelX),
        actionX: labelX + labelWidth + LABEL_ACTION_GAP,
      };
    }
    case "right": {
      const labelX = fitted(width - labelWidth);
      return {
        labelX,
        lineStartX: lineStart(Math.min(labelX, width * LABEL_EDGE_SHARE)),
        actionX: Math.max(0, labelX - LABEL_ACTION_GAP - actionWidth),
      };
    }
  }
}

/**
 * How far a preview ("SIM") line's label, from `left` to `right` (with the button before it,
 * if any) in a pane `width` wide, moves so it lies whole in the pane: 0 where it fits, else left
 * until it ends at the pane's right edge, by the price axis, or right until it starts at the
 * pane's left edge; `null` when it is wider than the pane, so it is not drawn.
 */
export function previewLabelShift(
  left: number,
  right: number,
  width: number
): number | null {
  if (right - left > width) {
    return null;
  }
  if (right > width) {
    return width - right;
  }
  return left < 0 ? -left : 0;
}

// ---------------------------------------------------------------------------------------------
// Fill details (the fill marker popover)

/** One row of a fill's details. */
export type FillDetailRow = {
  id: string;
  label: string;
  value: string;
};

function moneyText(value: number): string {
  return `${formatBigNumber(value, "") || "0"} $`;
}

function orderTypeText(orderType: PositionOrderType | undefined): string {
  return orderType
    ? orderType
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ")
    : "Order";
}

/** "Buy" or "Sell": the side of a fill by its signed quantity. */
export function fillSideLabel(order: Pick<PositionOrder, "qty">): string {
  return order.qty > 0 ? "Buy" : "Sell";
}

/**
 * The rows of a clicked fill: the rows the order details window showed. `formatPrice` writes
 * the price and the stop price as the price axis does (the symbol's price precision).
 */
export function fillDetailRows(
  order: PositionOrder,
  formatPrice: (price: number) => string
): FillDetailRow[] {
  const price = order.price || order.stop_price || 0;
  const rows: FillDetailRow[] = [
    { id: "type", label: "Type", value: orderTypeText(order.order_type) },
    {
      id: "price",
      label: "Price",
      value: order.price > 0 ? formatPrice(order.price) : "—",
    },
    {
      id: "stop_price",
      label: "Stop price",
      value:
        order.stop_price !== undefined && order.stop_price > 0
          ? formatPrice(order.stop_price)
          : "—",
    },
  ];
  if (order.position_side) {
    rows.push({
      id: "position_side",
      label: "Position side",
      value: order.position_side,
    });
  }
  rows.push({
    id: "qty",
    label: "Qty",
    value: formatBigNumber(Math.abs(order.qty), ""),
  });
  if (order.qty_filled !== undefined) {
    rows.push({
      id: "qty_filled",
      label: "Qty filled",
      value: formatBigNumber(order.qty_filled, ""),
    });
  }
  rows.push({
    id: "amount",
    label: "Amount",
    value: moneyText(Math.abs(order.qty) * price),
  });
  if (order.realized_pnl !== undefined && order.realized_pnl !== null) {
    rows.push({
      id: "realized_pnl",
      label: "Realized PnL",
      value: moneyText(order.realized_pnl),
    });
  }
  if (order.fee !== undefined && order.fee !== null) {
    rows.push({ id: "fee", label: "Fee", value: moneyText(order.fee) });
  }
  if (order.status) {
    rows.push({ id: "status", label: "Status", value: order.status });
  }
  if (order.update_at !== undefined) {
    rows.push({
      id: "time",
      label: "Time",
      value: formatChartDate(order.update_at),
    });
  }
  if (order.original_id) {
    rows.push({
      id: "order_id",
      label: "Order ID",
      value: String(order.original_id),
    });
  }
  if (order.client_id) {
    rows.push({
      id: "client_id",
      label: "Client ID",
      value: String(order.client_id),
    });
  }
  if (order.note) {
    rows.push({ id: "note", label: "Notes", value: order.note });
  }
  if (order.mark) {
    rows.push({ id: "mark", label: "Mark", value: order.mark });
  }
  return rows;
}

/** The pointer part of a klinecharts overlay event. */
export type OverlayPointer = { pageX?: number; pageY?: number };

/**
 * What a click on a fill marker of chart `chartId` tells its fill popover: the fill and the
 * page point of the click (`null` without a pointer).
 */
export function filledOrderSelection(
  order: PositionOrder,
  chartId: string,
  pointer: OverlayPointer
): FilledOrderSelectedDetail {
  const { pageX, pageY } = pointer;
  return {
    order,
    chartId,
    anchor:
      pageX !== undefined && pageY !== undefined ? { pageX, pageY } : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Price alert lines

/** Opacity of an alert line that can no longer trigger (and of one waiting for its update). */
export const DIMMED_ALERT_OPACITY = 0.45;

/**
 * The alert lines the chart draws: none while the Display row Price alerts is off; with
 * Settings → Alerts "active only", only the alerts that can still trigger.
 */
export function shownAlertLines<Alert extends KLineChartAlertLine>(
  alerts: readonly Alert[],
  settings: Pick<ChartSettings, "display" | "alerts">
): Alert[] {
  if (!settings.display.priceAlerts) {
    return [];
  }
  return settings.alerts.activeOnly
    ? alerts.filter((alert) => alert.active !== false)
    : [...alerts];
}

/**
 * The colour of an alert line: its own colour, dimmed while it waits for an update and when it
 * can no longer trigger.
 */
export function alertLineColor(
  color: string,
  state: { isLoading: boolean; active: boolean }
): string {
  if (state.isLoading) {
    // The waiting look as it has always been drawn (`#rrggbb` + 45 % alpha).
    return `${color}73`;
  }
  return state.active ? color : colorWithAlpha(color, DIMMED_ALERT_OPACITY);
}
