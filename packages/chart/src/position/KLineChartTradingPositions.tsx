import { useEffect, useMemo, useRef } from "react";
import type { Chart } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { useDisplayItem } from "../display/displayItemsContext";
import { formatAxisPrice } from "../display/priceScaleLabels";
import { useSymbolKeyFromAll } from "../hooks/api/symbolHooks";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import {
  PRICE_LEVEL_OVERLAY,
  type PriceLevelExtendData,
} from "../overlays/priceLevel";
import type { TradePositionHistory } from "../types/client/trade";
import {
  KLineChartTradingPositionLines,
  type PendingAmendments,
  type TradingPosition,
} from "./KLineChartTradingPositionLines";
import { KLineChartTradingPositionHistory } from "./KLineChartTradingPositionHistory";
import {
  breakevenRowReason,
  labelUnitDisabledOptions,
  positionPriceLines,
  tradingLabelOptions,
  tradingLineOptions,
  tradingParts,
  type PositionPriceLine,
  type TradingLineOptions,
} from "./tradingLabels";

type Props = {
  positions: TradingPosition[];
  history: TradePositionHistory[];
  canCreateProtection?: boolean;
  supportedPositionSides?: string[];
  pendingAmendments?: PendingAmendments;
};

const EMPTY_PENDING_AMENDMENTS: PendingAmendments = {};
const NO_POSITIONS: TradingPosition[] = [];
const NO_HISTORY: TradePositionHistory[] = [];

/** The colour of a liquidation or breakeven line. */
function priceLineColor(line: PositionPriceLine, theme: ChartTheme): string {
  switch (line.kind) {
    case "liquidation":
      return theme.short;
    case "breakeven":
      return theme.primary;
  }
}

/**
 * The name tag of a liquidation or breakeven line (the Positions table's "Liq. price"), so it
 * is not mistaken for the position line in the same colour.
 */
function priceLineName(line: PositionPriceLine): string {
  switch (line.kind) {
    case "liquidation":
      return "Liq. price";
    case "breakeven":
      return "Breakeven";
  }
}

/**
 * Draws `lines` as `priceLevel` overlays, their name tags placed by `lineOptions` (Label
 * alignment), and removes the ones of `shown` it no longer has.
 */
function syncPriceLines(
  chart: Chart,
  shown: Set<string>,
  lines: readonly PositionPriceLine[],
  theme: ChartTheme,
  lineOptions: TradingLineOptions
) {
  const next = new Set(lines.map((line) => line.id));
  shown.forEach((id) => {
    if (!next.has(id)) {
      chart.removeOverlay({ id });
      shown.delete(id);
    }
  });
  lines.forEach((line) => {
    const color = priceLineColor(line, theme);
    const extendData: PriceLevelExtendData = {
      text: formatAxisPrice(chart, line.price),
      color,
      textColor: theme.background,
      fontFamily: theme.fontFamily,
      label: true,
      labelPlace: "axis",
      labelAcrossAxis: false,
      line: true,
      labelOffset: 0,
      name: { text: priceLineName(line), lines: lineOptions },
    };
    const points = [{ value: line.price }];
    if (shown.has(line.id)) {
      chart.overrideOverlay({ id: line.id, points, extendData });
      return;
    }
    chart.createOverlay({
      name: PRICE_LEVEL_OVERLAY,
      id: line.id,
      groupId:
        line.kind === "liquidation"
          ? TRADING_OVERLAY_GROUPS.liquidationPrice
          : TRADING_OVERLAY_GROUPS.breakevenPrice,
      paneId: CANDLE_PANE_ID,
      lock: true,
      points,
      extendData,
    });
    shown.add(line.id);
  });
}

/**
 * The live account's positions on the chart's symbol: each open position as a line at its
 * entry price (Display "Cost of positions"), its liquidation and breakeven prices as price
 * lines (Display "Liquidation price", "Breakeven price"), and the finished positions as
 * history spans (Display "Historical positions"). The labels follow Display "Position P&L",
 * "TP/SL display" (the TP/SL dragged from a line) and "Label alignment". Nothing is drawn while
 * Hide options "Hide positions and orders" is on.
 */
export function KLineChartTradingPositions({
  positions,
  history,
  canCreateProtection = false,
  supportedPositionSides,
  pendingAmendments = EMPTY_PENDING_AMENDMENTS,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const tickSize = useSymbolKeyFromAll(symbolKey)?.price_tick_size ?? null;
  const parts = tradingParts(settings);
  const unitOptions = labelUnitDisabledOptions(tickSize);
  const { tpSlLabel, positionPnl, extendLinesLeft, lineAlignment } =
    settings.display;

  const symbolPositions = useMemo(
    () => positions.filter((position) => position.symbol_key === symbolKey),
    [positions, symbolKey]
  );
  useDisplayItem("positions");
  useDisplayItem("liquidation_price");
  useDisplayItem("breakeven_price", breakevenRowReason(symbolPositions));
  useDisplayItem("historical_positions");
  useDisplayItem("position_pnl", null, unitOptions);
  useDisplayItem("tp_sl", null, unitOptions);
  useDisplayItem("label_alignment");

  const labels = useMemo(
    () => tradingLabelOptions({ tpSlLabel, positionPnl }, tickSize),
    [tpSlLabel, positionPnl, tickSize]
  );
  const lines = useMemo(
    () => tradingLineOptions({ extendLinesLeft, lineAlignment }),
    [extendLinesLeft, lineAlignment]
  );

  const theme = useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
  const priceLines = useMemo(
    () =>
      positionPriceLines(symbolPositions, symbolKey, {
        liquidationPrice: parts.liquidationPrice,
        breakevenPrice: parts.breakevenPrice,
      }),
    [symbolPositions, symbolKey, parts.liquidationPrice, parts.breakevenPrice]
  );
  const priceLineIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!chart) return;
    syncPriceLines(chart, priceLineIds.current, priceLines, theme, lines);
  }, [chart, priceLines, theme, lines]);

  useEffect(
    () => () => {
      if (!chart) return;
      priceLineIds.current.forEach((id) => chart.removeOverlay({ id }));
      priceLineIds.current.clear();
    },
    [chart]
  );

  return (
    <>
      <KLineChartTradingPositionLines
        positions={parts.positions ? positions : NO_POSITIONS}
        canCreateProtection={canCreateProtection}
        supportedPositionSides={supportedPositionSides}
        pendingAmendments={pendingAmendments}
        labels={labels}
        lines={lines}
      />
      <KLineChartTradingPositionHistory
        positions={parts.positionHistory ? history : NO_HISTORY}
      />
    </>
  );
}
