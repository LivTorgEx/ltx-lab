import { useEffect, useMemo, useRef, type RefObject } from "react";

import { useChart } from "../context/chart";
import { useSymbolKey } from "../context/symbolKey";
import { subscribeChartView } from "../display/usePriceScaleAuto";
import { barDurationMs } from "../drawings/geometry/forecasting";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import type { TradePositionHistory } from "../types/client/trade";
import {
  orderHistoryWindow,
  sameOrderHistoryWindow,
  type OrderHistoryWindow,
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
import {
  positionHistoryLayer,
  positionHistorySpans,
  positionHistoryZLevels,
  spansInWindow,
  type PositionHistorySpan,
} from "./positionHistoryOverlay";

type Props = {
  positions: readonly TradePositionHistory[];
  /**
   * A run's count (`RunArrivalCount`), set while its run came with the chart: the spans the
   * layer gets first arrive with it (`runItemsArrivalCount`), as when the layer mounted with
   * the chart, so below the saved drawings, and the layer stores how many overlays those spans
   * took. Spans that come later stack above every overlay there then, as without it.
   */
  arrivalCountRef?: RefObject<RunArrivalCount | null>;
};

/**
 * Closed positions of the chart's symbol as `tradePositionHistory` spans from the entry to
 * the exit: the live trading history and a backtest run's closed positions.
 *
 * Only the spans that reach into the visible bars and a few bars around them are drawn,
 * through a bounded set of klinecharts overlays that is reused as the view moves
 * (`syncOverlayPool`), once per animation frame, the last one after the view stops. A span
 * stacks as if every span had been drawn when its position reached the chart
 * (`positionHistoryZLevels`).
 */
export function KLineChartTradingPositionHistory({
  positions,
  arrivalCountRef,
}: Props) {
  const chart = useChart();
  const symbolKey = useSymbolKey();
  const pool = useRef(createOverlayPool<PositionHistorySpan>());
  /** The z-levels of the drawn spans: span key → z-level. */
  const zLevels = useRef<ReadonlyMap<string, number>>(new Map());
  /** The spans of the layer's first effect (`arrivalCountRef`). */
  const arrival = useRef(createFirstArrival<readonly PositionHistorySpan[]>());
  const spans = useMemo(
    () => positionHistorySpans(positions, symbolKey),
    [positions, symbolKey]
  );

  useEffect(() => {
    if (!chart) return;
    const first = isFirstArrival(arrival.current, spans);
    if (spans.length === 0) {
      // Display off, another symbol, no closed positions: the layer's overlays go.
      clearOverlayPool(chart, pool.current);
      zLevels.current = new Map();
      return;
    }
    const taken = first ? runArrivalOn(arrivalCountRef?.current, chart) : null;
    zLevels.current = positionHistoryZLevels(
      spans,
      zLevels.current,
      taken === null
        ? chart.getOverlays({ paneId: CANDLE_PANE_ID }).length
        : runItemsArrivalCount(taken)
    );
    const layer = positionHistoryLayer(zLevels.current);
    let synced: OrderHistoryWindow | null = null;
    // `force`: the spans changed, so the view is synced even where it did not move.
    const sync = (force: boolean) => {
      const bars = chart.getDataList();
      const next = orderHistoryWindow(
        chart.getVisibleRange(),
        bars,
        barDurationMs(chart.getPeriod(), bars)
      );
      if (!force && sameOrderHistoryWindow(synced, next)) return;
      synced = next;
      syncOverlayPool(
        chart,
        pool.current,
        layer,
        next === null ? [] : spansInWindow(spans, next)
      );
    };
    sync(true);
    if (taken !== null && arrivalCountRef !== undefined) {
      // The overlays the spans took, for the ones that came after their first view then
      // (`restackForRunArrival`).
      arrivalCountRef.current = { ...taken, spans: pool.current.slots.length };
    }
    // A scroll, a zoom, a resize and new bars, once per animation frame.
    return subscribeChartView(chart, () => sync(false));
  }, [chart, spans, arrivalCountRef]);

  useEffect(
    () => () => {
      if (!chart) return;
      clearOverlayPool(chart, pool.current);
      zLevels.current = new Map();
    },
    [chart]
  );

  return null;
}
