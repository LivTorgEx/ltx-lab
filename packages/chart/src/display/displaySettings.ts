import type {
  ChartSettingsDisplay,
  ChartTradingLabelUnit,
} from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import { jsonChoice, jsonFlag } from "../utils/jsonFields";

export const CHART_TRADING_LABEL_UNITS: readonly ChartTradingLabelUnit[] = [
  "value",
  "ticks",
  "percentage",
];

/**
 * Display menu defaults: what the chart shows today stays on (open orders, positions, alerts,
 * the in-pane high and low marks); the new trading lines start off. The order book's spread
 * block starts on.
 */
export const DEFAULT_DISPLAY: ChartSettingsDisplay = {
  openOrders: true,
  positions: true,
  liquidationPrice: false,
  breakevenPrice: false,
  priceAlerts: true,
  tpSlLabel: "value",
  positionPnl: "value",
  executionLabels: true,
  extendLinesLeft: false,
  lineAlignment: "left",
  tradingOnScreenshots: true,
  highLowMarks: true,
  spread: true,
};

export function decodeDisplay(
  value: JsonValue | undefined
): ChartSettingsDisplay {
  const item = jsonObject(value);
  const d = DEFAULT_DISPLAY;
  return {
    openOrders: jsonFlag(item, "openOrders", d.openOrders),
    positions: jsonFlag(item, "positions", d.positions),
    liquidationPrice: jsonFlag(item, "liquidationPrice", d.liquidationPrice),
    breakevenPrice: jsonFlag(item, "breakevenPrice", d.breakevenPrice),
    priceAlerts: jsonFlag(item, "priceAlerts", d.priceAlerts),
    tpSlLabel: jsonChoice(
      CHART_TRADING_LABEL_UNITS,
      item,
      "tpSlLabel",
      d.tpSlLabel
    ),
    positionPnl: jsonChoice(
      CHART_TRADING_LABEL_UNITS,
      item,
      "positionPnl",
      d.positionPnl
    ),
    executionLabels: jsonFlag(item, "executionLabels", d.executionLabels),
    extendLinesLeft: jsonFlag(item, "extendLinesLeft", d.extendLinesLeft),
    lineAlignment: jsonChoice(
      ["left", "center", "right"],
      item,
      "lineAlignment",
      d.lineAlignment
    ),
    tradingOnScreenshots: jsonFlag(
      item,
      "tradingOnScreenshots",
      d.tradingOnScreenshots
    ),
    highLowMarks: jsonFlag(item, "highLowMarks", d.highLowMarks),
    spread: jsonFlag(item, "spread", d.spread),
  };
}
