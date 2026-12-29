import { useEffect, useRef, useState, type RefObject } from "react";
import type { OverlayCreate } from "klinecharts";

import { useChart } from "../context/chart";
import { useSymbolKey } from "../context/symbolKey";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { useEscapeDiscardsDrag } from "../hooks/ui/useEscapeDiscardsDrag";
import {
  discardProtectionDrag,
  getProtectionPreviewOverlayId,
  protectionPreviewState,
  tradePositionPointerState,
  type TradePositionOverlayData,
} from "../overlays/tradePosition";
import { PositionDirection } from "../types/client/direction";
import type { TradePosition } from "../types/client/trade";
import {
  createFirstArrival,
  isFirstArrival,
  runArrivalOn,
  runLineZLevel,
  type RunArrivalCount,
} from "./overlayPool";
import type { TradingLabelOptions, TradingLineOptions } from "./tradingLabels";

/** An open position of the trade page: its protection state is the live account's. */
export type TradingPosition = TradePosition & {
  reference_price?: number;
  has_active_stop_loss?: boolean;
  has_active_take_profit?: boolean;
};
export type PendingAmendments = Record<string, number>;
type Props = {
  /** Positions to draw; the chart's symbol only. */
  positions: readonly TradingPosition[];
  canCreateProtection: boolean;
  supportedPositionSides: readonly string[] | undefined;
  pendingAmendments: PendingAmendments;
  /** Position P&L and TP/SL units of the labels. */
  labels: TradingLabelOptions;
  /** Label alignment of the lines. */
  lines: TradingLineOptions;
  /**
   * A run's count (`RunArrivalCount`), set while its run came with the chart: the lines of the
   * positions the layer gets first stack at it, as when the layer mounted with the chart, so
   * below the saved drawings, and the layer stores how many it drew there. Lines that come
   * later stack above every overlay there then, as without it.
   */
  arrivalCountRef?: RefObject<RunArrivalCount | null>;
  /**
   * The positions are a backtest run's open positions: their P&L is taken at the run's end, not
   * at the last loaded bar (`positionPnlPrice`). Default false: the live positions.
   */
  runPositions?: boolean;
};

/**
 * Open positions as `tradePosition` lines at their entry price (side, quantity and P&L at the
 * last price, or at the run's end for a run's positions), with the TP/SL handles of the live
 * account: the live trading positions and a backtest run's open positions draw through this one
 * renderer. Esc during a TP/SL drag from a line removes its preview and places no TP/SL.
 */
export function KLineChartTradingPositionLines({
  positions,
  canCreateProtection,
  supportedPositionSides,
  pendingAmendments,
  labels,
  lines,
  arrivalCountRef,
  runPositions = false,
}: Props) {
  const chart = useChart();
  const symbolKey = useSymbolKey();
  const positionOverlayIds = useRef<Set<string>>(new Set());
  /** The positions of the layer's first effect (`arrivalCountRef`). */
  const arrival = useRef(createFirstArrival<readonly TradingPosition[]>());
  const [pendingProgress, setPendingProgress] = useState(0);
  const hasPendingProtection = Object.keys(pendingAmendments).some((key) =>
    key.startsWith("position-protection:")
  );
  useEscapeDiscardsDrag(discardProtectionDrag);

  useEffect(() => {
    if (
      !hasPendingProtection ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setPendingProgress((progress) => (progress + 0.04) % 1);
    }, 48);
    return () => window.clearInterval(timer);
  }, [hasPendingProtection]);

  useEffect(() => {
    if (!chart) return;

    const taken = isFirstArrival(arrival.current, positions)
      ? runArrivalOn(arrivalCountRef?.current, chart)
      : null;
    /** The lines drawn so far in this run of the effect. */
    let drawn = 0;
    const removeSet = new Set(positionOverlayIds.current);
    const lastCandle = chart.getDataList();
    const fallbackTimestamp =
      lastCandle[lastCandle.length - 1]?.timestamp ?? Date.now();

    positions.forEach((position) => {
      if (
        position.symbol_key !== symbolKey ||
        position.quantity === 0 ||
        position.entry_price <= 0
      ) {
        return;
      }
      const index = drawn;
      drawn += 1;

      const id = `trade_position_${position.position_id}`;
      const points: OverlayCreate["points"] = [
        {
          timestamp: position.captured_at || fallbackTimestamp,
          value: position.entry_price,
        },
      ];
      const pointer = tradePositionPointerState(chart, id);
      if (pointer?.dragging_protection) {
        positionOverlayIds.current.add(id);
        removeSet.delete(id);
        return;
      }
      const previewId = getProtectionPreviewOverlayId(position.position_id);
      const protectionPreview = protectionPreviewState(
        chart,
        position.position_id
      );
      const previewOrderType = protectionPreview?.order_type;
      const previewPendingPrice =
        previewOrderType === "stop_market"
          ? pendingAmendments[
              `position-protection:${position.position_id}:stop_market`
            ]
          : previewOrderType === "take_profit_market"
            ? pendingAmendments[
                `position-protection:${position.position_id}:take_profit_market`
              ]
            : undefined;
      const hasMatchingActiveProtection =
        (previewOrderType === "stop_market" && position.has_active_stop_loss) ||
        (previewOrderType === "take_profit_market" &&
          position.has_active_take_profit);
      const keepProtectionPreview =
        protectionPreview?.awaiting_response === true &&
        previewPendingPrice != null &&
        !hasMatchingActiveProtection;
      const supportsPositionSide =
        !supportedPositionSides?.length ||
        supportedPositionSides.includes(position.position_side);
      const extendData: TradePositionOverlayData = {
        position_side:
          position.position_side === PositionDirection.BOTH
            ? position.quantity >= 0
              ? PositionDirection.LONG
              : PositionDirection.SHORT
            : position.position_side,
        quantity: Math.abs(position.quantity),
        entry_price: position.entry_price,
        reference_price: position.reference_price ?? position.entry_price,
        entry_timestamp: position.captured_at || fallbackTimestamp,
        position_id: position.position_id,
        symbol_key: position.symbol_key,
        pending_stop_loss_price: position.has_active_stop_loss
          ? undefined
          : keepProtectionPreview && previewOrderType === "stop_market"
            ? undefined
            : pendingAmendments[
                `position-protection:${position.position_id}:stop_market`
              ],
        pending_take_profit_price: position.has_active_take_profit
          ? undefined
          : keepProtectionPreview && previewOrderType === "take_profit_market"
            ? undefined
            : pendingAmendments[
                `position-protection:${position.position_id}:take_profit_market`
              ],
        pending_progress: pendingProgress,
        can_set_stop_loss:
          canCreateProtection &&
          supportsPositionSide &&
          !position.has_active_stop_loss &&
          pendingAmendments[
            `position-protection:${position.position_id}:stop_market`
          ] == null,
        can_set_take_profit:
          canCreateProtection &&
          supportsPositionSide &&
          !position.has_active_take_profit &&
          pendingAmendments[
            `position-protection:${position.position_id}:take_profit_market`
          ] == null,
        can_show_protection_action:
          (canCreateProtection && supportsPositionSide) ||
          position.has_active_stop_loss ||
          position.has_active_take_profit,
        show_protection_actions: pointer?.show_protection_actions ?? false,
        dragging_protection: pointer?.dragging_protection ?? false,
        has_dragged_protection: pointer?.has_dragged_protection ?? false,
        labels,
        lines,
        run_position: runPositions,
      };

      if (pointer !== null) {
        chart.overrideOverlay({ id, points, extendData });
      } else {
        chart.createOverlay({
          name: "tradePosition",
          id,
          groupId: TRADING_OVERLAY_GROUPS.positions,
          points,
          lock: false,
          ...(taken === null ? {} : { zLevel: runLineZLevel(taken, index) }),
          extendData,
        });
      }
      if (protectionPreview?.awaiting_response) {
        if (keepProtectionPreview) {
          // klinecharts merges `extendData` into the preview's own: the rest is kept.
          chart.overrideOverlay({
            id: previewId,
            extendData: { amend_progress: pendingProgress },
          });
        } else {
          chart.removeOverlay({ id: previewId });
        }
      }

      positionOverlayIds.current.add(id);
      removeSet.delete(id);
    });

    removeSet.forEach((id) => {
      chart.removeOverlay({ id });
      chart.removeOverlay({
        id: getProtectionPreviewOverlayId(id.slice("trade_position_".length)),
      });
      positionOverlayIds.current.delete(id);
    });
    if (taken !== null && arrivalCountRef !== undefined) {
      // The run's spans and fills, drawn next, arrive after these lines.
      arrivalCountRef.current = { ...taken, lines: drawn };
    }
  }, [
    arrivalCountRef,
    canCreateProtection,
    chart,
    labels,
    lines,
    pendingAmendments,
    pendingProgress,
    positions,
    runPositions,
    supportedPositionSides,
    symbolKey,
  ]);

  useEffect(
    () => () => {
      if (!chart) return;
      positionOverlayIds.current.forEach((id) => {
        chart.removeOverlay({ id });
        chart.removeOverlay({
          id: getProtectionPreviewOverlayId(id.slice("trade_position_".length)),
        });
      });
      positionOverlayIds.current.clear();
    },
    [chart]
  );

  return null;
}
