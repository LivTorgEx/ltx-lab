import { useEffect, useMemo, useRef } from "react";
import type { OverlayCreate } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { useDisplayItem } from "../display/displayItemsContext";
import type { PositionDirection, OrderSide } from "../types/client/direction";
import type { TradeOrderOverlayData } from "../overlays/tradeOrder";
import type { TradePositionOverlayData } from "../overlays/tradePosition";
import { tradingLineOptions, tradingParts } from "./tradingLabels";

export type KLineChartTradingPreviewPosition = {
  id: string;
  symbol_key: string;
  position_side: PositionDirection;
  quantity: number;
  entry_price: number;
  amount: number;
};

export type KLineChartTradingPreviewOrder = {
  id: string;
  symbol_key: string;
  side: OrderSide;
  position_side: PositionDirection;
  quantity: number;
  price: number;
};

type Props = {
  positions: KLineChartTradingPreviewPosition[];
  orders: KLineChartTradingPreviewOrder[];
};

const NO_POSITIONS: KLineChartTradingPreviewPosition[] = [];
const NO_ORDERS: KLineChartTradingPreviewOrder[] = [];

/**
 * A signal preview: the positions and orders a signal would open, drawn as simulated position
 * and order lines under Display "Cost of positions" and "Open orders", their labels placed by
 * "Extend lines left" and "Label alignment". Nothing is drawn while Hide options "Hide
 * positions and orders" is on.
 */
export function KLineChartTradingPreview({ positions, orders }: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const overlayIds = useRef<Set<string>>(new Set());
  const parts = tradingParts(settings);
  const { extendLinesLeft, lineAlignment } = settings.display;

  useDisplayItem("positions");
  useDisplayItem("open_orders");
  useDisplayItem("extend_lines_left");
  useDisplayItem("label_alignment");

  const lines = useMemo(
    () => tradingLineOptions({ extendLinesLeft, lineAlignment }),
    [extendLinesLeft, lineAlignment]
  );
  const shownPositions = parts.positions ? positions : NO_POSITIONS;
  const shownOrders = parts.openOrders ? orders : NO_ORDERS;

  useEffect(() => {
    if (!chart) return;

    const removeSet = new Set(overlayIds.current);
    const candles = chart.getDataList();
    const timestamp = candles[candles.length - 1]?.timestamp ?? Date.now();

    shownPositions.forEach((position) => {
      if (
        position.symbol_key !== symbolKey ||
        !Number.isFinite(position.quantity) ||
        position.quantity <= 0 ||
        !Number.isFinite(position.entry_price) ||
        position.entry_price <= 0
      ) {
        return;
      }

      const id = `signal_preview_position_${position.id}`;
      const points: OverlayCreate["points"] = [
        { timestamp, value: position.entry_price },
      ];
      const extendData: TradePositionOverlayData = {
        position_side: position.position_side,
        quantity: position.quantity,
        entry_price: position.entry_price,
        reference_price: position.entry_price,
        entry_timestamp: timestamp,
        position_id: id,
        symbol_key: position.symbol_key,
        can_set_stop_loss: false,
        can_set_take_profit: false,
        can_show_protection_action: false,
        show_protection_actions: false,
        preview: true,
        preview_amount: position.amount,
        lines,
      };

      if (chart.getOverlays({ id }).length) {
        chart.overrideOverlay({ id, points, extendData });
      } else {
        chart.createOverlay({
          name: "tradePosition",
          id,
          groupId: TRADING_OVERLAY_GROUPS.positions,
          points,
          lock: true,
          extendData,
        });
      }
      overlayIds.current.add(id);
      removeSet.delete(id);
    });

    shownOrders.forEach((order) => {
      if (
        order.symbol_key !== symbolKey ||
        !Number.isFinite(order.price) ||
        order.price <= 0 ||
        !Number.isFinite(order.quantity) ||
        order.quantity <= 0
      ) {
        return;
      }

      const id = `signal_preview_order_${order.id}`;
      const points: OverlayCreate["points"] = [
        { timestamp, value: order.price },
      ];
      const extendData: TradeOrderOverlayData = {
        external_order_id: id,
        chart_overlay_key: id,
        client_order_id: null,
        symbol_key: order.symbol_key,
        side: order.side,
        position_side: order.position_side,
        order_type: "limit",
        status: "new",
        quantity: order.quantity,
        filled_quantity: 0,
        price: order.price,
        average_price: null,
        stop_price: null,
        commission: null,
        realized_profit: null,
        created_at: timestamp,
        updated_at: timestamp,
        display_price: order.price,
        close_pnl: null,
        isActive: true,
        showInfo: false,
        canCancel: false,
        amendable: false,
        amending: false,
        amend_progress: 0,
        preview: true,
        lines,
      };

      if (chart.getOverlays({ id }).length) {
        chart.overrideOverlay({ id, points, extendData });
      } else {
        chart.createOverlay({
          name: "tradeOrder",
          id,
          groupId: TRADING_OVERLAY_GROUPS.openOrders,
          points,
          lock: true,
          extendData,
        });
      }
      overlayIds.current.add(id);
      removeSet.delete(id);
    });

    removeSet.forEach((id) => {
      chart.removeOverlay({ id });
      overlayIds.current.delete(id);
    });
  }, [chart, lines, shownOrders, shownPositions, symbolKey]);

  useEffect(
    () => () => {
      if (!chart) return;
      overlayIds.current.forEach((id) => chart.removeOverlay({ id }));
      overlayIds.current.clear();
    },
    [chart]
  );

  return null;
}
