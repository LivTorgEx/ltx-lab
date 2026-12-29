import { useEffect, useMemo, type RefObject } from "react";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { useDisplayItem } from "../display/displayItemsContext";
import { backtestRunTrading } from "../helpers/backtestRunTrading";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { PRICE_LEVEL_OVERLAY } from "../overlays/priceLevel";
import { SESSION_BREAKS_OVERLAY } from "../overlays/sessionBreaks";
import type { BacktestRunPositionSchema } from "../types/backtest/backtestRunPosition";
import type { KLineChartNotice } from "../types/client/notice";
import type { TradePositionHistory } from "../types/client/trade";
import type { TradeOrderFill } from "../utils/tradeOrderFill";
import { KLineChartTradingOrderHistory } from "./KLineChartTradingOrderHistory";
import { KLineChartTradingPositionHistory } from "./KLineChartTradingPositionHistory";
import {
  KLineChartTradingPositionLines,
  type PendingAmendments,
  type TradingPosition,
} from "./KLineChartTradingPositionLines";
import {
  restackForRunArrival,
  runArrivalOn,
  type RunArrivalCount,
} from "./overlayPool";
import {
  tradingLabelOptions,
  tradingLineOptions,
  tradingParts,
} from "./tradingLabels";

type Props = {
  positions: readonly BacktestRunPositionSchema[];
  /** Messages for the app's own notifications: too many fills in view to draw. */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * The count the run arrives with (`KLineChartRunArrivalCount`), set while the run came with
   * the chart: the positions, spans and fills the layers get first stack as when the layers
   * mounted with the chart, so below the saved drawings, and the session breaks and price
   * levels that came before them move to where they stacked then (`restackForRunArrival`).
   */
  arrivalCountRef: RefObject<RunArrivalCount | null>;
};

const NO_POSITIONS: TradingPosition[] = [];
const NO_HISTORY: TradePositionHistory[] = [];
const NO_FILLS: TradeOrderFill[] = [];
const NO_PENDING_AMENDMENTS: PendingAmendments = {};
/**
 * The candle pane's overlays that come with the bars and stacked above a run's lines, spans and
 * fills when they came after them: the session breaks and the price-axis levels. They take no
 * pointer events, so klinecharts never holds one as hovered.
 */
const RESTACKED_OVERLAYS = [SESSION_BREAKS_OVERLAY, PRICE_LEVEL_OVERLAY];

/**
 * Draws a backtest run (or a bar replay frame) with the live trading layers: each fill as a
 * filled history order (the history order marker, its hover info and its popover) under
 * Display "Historical orders", each open position as a live position line under Display
 * "Cost of positions" (its P&L at the run's end), and each closed position as a history span.
 * Nothing else: no working or cancelled orders, no TP/SL handles. Nothing is drawn while Hide
 * options "Hide positions and orders" is on.
 */
export function KLineChartBacktestPositions({
  positions,
  onNotice,
  arrivalCountRef,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const parts = tradingParts(settings);
  const { positionPnl, extendLinesLeft, lineAlignment } = settings.display;
  const run = useMemo(
    () => backtestRunTrading(positions, symbolKey),
    [positions, symbolKey]
  );

  useDisplayItem("positions");
  useDisplayItem("historical_orders");

  // After the layers' effects of the same commit (a parent's effects run after its children's),
  // so after the run's first lines, spans and fills: with a run shown from mount, the session
  // breaks and price levels that came before them stack as when the layers mounted with the
  // chart.
  useEffect(() => {
    if (!chart) return;
    const taken = runArrivalOn(arrivalCountRef.current, chart);
    if (taken !== null) {
      restackForRunArrival(chart, taken, CANDLE_PANE_ID, RESTACKED_OVERLAYS);
    }
  }, [chart, arrivalCountRef]);

  // A run has no tick size and no TP/SL: its P&L label is a value or a percentage.
  const labels = useMemo(
    () => tradingLabelOptions({ tpSlLabel: "value", positionPnl }, null),
    [positionPnl]
  );
  const lines = useMemo(
    () => tradingLineOptions({ extendLinesLeft, lineAlignment }),
    [extendLinesLeft, lineAlignment]
  );

  return (
    <>
      <KLineChartTradingPositionLines
        positions={parts.positions ? run.open : NO_POSITIONS}
        canCreateProtection={false}
        supportedPositionSides={undefined}
        pendingAmendments={NO_PENDING_AMENDMENTS}
        labels={labels}
        lines={lines}
        arrivalCountRef={arrivalCountRef}
        runPositions
      />
      <KLineChartTradingPositionHistory
        positions={settings.drawings.tradingVisible ? run.closed : NO_HISTORY}
        arrivalCountRef={arrivalCountRef}
      />
      {/* A run's fills keep their hover info, as live fills do. */}
      <KLineChartTradingOrderHistory
        orders={parts.orderHistory ? run.orders : NO_FILLS}
        executionLabels
        onNotice={onNotice}
        arrivalCountRef={arrivalCountRef}
      />
    </>
  );
}
