import { useEffect, useMemo, useRef, type RefObject } from "react";

import { useChart } from "../context/chart";
import { useSymbolKey } from "../context/symbolKey";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { subscribeChartView } from "../display/usePriceScaleAuto";
import { barDurationMs } from "../drawings/geometry/forecasting";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { endTradeOrderHover } from "../overlays/tradeOrder";
import type { KLineChartNotice } from "../types/client/notice";
import type { TradeOrderFill } from "../utils/tradeOrderFill";
import {
  orderHistoryLayer,
  orderHistoryLimitNotice,
  orderHistoryMarkers,
  orderHistoryView,
  orderHistoryZLevels,
  sameOrderHistoryView,
  type OrderHistoryMarker,
  type OrderHistoryView,
} from "./orderHistoryWindow";
import {
  clearOverlayPool,
  createFirstArrival,
  createOverlayPool,
  isFirstArrival,
  runArrivalOn,
  runItemsArrivalCount,
  syncOverlayPool,
  type RunArrivalCount,
} from "./overlayPool";

type Props = {
  /** Filled orders to draw; the chart's symbol only. */
  orders: readonly TradeOrderFill[];
  /** Each marker shows its info label on hover (Display "Execution labels"). */
  executionLabels: boolean;
  /**
   * Gets the limit notice (`orderHistoryLimitNotice`) once each time the view comes to hold
   * more filled orders than the chart draws; the app shows it. Without it the chart stays
   * silent.
   */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * A run's count (`RunArrivalCount`), set while its run came with the chart: the fills the
   * layer gets first arrive with it (`runItemsArrivalCount`), as when the layer mounted with
   * the chart, so below the saved drawings, and the layer stores how many overlays those fills
   * took. Fills that come later stack above every overlay there then, as without it.
   */
  arrivalCountRef?: RefObject<RunArrivalCount | null>;
};

/**
 * Filled orders as `tradeOrder` history markers (a triangle at the fill price, its info label
 * on hover, the fill popover on click): the live trading history and a backtest run's fills
 * draw through this one renderer. Working and cancelled orders are not drawn.
 *
 * Only the fills on the visible bars and a few bars around them are drawn, through a bounded
 * set of klinecharts overlays that is reused as the view moves (`syncOverlayPool`): klinecharts
 * scans every overlay to create, find or remove one and draws every visible overlay each
 * frame, so one overlay per fill of a long run would cost the square of its fill count. The
 * markers follow the view once per animation frame, the last one after the view stops. With
 * more than `ORDER_HISTORY_DRAWN_LIMIT` fills on the visible bars no marker is drawn and the
 * app is told. A fill stacks as if every fill had been drawn when its order reached the chart
 * (`orderHistoryZLevels`).
 */
export function KLineChartTradingOrderHistory({
  orders,
  executionLabels,
  onNotice,
  arrivalCountRef,
}: Props) {
  const chart = useChart();
  const symbolKey = useSymbolKey();
  const pool = useRef(createOverlayPool<OrderHistoryMarker>());
  /** The z-levels of the drawn markers: order id → z-level. */
  const zLevels = useRef<ReadonlyMap<string, number>>(new Map());
  /** The markers of the layer's first effect (`arrivalCountRef`). */
  const arrival = useRef(createFirstArrival<readonly OrderHistoryMarker[]>());
  /** The last view held more fills than the chart draws: the app was told. */
  const overLimit = useRef(false);
  const notice = useRef(onNotice);
  const markers = useMemo(
    () => orderHistoryMarkers(orders, symbolKey, executionLabels),
    [orders, symbolKey, executionLabels]
  );

  useEffect(() => {
    notice.current = onNotice;
  }, [onNotice]);

  useEffect(() => {
    if (!chart) return;
    const first = isFirstArrival(arrival.current, markers);
    if (markers.length === 0) {
      // Display off, another symbol, no fills: the layer's overlays go.
      clearOverlayPool(chart, pool.current);
      zLevels.current = new Map();
      overLimit.current = false;
      return;
    }
    // The run's first fills arrive with the spans' count: none of the spans its span layer drew
    // just before, in the same commit, is in it, as when no span was drawn yet.
    const taken = first ? runArrivalOn(arrivalCountRef?.current, chart) : null;
    zLevels.current = orderHistoryZLevels(
      markers,
      zLevels.current,
      taken === null
        ? chart.getOverlays({ paneId: CANDLE_PANE_ID }).length
        : runItemsArrivalCount(taken)
    );
    const layer = orderHistoryLayer(zLevels.current);
    let synced: OrderHistoryView | null = null;
    // `force`: the markers changed, so the view is synced even where it did not move.
    const sync = (force: boolean) => {
      const bars = chart.getDataList();
      const view = orderHistoryView(
        chart.getVisibleRange(),
        bars,
        barDurationMs(chart.getPeriod(), bars),
        markers
      );
      if (!force && sameOrderHistoryView(synced, view)) return;
      synced = view;
      syncOverlayPool(chart, pool.current, layer, view.drawn);
      const limit = orderHistoryLimitNotice(overLimit.current, view);
      overLimit.current = view.overLimit;
      if (limit !== null) {
        notice.current?.(limit);
      }
    };
    sync(true);
    if (taken !== null && arrivalCountRef !== undefined) {
      // The overlays the fills took, for the ones that came after their first view then
      // (`restackForRunArrival`).
      arrivalCountRef.current = { ...taken, fills: pool.current.slots.length };
    }
    // A scroll, a zoom, a resize and new bars, once per animation frame.
    return subscribeChartView(chart, () => sync(false));
  }, [chart, markers, arrivalCountRef]);

  // A pointer that leaves the chart ends a marker's hover, so its info label hides (the library
  // ends it only on a pointer move inside the chart).
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (!chart || root === null) return;
    const onLeave = () => {
      chart
        .getOverlays({
          groupId: TRADING_OVERLAY_GROUPS.orderHistory,
          name: "tradeOrder",
        })
        .forEach((overlay) => endTradeOrderHover(chart, overlay));
    };
    root.addEventListener("mouseleave", onLeave);
    return () => root.removeEventListener("mouseleave", onLeave);
  }, [chart]);

  useEffect(
    () => () => {
      if (!chart) return;
      clearOverlayPool(chart, pool.current);
      zLevels.current = new Map();
      overLimit.current = false;
    },
    [chart]
  );

  return null;
}
