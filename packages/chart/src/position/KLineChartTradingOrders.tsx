import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart, OverlayCreate } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { useDisplayItem } from "../display/displayItemsContext";
import { useSymbolKeyFromAll } from "../hooks/api/symbolHooks";
import { useEscapeDiscardsDrag } from "../hooks/ui/useEscapeDiscardsDrag";
import {
  discardTradeOrderMove,
  type TradeOrderOverlayData,
} from "../overlays/tradeOrder";
import { OrderSide, PositionDirection } from "../types/client/direction";
import type { KLineChartNotice } from "../types/client/notice";
import type {
  PositionOrderStatus,
  PositionOrderType,
} from "../types/client/order";
import type { TradeOrder, TradePosition } from "../types/client/trade";
import type { TradeOrderFill } from "../utils/tradeOrderFill";
import { KLineChartTradingOrderHistory } from "./KLineChartTradingOrderHistory";
import {
  labelUnitDisabledOptions,
  orderPnlLabel,
  tradingLabelOptions,
  tradingLineOptions,
  tradingParts,
  type PnlBasis,
} from "./tradingLabels";

type TradeOrderWithOverlayConfig = TradeOrder & {
  position_id?: string | null;
  trigger_price_source?: string | null;
  trigger_order_id?: string | null;
  trigger_algo_order_id?: string | null;
};

/**
 * An order the app is placing, from its request until the app drops it: its line shows at the
 * requested price (`price`, else `stop_price`) with the busy look of a moved line.
 */
export type KLineChartTradingOrderPlacement = {
  /** Unique while the placement is pending. */
  id: string;
  symbol_key: string;
  side: OrderSide;
  position_side: PositionDirection | null;
  order_type: PositionOrderType;
  quantity: number;
  /** The limit price; `null` for an order without one. */
  price: number | null;
  /** The trigger price; `null` for an order without one. */
  stop_price: number | null;
  /** When the request was sent, ms. */
  created_at: number;
};

type Props = {
  orders: TradeOrderWithOverlayConfig[];
  history: TradeOrderFill[];
  positions: TradePosition[];
  canAmendOrders?: boolean;
  canAmendPositionProtection?: boolean;
  canAmendTriggerOrders?: boolean;
  pendingAmendments?: Record<string, number>;
  /** Orders being placed: each one is a busy line until the app drops it. */
  pendingPlacements?: readonly KLineChartTradingOrderPlacement[];
  /**
   * Orders being removed, by line key (`chart_overlay_key`, else `external_order_id`): each
   * line is busy and has no cancel button until the app drops its key.
   */
  pendingCancellations?: readonly string[];
  /**
   * Messages for the app's own notifications: too many filled orders in view to draw. Without
   * it the chart stays silent.
   */
  onNotice?: (notice: KLineChartNotice) => void;
};

const EMPTY_PENDING_AMENDMENTS: Record<string, number> = {};
const NO_ORDERS: TradeOrderWithOverlayConfig[] = [];
const NO_FILLS: TradeOrderFill[] = [];
const NO_PLACEMENTS: readonly KLineChartTradingOrderPlacement[] = [];
const NO_CANCELLATIONS: readonly string[] = [];

const ACTIVE_ORDER_STATUSES: readonly PositionOrderStatus[] = [
  "new",
  "partially_filled",
  "pending_trigger",
];
const PNL_ORDER_TYPES = new Set([
  "limit",
  "stop_market",
  "stop_limit",
  "take_profit",
  "take_profit_market",
]);

/** What an order closes when it fills: the estimated PnL and the position it is measured on. */
type ClosePnl = { value: number; basis: PnlBasis };

function estimateClosePnl(
  order: TradeOrder,
  positions: TradePosition[],
  targetPrice: number,
  symbolKey: string
): ClosePnl | null {
  if (!PNL_ORDER_TYPES.has(order.order_type)) return null;

  const candidates = positions.flatMap((position) => {
    if (
      position.symbol_key !== symbolKey ||
      position.entry_price <= 0 ||
      position.quantity === 0
    ) {
      return [];
    }

    const direction =
      position.position_side === PositionDirection.BOTH
        ? position.quantity > 0
          ? PositionDirection.LONG
          : PositionDirection.SHORT
        : position.position_side;
    const closesDirection =
      (direction === PositionDirection.LONG && order.side === OrderSide.SELL) ||
      (direction === PositionDirection.SHORT && order.side === OrderSide.BUY);
    const matchesOrderPositionSide =
      order.position_side == null ||
      order.position_side === PositionDirection.BOTH ||
      order.position_side === direction;

    return closesDirection && matchesOrderPositionSide
      ? [
          {
            direction,
            quantity: Math.abs(position.quantity),
            entryPrice: position.entry_price,
          },
        ]
      : [];
  });

  const availableQuantity = candidates.reduce(
    (total, position) => total + position.quantity,
    0
  );
  const remainingOrderQuantity = Math.max(
    order.quantity - order.filled_quantity,
    0
  );
  const closeQuantity = Math.min(availableQuantity, remainingOrderQuantity);
  const first = candidates[0];
  if (closeQuantity <= 0 || availableQuantity <= 0 || first === undefined) {
    return null;
  }

  const value = candidates.reduce((pnl, position) => {
    const allocatedQuantity =
      (closeQuantity * position.quantity) / availableQuantity;
    return (
      pnl +
      (position.direction === PositionDirection.LONG
        ? targetPrice - position.entryPrice
        : position.entryPrice - targetPrice) *
        allocatedQuantity
    );
  }, 0);
  // The order closes one side: its positions' average entry price, by quantity.
  const entryPrice =
    candidates.reduce(
      (total, position) => total + position.entryPrice * position.quantity,
      0
    ) / availableQuantity;
  return {
    value,
    basis: {
      side:
        first.direction === PositionDirection.SHORT
          ? PositionDirection.SHORT
          : PositionDirection.LONG,
      entryPrice,
    },
  };
}

/** Whether the open order line `id` is being dragged (its amendment not sent yet). */
function isDraggedOrder(chart: Chart, id: string): boolean {
  const data = chart.getOverlays({ id })[0]?.extendData;
  return (
    typeof data === "object" &&
    data !== null &&
    "dragging" in data &&
    data.dragging === true
  );
}

/** The order an order line is drawn from while `placement` is being placed. */
function placementOrder(
  placement: KLineChartTradingOrderPlacement
): TradeOrder {
  return {
    external_order_id: placement.id,
    client_order_id: null,
    symbol_key: placement.symbol_key,
    side: placement.side,
    position_side: placement.position_side,
    order_type: placement.order_type,
    status: "new",
    quantity: placement.quantity,
    filled_quantity: 0,
    price: placement.price,
    average_price: null,
    stop_price: placement.stop_price,
    commission: null,
    realized_profit: null,
    created_at: placement.created_at,
    updated_at: placement.created_at,
  };
}

/**
 * The live account's orders on the chart's symbol: each working order as a line at its price
 * (Display "Open orders"), with its estimated PnL in the TP/SL display unit for a TP/SL, its
 * label placed by "Extend lines left" and "Label alignment"; each filled order as a marker
 * (Display "Historical orders") whose info label follows "Execution labels". A line being
 * placed, moved or removed has the busy look: gray, with a progress sweep, no drag and no
 * cancel button. Esc during a line's drag puts the line back at its price and sends no
 * amendment. Nothing is drawn while Hide options "Hide positions and orders" is on.
 */
export function KLineChartTradingOrders({
  orders,
  history,
  positions,
  canAmendOrders = false,
  canAmendPositionProtection = false,
  canAmendTriggerOrders = false,
  pendingAmendments = EMPTY_PENDING_AMENDMENTS,
  pendingPlacements = NO_PLACEMENTS,
  pendingCancellations = NO_CANCELLATIONS,
  onNotice,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const tickSize = useSymbolKeyFromAll(symbolKey)?.price_tick_size ?? null;
  const parts = tradingParts(settings);
  const { tpSlLabel, positionPnl, extendLinesLeft, lineAlignment } =
    settings.display;
  const activeOverlayIds = useRef<Set<string>>(new Set());
  const [amendProgress, setAmendProgress] = useState(0);

  useDisplayItem("open_orders");
  useDisplayItem("historical_orders");
  useDisplayItem("tp_sl", null, labelUnitDisabledOptions(tickSize));
  useDisplayItem("execution_labels");
  useDisplayItem("extend_lines_left");
  useDisplayItem("label_alignment");
  // Esc during a line's drag puts it back and sends no amendment.
  useEscapeDiscardsDrag(discardTradeOrderMove);

  const labels = useMemo(
    () => tradingLabelOptions({ tpSlLabel, positionPnl }, tickSize),
    [tpSlLabel, positionPnl, tickSize]
  );
  const lines = useMemo(
    () => tradingLineOptions({ extendLinesLeft, lineAlignment }),
    [extendLinesLeft, lineAlignment]
  );
  const shownOrders = parts.openOrders ? orders : NO_ORDERS;
  const shownPlacements = parts.openOrders ? pendingPlacements : NO_PLACEMENTS;
  const hasBusyOrders =
    Object.keys(pendingAmendments).length > 0 ||
    shownPlacements.length > 0 ||
    pendingCancellations.length > 0;

  useEffect(() => {
    if (
      !hasBusyOrders ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setAmendProgress((progress) => (progress + 0.04) % 1);
    }, 48);
    return () => window.clearInterval(timer);
  }, [hasBusyOrders]);

  useEffect(() => {
    if (!chart) return;

    const removeSet = new Set(activeOverlayIds.current);
    /** Draws `order`'s line `id` at `price`; a busy line can be neither moved nor cancelled. */
    const drawOrderLine = (
      id: string,
      order: TradeOrderWithOverlayConfig,
      price: number,
      busy: boolean,
      amendable: boolean
    ) => {
      const points: OverlayCreate["points"] = [
        {
          timestamp: order.updated_at || order.created_at,
          value: price,
        },
      ];
      const closePnl = estimateClosePnl(order, positions, price, symbolKey);
      const extendData: TradeOrderOverlayData = {
        ...order,
        display_price: price,
        close_pnl: closePnl?.value ?? null,
        amending: busy,
        amend_progress: amendProgress,
        amendable: !busy && amendable,
        isActive: true,
        dragging: false,
        showInfo: false,
        canCancel: !busy,
        pnl_label: orderPnlLabel(
          order.order_type,
          labels,
          closePnl?.basis ?? null
        ),
        lines,
      };

      if (chart.getOverlays({ id }).length > 0) {
        chart.overrideOverlay({ id, points, extendData });
      } else {
        chart.createOverlay({
          name: "tradeOrder",
          id,
          groupId: TRADING_OVERLAY_GROUPS.openOrders,
          points,
          lock: false,
          extendData,
        });
      }

      activeOverlayIds.current.add(id);
      removeSet.delete(id);
    };

    shownOrders.forEach((order) => {
      const positionPendingKey = order.position_id
        ? `position-protection:${order.position_id}:${order.order_type}`
        : undefined;
      const pendingKey = order.chart_overlay_key ?? order.external_order_id;
      const hasPendingAmendment =
        Object.prototype.hasOwnProperty.call(pendingAmendments, pendingKey) ||
        (positionPendingKey != null &&
          Object.prototype.hasOwnProperty.call(
            pendingAmendments,
            positionPendingKey
          ));
      const isProtectionOrder =
        order.order_type === "stop_market" ||
        order.order_type === "take_profit_market";
      const canAmendProtection =
        isProtectionOrder &&
        order.position_id != null &&
        (order.trigger_algo_order_id
          ? canAmendTriggerOrders
          : canAmendPositionProtection);
      const price =
        pendingAmendments[pendingKey] ??
        (positionPendingKey
          ? pendingAmendments[positionPendingKey]
          : undefined) ??
        order.price ??
        order.stop_price;
      if (
        order.symbol_key !== symbolKey ||
        !ACTIVE_ORDER_STATUSES.includes(order.status) ||
        order.quantity <= 0 ||
        price == null ||
        price <= 0
      ) {
        return;
      }

      const id = `trade_order_${pendingKey}`;
      if (isDraggedOrder(chart, id)) {
        activeOverlayIds.current.add(id);
        removeSet.delete(id);
        return;
      }
      drawOrderLine(
        id,
        order,
        price,
        hasPendingAmendment || pendingCancellations.includes(pendingKey),
        (canAmendOrders &&
          order.order_type === "limit" &&
          !order.trigger_order_id &&
          !order.trigger_algo_order_id) ||
          canAmendProtection
      );
    });

    shownPlacements.forEach((placement) => {
      const price = placement.price ?? placement.stop_price;
      if (
        placement.symbol_key !== symbolKey ||
        placement.quantity <= 0 ||
        price == null ||
        price <= 0
      ) {
        return;
      }
      drawOrderLine(
        `trade_order_placing_${placement.id}`,
        placementOrder(placement),
        price,
        true,
        false
      );
    });

    removeSet.forEach((id) => {
      chart.removeOverlay({ id });
      activeOverlayIds.current.delete(id);
    });
  }, [
    amendProgress,
    canAmendOrders,
    canAmendPositionProtection,
    canAmendTriggerOrders,
    chart,
    labels,
    lines,
    shownOrders,
    shownPlacements,
    pendingAmendments,
    pendingCancellations,
    positions,
    symbolKey,
  ]);

  useEffect(
    () => () => {
      if (!chart) return;
      activeOverlayIds.current.forEach((id) => chart.removeOverlay({ id }));
      activeOverlayIds.current.clear();
    },
    [chart]
  );

  return (
    <KLineChartTradingOrderHistory
      orders={parts.orderHistory ? history : NO_FILLS}
      executionLabels={settings.display.executionLabels}
      onNotice={onNotice}
    />
  );
}
