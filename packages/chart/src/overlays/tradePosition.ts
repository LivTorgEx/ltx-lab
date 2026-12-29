import {
  registerOverlay,
  type Chart,
  type Overlay,
  type OverlayFigure,
} from "klinecharts";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { forecastAhead } from "../forecast/forecastAhead";
import {
  OrderSide,
  PositionDirection,
  type PositionDirection as PositionDirectionType,
} from "../types/client/direction";
import type { TradeOrder } from "../types/client/trade";
import { isTruthy } from "../utils/filter";
import { formatBigNumber } from "../utils/number";
import {
  DEFAULT_TRADING_LINES,
  orderPnlLabel,
  positionPnlText,
  previewLabelShift,
  tradingActionPlaces,
  tradingLabelAnchor,
  tradingLineLayout,
  type OrderPnlLabel,
  type PnlBasis,
  type TradingLabelOptions,
  type TradingLineOptions,
} from "../position/tradingLabels";
import {
  drawnLineParts,
  dropLineLabel,
  lineLabelPane,
  placeLineButton,
  placeLineLabel,
  type LineLabelPane,
  type StackedLineLabel,
} from "../legend/legendArea";
import { setTradingRow, tradingRowBox } from "../navigation/navigationArea";
import {
  holdLineUnderQuickAddButton,
  releaseLineUnderQuickAddButton,
} from "./quickAddButton";
import {
  endDiscardedMove,
  holdLineUnderOrderLabel,
  previewOutOfView,
  releaseLineUnderOrderLabel,
  tradingLabelHeight,
  tradingLabelWidth,
  type DiscardedMove,
  type TradeLineDragChart,
} from "./tradeOrder";

type ProtectionPreviewOrder = TradeOrder & {
  display_price: number;
  close_pnl: number;
  isActive: boolean;
  showInfo: boolean;
  canCancel: boolean;
  amendable: boolean;
  amending: boolean;
  amend_progress: number;
  preview: boolean;
  awaiting_response?: boolean;
  position_id: string;
  pnl_label: OrderPnlLabel;
  lines: TradingLineOptions;
};

export type TradePositionOverlayData = {
  position_side: PositionDirectionType;
  quantity: number;
  entry_price: number;
  reference_price: number;
  entry_timestamp: number;
  position_id: string;
  symbol_key: string;
  can_set_stop_loss: boolean;
  can_set_take_profit: boolean;
  can_show_protection_action?: boolean;
  pending_stop_loss_price?: number;
  pending_take_profit_price?: number;
  pending_progress?: number;
  show_protection_actions?: boolean;
  dragging_protection?: boolean;
  has_dragged_protection?: boolean;
  preview?: boolean;
  preview_amount?: number;
  /**
   * The P&L unit of the label and the TP/SL unit of the TP/SL handles (Display Position P&L,
   * TP/SL display); Value when missing.
   */
  labels?: TradingLabelOptions;
  /** Label alignment (Display); today's place when missing. */
  lines?: TradingLineOptions;
  /**
   * An open position of a backtest run: its P&L is taken at the run's end
   * (`positionPnlPrice`).
   */
  run_position?: boolean;
} & DiscardedMove;

/** Value labels: what a position line shows without Display choices. */
const VALUE_LABELS: TradingLabelOptions = {
  tpSl: "value",
  positionPnl: "value",
  tickSize: null,
};

/** Text of the TP/SL button a hovered position line shows beside its label. */
const PROTECTION_ACTION_TEXT = "TP/SL";

/** Key of a position line's label among the labels placed clear of the legend, with its id. */
const POSITION_LABEL = "position_label";

/** Whether a hovered position line shows its TP/SL button: a TP or SL can be set from it. */
function showsProtectionAction(
  position: Pick<
    TradePositionOverlayData,
    "can_show_protection_action" | "can_set_stop_loss" | "can_set_take_profit"
  >
): boolean {
  return (
    position.can_show_protection_action ??
    (position.can_set_stop_loss || position.can_set_take_profit)
  );
}

/**
 * The real price a position line's P&L is taken at: the close of the chart's last bar (a Heikin
 * Ashi bar keeps it in `rawClose`). A backtest run's open position (`runPosition`) takes the
 * run's end: while the chart data takes the Simulation's forecast page by page, that is the
 * forecast's last candle, which the data may not hold yet (`forecastAhead`), so the P&L stays
 * while the view scrolls.
 */
export function positionPnlPrice(
  chart: Pick<Chart, "getDataList">,
  runPosition: boolean
): number | undefined {
  const ahead = runPosition ? forecastAhead(chart) : null;
  if (ahead !== null) {
    return ahead.endClose;
  }
  const candles = chart.getDataList();
  const last = candles[candles.length - 1];
  return last?.rawClose ?? last?.close;
}

/** The side and entry price a position's P&L is measured against. */
function positionBasis(position: TradePositionOverlayData): PnlBasis {
  return {
    side:
      position.position_side === PositionDirection.SHORT
        ? PositionDirection.SHORT
        : PositionDirection.LONG,
    entryPrice: position.entry_price,
  };
}

export function getProtectionPreviewOverlayId(positionId: string) {
  return `trade_position_protection_preview_${positionId}`;
}

function isProtectionDragHandle(figure: OverlayFigure | undefined) {
  const attrs = figure?.attrs;
  if (typeof attrs !== "object" || attrs === null || !("role" in attrs)) {
    return undefined;
  }
  return attrs.role === "protection-tp-sl";
}

/** What a `tradePosition` line keeps between data updates: its hover and TP/SL drag state. */
export type TradePositionPointerState = {
  show_protection_actions: boolean;
  dragging_protection: boolean;
  has_dragged_protection: boolean;
};

/** The pointer state of the position line `id`; `null` when `chart` has no such line. */
export function tradePositionPointerState(
  chart: Chart,
  id: string
): TradePositionPointerState | null {
  const data = chart.getOverlays({ id })[0]?.extendData;
  if (typeof data !== "object" || data === null) {
    return null;
  }
  return {
    show_protection_actions:
      "show_protection_actions" in data &&
      data.show_protection_actions === true,
    dragging_protection:
      "dragging_protection" in data && data.dragging_protection === true,
    has_dragged_protection:
      "has_dragged_protection" in data && data.has_dragged_protection === true,
  };
}

/** The TP/SL being placed from a position line: its leg and whether it waits for the account. */
export type ProtectionPreviewState = {
  order_type: "stop_market" | "take_profit_market";
  awaiting_response: boolean;
};

/** The TP/SL preview of position `positionId`; `null` when there is none. */
export function protectionPreviewState(
  chart: Chart,
  positionId: string
): ProtectionPreviewState | null {
  const data = chart.getOverlays({
    id: getProtectionPreviewOverlayId(positionId),
  })[0]?.extendData;
  if (typeof data !== "object" || data === null || !("order_type" in data)) {
    return null;
  }
  const orderType = data.order_type;
  if (orderType !== "stop_market" && orderType !== "take_profit_market") {
    return null;
  }
  return {
    order_type: orderType,
    awaiting_response:
      "awaiting_response" in data && data.awaiting_response === true,
  };
}

function getProtectionLeg(position: TradePositionOverlayData, price: number) {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    price === position.reference_price
  ) {
    return undefined;
  }
  const isLong = position.position_side === "long";
  const isTakeProfit = isLong
    ? price > position.reference_price
    : price < position.reference_price;
  return isTakeProfit ? "take_profit" : "stop_loss";
}

function removeProtectionPreview(
  chart: Pick<Chart, "removeOverlay">,
  positionId: string
) {
  chart.removeOverlay({ id: getProtectionPreviewOverlayId(positionId) });
}

/**
 * Esc during a TP/SL drag from a position line: its TP/SL preview goes, and the position line
 * `chart` is dragging goes back to its entry and no longer follows the press. klinecharts ends
 * a press only on its release, so the line stays locked until then, and the release places no
 * TP/SL and unlocks it (`endDiscardedMove`). Returns whether a TP/SL was being dragged.
 */
export function discardProtectionDrag(
  chart: TradeLineDragChart & Pick<Chart, "removeOverlay">
): boolean {
  for (const { id, extendData: position } of chart.getOverlays({
    name: "tradePosition",
  })) {
    if (
      typeof position !== "object" ||
      position === null ||
      !("dragging_protection" in position) ||
      position.dragging_protection !== true ||
      !("position_id" in position) ||
      typeof position.position_id !== "string" ||
      !("entry_price" in position) ||
      typeof position.entry_price !== "number" ||
      !("entry_timestamp" in position) ||
      typeof position.entry_timestamp !== "number"
    ) {
      continue;
    }
    removeProtectionPreview(chart, position.position_id);
    const discarded: Pick<
      TradePositionOverlayData,
      "dragging_protection" | "has_dragged_protection" | "move_discarded"
    > = {
      dragging_protection: false,
      has_dragged_protection: false,
      move_discarded: true,
    };
    chart.overrideOverlay({
      id,
      lock: true,
      points: [
        { timestamp: position.entry_timestamp, value: position.entry_price },
      ],
      extendData: discarded,
    });
    return true;
  }
  return false;
}

function updateProtectionPreview(
  chart: Chart,
  position: TradePositionOverlayData,
  price: number
) {
  const leg = getProtectionLeg(position, price);
  if (
    !leg ||
    (leg === "stop_loss"
      ? !position.can_set_stop_loss
      : !position.can_set_take_profit)
  ) {
    removeProtectionPreview(chart, position.position_id);
    return;
  }

  const isLong = position.position_side === PositionDirection.LONG;
  const quantity = Math.abs(position.quantity);
  const id = getProtectionPreviewOverlayId(position.position_id);
  const extendData: ProtectionPreviewOrder = {
    external_order_id: id,
    chart_overlay_key: id,
    client_order_id: null,
    symbol_key: position.symbol_key,
    side: isLong ? OrderSide.SELL : OrderSide.BUY,
    position_side: position.position_side,
    order_type: leg === "stop_loss" ? "stop_market" : "take_profit_market",
    status: "pending_trigger",
    quantity,
    filled_quantity: 0,
    price: null,
    average_price: null,
    stop_price: price,
    commission: null,
    realized_profit: null,
    created_at: position.entry_timestamp,
    updated_at: position.entry_timestamp,
    display_price: price,
    close_pnl:
      (isLong ? price - position.entry_price : position.entry_price - price) *
      quantity,
    isActive: true,
    showInfo: false,
    canCancel: false,
    amendable: false,
    amending: false,
    amend_progress: 0,
    preview: true,
    position_id: position.position_id,
    pnl_label: orderPnlLabel(
      leg === "stop_loss" ? "stop_market" : "take_profit_market",
      position.labels ?? VALUE_LABELS,
      positionBasis(position)
    ),
    lines: position.lines ?? DEFAULT_TRADING_LINES,
  };
  const points = [{ timestamp: position.entry_timestamp, value: price }];

  if (chart.getOverlays({ id }).length) {
    chart.overrideOverlay({ id, points, extendData });
  } else {
    chart.createOverlay({
      name: "tradeOrder",
      id,
      groupId: TRADING_OVERLAY_GROUPS.positions,
      points,
      lock: true,
      extendData,
    });
  }
}

/**
 * A position line in a pane, with its label at its own place on its line (`positionLine`),
 * before the line labels of the draw are placed (`placeLineLabel`).
 */
type PositionLine = {
  /** The line's pixel row: its entry price's. */
  y: number;
  text: string;
  color: string;
  /**
   * The left edge of the TP/SL button with the label at its Label alignment place
   * (`tradingLineLayout`): a preview or backtest run position's button.
   */
  actionX: number;
  /** The TP/SL button's width. */
  actionWidth: number;
  /** The left edge of the label at its own place. */
  textX: number;
  /** The label's box at its own place; `null` when it is not drawn. */
  label: StackedLineLabel | null;
};

/**
 * The position line of the `tradePosition` overlay `overlay` in `pane`, from its data alone, so
 * every draw of the pane gives it the same way (`placeLineLabel`): `null` for a preview ("SIM")
 * position whose entry price is outside the visible price range (it draws nothing). Its label is
 * at its Label alignment place (`tradingLineLayout`). A live position's P&L text changes width
 * with the price ticks, so its label keeps the room of its widest text there
 * (`tradingLabelAnchor`, `StackedLineLabel.anchor`). A preview position's label lies whole in
 * the pane: on a narrow pane it moves left until it ends at the price axis; one wider than the
 * pane is not drawn (`label` null). A backtest run's open position label keeps its own rule
 * (`StackedLineLabel.movesOffLine`).
 */
function positionLine(
  chart: Chart,
  overlay: Pick<Overlay<TradePositionOverlayData>, "extendData">,
  pane: LineLabelPane
): PositionLine | null {
  const position = overlay.extendData;
  const y = pane.toPixel(position.entry_price);
  if (previewOutOfView(position.preview, y, pane.height)) {
    return null;
  }
  const isShort = position.position_side === "short";
  const chartPrice = positionPnlPrice(chart, position.run_position === true);
  const pnl =
    !position.preview &&
    chartPrice != null &&
    Number.isFinite(chartPrice) &&
    chartPrice > 0 &&
    Number.isFinite(position.entry_price) &&
    position.entry_price > 0 &&
    Number.isFinite(position.quantity)
      ? (isShort
          ? position.entry_price - chartPrice
          : chartPrice - position.entry_price) * Math.abs(position.quantity)
      : null;
  const color = position.preview
    ? "#0e7490"
    : pnl == null
      ? isShort
        ? "#7f1d1d"
        : "#14532d"
      : pnl >= 0
        ? "#14532d"
        : "#7f1d1d";
  const parts = position.preview
    ? [
        "SIM",
        position.position_side.toUpperCase(),
        `${formatBigNumber(position.quantity, "")} qty`,
        `notional ${formatBigNumber(position.preview_amount ?? position.quantity * position.entry_price, "")}`,
      ]
    : [
        position.position_side.toUpperCase(),
        formatBigNumber(position.quantity, ""),
      ];
  if (pnl !== null && chartPrice != null) {
    const pnlText = positionPnlText(
      position.labels ?? VALUE_LABELS,
      chartPrice,
      positionBasis(position),
      position.quantity
    );
    if (pnlText !== null) parts.push(pnlText);
  }
  const text = parts.filter(Boolean).join(" | ");
  const labelWidth = tradingLabelWidth(chart, text);
  const labelHeight = tradingLabelHeight(chart);
  const actionWidth = tradingLabelWidth(chart, PROTECTION_ACTION_TEXT);
  const lines = position.lines ?? DEFAULT_TRADING_LINES;
  const layout = tradingLineLayout(pane.width, labelWidth, lines, actionWidth);
  const shift = position.preview
    ? previewLabelShift(layout.labelX, layout.labelX + labelWidth, pane.width)
    : 0;
  const textX = layout.labelX + (shift ?? 0);
  const live = position.preview !== true && position.run_position !== true;
  return {
    y,
    text,
    color,
    actionX: layout.actionX,
    actionWidth,
    textX,
    label:
      shift === null
        ? null
        : {
            row: tradingRowBox(textX, textX + labelWidth, y, labelHeight),
            height: pane.height,
            width: pane.width,
            preview: position.preview === true,
            movesOffLine: position.run_position === true,
            kind: "position",
            ...(live
              ? { anchor: tradingLabelAnchor(pane.width, lines.alignment) }
              : {}),
          },
  };
}

registerOverlay<TradePositionOverlayData>({
  name: "tradePosition",
  totalStep: 2,
  lock: false,
  zLevel: 50,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,

  onMouseEnter: ({ overlay }) => {
    overlay.extendData.show_protection_actions = true;
    return true;
  },
  onMouseLeave: ({ overlay }) => {
    if (!overlay.extendData.dragging_protection) {
      overlay.extendData.show_protection_actions = false;
    }
    return true;
  },
  onRemoved: ({ chart, overlay }) => {
    setTradingRow(chart, overlay, null);
    dropLineLabel(chart, `${POSITION_LABEL}:${overlay.id}`);
  },
  onPressedMoveStart: (press) => {
    if (holdLineUnderQuickAddButton(press) || holdLineUnderOrderLabel(press)) {
      return true;
    }
    const { overlay, figure } = press;
    if (
      isProtectionDragHandle(figure) &&
      (overlay.extendData.can_set_stop_loss ||
        overlay.extendData.can_set_take_profit)
    ) {
      overlay.extendData.dragging_protection = true;
      overlay.extendData.has_dragged_protection = false;
    }
    return true;
  },
  onPressedMoving: ({ overlay, chart }) => {
    if (
      overlay.extendData.dragging_protection &&
      overlay.points[0]?.value !== overlay.extendData.entry_price
    ) {
      overlay.extendData.has_dragged_protection = true;
    }
    const price = overlay.points[0]?.value;
    if (
      overlay.extendData.dragging_protection &&
      overlay.extendData.has_dragged_protection &&
      typeof price === "number"
    ) {
      updateProtectionPreview(chart, overlay.extendData, price);
    }
    return true;
  },
  onPressedMoveEnd: ({ overlay, chart }) => {
    if (
      releaseLineUnderQuickAddButton(chart, overlay) ||
      releaseLineUnderOrderLabel(chart, overlay)
    ) {
      return true;
    }
    if (endDiscardedMove(chart, overlay)) {
      return true;
    }
    const position = overlay.extendData;
    const newPrice = overlay.points[0]?.value;
    const leg =
      position.dragging_protection &&
      position.has_dragged_protection &&
      typeof newPrice === "number"
        ? getProtectionLeg(position, newPrice)
        : undefined;
    let pendingPrice: number | undefined;
    if (
      leg &&
      (leg === "stop_loss"
        ? position.can_set_stop_loss
        : position.can_set_take_profit) &&
      typeof newPrice === "number" &&
      Number.isFinite(newPrice) &&
      newPrice > 0
    ) {
      window.dispatchEvent(
        new CustomEvent("trading-position-protection-place", {
          detail: {
            positionId: position.position_id,
            symbolKey: position.symbol_key,
            leg,
            newPrice,
            onPending: (price: number) => {
              pendingPrice = price;
            },
          },
        })
      );
    }

    position.dragging_protection = false;
    position.has_dragged_protection = false;
    position.show_protection_actions = true;
    const previewId = getProtectionPreviewOverlayId(position.position_id);
    const hasPreview = chart.getOverlays({ id: previewId }).length > 0;
    if (pendingPrice != null && leg && hasPreview) {
      const isLong = position.position_side === PositionDirection.LONG;
      // klinecharts merges `extendData` into the preview's own: the rest is kept.
      chart.overrideOverlay({
        id: previewId,
        points: [{ timestamp: position.entry_timestamp, value: pendingPrice }],
        extendData: {
          display_price: pendingPrice,
          stop_price: pendingPrice,
          close_pnl:
            (isLong
              ? pendingPrice - position.entry_price
              : position.entry_price - pendingPrice) *
            Math.abs(position.quantity),
          amendable: false,
          amending: true,
          amend_progress: 0,
          awaiting_response: true,
        },
      });
    } else {
      removeProtectionPreview(chart, position.position_id);
    }
    chart.overrideOverlay({
      id: overlay.id,
      points: [
        { timestamp: position.entry_timestamp, value: position.entry_price },
      ],
      extendData: { ...position },
    });
    return true;
  },

  createPointFigures: ({ coordinates, bounding, overlay, yAxis, chart }) => {
    if (coordinates[0] === undefined) return [];

    const position = overlay.extendData;
    const pane = lineLabelPane(bounding, yAxis);
    const line = positionLine(chart, overlay, pane);
    // The label stays on its line, placed with the other line labels (`placeLineLabel`): where
    // another label or the legend takes its own place, it moves sideways along its line, and
    // with no room on its line only its line is drawn (`labelY` null); a backtest run's open
    // position label moves off its line there instead. It is drawn only whole inside the pane:
    // near the pane's top or bottom edge it lies up to half its row off the line, and while its
    // line is outside the pane it is not drawn. A preview position's label on a narrow pane
    // moves left until it ends at the price axis; one wider than the pane, or without a place
    // near its line, is not drawn either.
    const lineLabelKey = `${POSITION_LABEL}:${overlay.id}`;
    const placed = placeLineLabel(chart, lineLabelKey, {
      pane,
      label: line?.label ?? null,
      source: (at) => positionLine(chart, overlay, at)?.label ?? null,
    });
    // A preview ("SIM") position whose entry price is outside the visible price range draws
    // nothing, so no label of it shows and the other labels no longer keep clear of it.
    if (line === null) {
      setTradingRow(chart, overlay, null);
      return [];
    }
    const { color } = line;
    const entryY = line.y;
    const labelHeight = tradingLabelHeight(chart);
    const offset = placed?.shift ?? 0;
    const labelX = line.textX + offset;
    const labelY = placed?.y ?? null;
    // The TP/SL button shows on the line while the pointer is on it. A live position's button
    // sits beside the room its label takes where the label is drawn (the room of its widest P&L
    // text), as its Label alignment puts it, in the room the line labels leave there
    // (`tradingActionPlaces`, `placeLineButton`): it never covers a label nor costs one its
    // place, and it keeps its side while it has room there, so a price tick does not move it,
    // except a tick whose P&L text is wider than any before: the room widens once, and the
    // button moves with it, changes side or hides.
    // Without room, or while the label has no room on its line, it is not drawn. A preview or
    // backtest run position's button sits beside its label's own place (`tradingLineLayout`).
    let actionX: number | null = null;
    if (position.show_protection_actions && showsProtectionAction(position)) {
      if (position.preview === true || position.run_position === true) {
        actionX = line.actionX + offset;
      } else if (placed !== null) {
        const spots = tradingActionPlaces(
          pane.width,
          placed.box.left,
          placed.box.right - placed.box.left,
          (position.lines ?? DEFAULT_TRADING_LINES).alignment,
          line.actionWidth
        ).map(({ side, x }) => ({
          name: side,
          box: tradingRowBox(x, x + line.actionWidth, entryY, labelHeight),
        }));
        actionX =
          placeLineButton(chart, lineLabelKey, { width: pane.width, spots })
            ?.box.left ?? null;
      }
    }
    // No line is drawn through another line's label (`drawnLineParts`).
    const lineParts = drawnLineParts(chart, lineLabelKey, {
      y: entryY,
      left: 0,
      right: pane.width,
    });
    const rowY = labelY ?? entryY;
    // The navigation buttons keep clear of the line's row, across the pane, as tall as its
    // label and TP/SL button, down to its label's row.
    setTradingRow(
      chart,
      overlay,
      tradingRowBox(
        0,
        bounding.width,
        (entryY + rowY) / 2,
        labelHeight + Math.abs(rowY - entryY)
      )
    );
    const pendingProgress = Math.max(
      0,
      Math.min(1, position.pending_progress ?? 0)
    );
    const pendingLines = [
      {
        price: position.pending_stop_loss_price,
        color: "#ef4444",
      },
      {
        price: position.pending_take_profit_price,
        color: "#22c55e",
      },
    ].filter(
      (line): line is { price: number; color: string } =>
        typeof line.price === "number" &&
        Number.isFinite(line.price) &&
        line.price > 0
    );
    const pendingFigures = pendingLines.flatMap(({ price, color }) => {
      if (!yAxis) return [];
      const pendingY = yAxis.convertToPixel(price);
      const lineStartX = bounding.width * 0.2;
      const lineWidth = Math.max(0, bounding.width - lineStartX);
      const sweepWidth = Math.min(60, lineWidth);
      const sweepStartX =
        lineStartX + Math.max(0, lineWidth - sweepWidth) * pendingProgress;
      const sweepAlpha = [0.08, 0.16, 0.28, 0.42, 0.6, 0.42, 0.28, 0.16, 0.08];
      const segmentWidth = sweepWidth / sweepAlpha.length;
      return [
        {
          type: "line" as const,
          zLevel: 51,
          ignoreEvent: true,
          styles: { color, style: "dashed", dashedValue: [5, 3], size: 2 },
          attrs: {
            coordinates: [
              { x: 0, y: pendingY },
              { x: bounding.width, y: pendingY },
            ],
          },
        },
        ...sweepAlpha.map((alpha, index) => ({
          type: "line" as const,
          zLevel: 52,
          ignoreEvent: true,
          styles: { color, size: 2 + alpha * 4 },
          attrs: {
            coordinates: [
              { x: sweepStartX + segmentWidth * index, y: pendingY },
              {
                x: sweepStartX + segmentWidth * (index + 1),
                y: pendingY,
              },
            ],
          },
        })),
      ];
    });
    const protectionActions =
      actionX === null
        ? []
        : [
            {
              type: "text",
              zLevel: 52,
              ignoreEvent: false,
              styles: {
                backgroundColor: "#334155",
                color: "#ffffff",
                size: 12,
              },
              attrs: {
                x: actionX,
                y: entryY,
                text: PROTECTION_ACTION_TEXT,
                baseline: "center",
                role: "protection-tp-sl",
              },
            },
          ];

    return [
      lineParts.length > 0 && {
        type: "line",
        zLevel: 50,
        styles: { color, style: "dashed", dashedValue: [3, 3], size: 2 },
        attrs: lineParts.map((part) => ({
          role: "protection-line",
          coordinates: [
            { x: part.left, y: entryY },
            { x: part.right, y: entryY },
          ],
        })),
      },
      labelY !== null && {
        type: "text",
        zLevel: 50,
        ignoreEvent: true,
        styles: { backgroundColor: color },
        attrs: {
          x: labelX,
          y: labelY,
          text: line.text,
          baseline: "center",
        },
      },
      ...pendingFigures,
      ...protectionActions,
    ].filter(isTruthy);
  },
});
