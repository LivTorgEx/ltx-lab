import { useEffect, useRef } from "react";
import type { OverlayCreate } from "klinecharts";

import { useBotPositions } from "../hooks/api/botPositionHooks";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";

type Props = {
  botId: number;
  symbolKey?: string;
};

/**
 * A bot's finished positions: each as a span from its first to its last fill, with its fills.
 * Mounted while Display "Historical positions" is on (and the trading layers are not hidden).
 */
export function KLineChartFinishedPositions({ botId, symbolKey }: Props) {
  const chart = useChart();
  const { timeframe } = useChartSettings();
  const { data: positions } = useBotPositions({
    bot_id: botId,
    symbol_key: symbolKey,
    status: ["completed"],
    order_status: ["filled"],
  });
  const existingKeys = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!chart) {
      return;
    }

    const removeSet = new Set(existingKeys.current);
    positions?.data?.forEach((position) => {
      const posId = `position_${position.id}`;
      const firstOrder = position.orders[0];
      if (firstOrder?.update_at === undefined) {
        return;
      }
      const lastOrder =
        position.orders[position.orders.length - 1] ?? firstOrder;
      if (lastOrder.update_at === undefined) {
        return;
      }
      const points: OverlayCreate["points"] = [
        {
          timestamp: firstOrder.update_at,
          value: firstOrder.price || lastOrder.stop_price,
        },
        {
          timestamp: lastOrder.update_at,
          value: lastOrder.price || lastOrder.stop_price,
        },
      ];
      const posExtendData = {
        side: position.side,
        pnl: position.total_profit - position.fee,
      };
      if (chart.getOverlays({ id: posId }).length) {
        chart.overrideOverlay({ id: posId, points, extendData: posExtendData });
      } else {
        chart.createOverlay({
          name: "positionFilled",
          id: posId,
          groupId: TRADING_OVERLAY_GROUPS.positionHistory,
          points,
          extendData: posExtendData,
        });
      }

      existingKeys.current.add(posId);
      removeSet.delete(posId);

      position.orders.forEach((order) => {
        const timestamp = order.update_at;
        if (timestamp === undefined) {
          return;
        }
        const points: OverlayCreate["points"] = [
          {
            timestamp,
            value: order.price || order.stop_price,
          },
        ];
        const id = `order_${order.id}`;
        if (!chart.getOverlays({ id }).length) {
          chart.createOverlay({
            name: "orderFilled",
            id,
            groupId: TRADING_OVERLAY_GROUPS.positionHistory,
            points,
            extendData: { ...order, timestamp, timeframe },
          });
        }
        existingKeys.current.add(id);
        removeSet.delete(id);
      });
    });

    removeSet.forEach((id) => {
      chart.removeOverlay({ id });
      existingKeys.current.delete(id);
    });
  }, [positions, chart, timeframe]);

  useEffect(() => {
    if (!chart) {
      return;
    }

    return () => {
      existingKeys.current.forEach((id) => {
        chart.removeOverlay({ id });
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
      existingKeys.current.clear();
    };
  }, [chart, timeframe]);

  return null;
}
