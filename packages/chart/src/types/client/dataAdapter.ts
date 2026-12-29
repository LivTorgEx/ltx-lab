import { WebsocketTradeEvent } from "./websocket";
import type { DrawingStorage } from "../../drawings/types";
import type { MarketDecision } from "./marketDecision";
import { SymbolType } from "./symbol";
import type {
  KLineChartPosition,
  KLineChartPositionStatus,
} from "./klinechart";

export type KLineChartLoadSymbolsParams = {
  provider_code?: string;
};

export type KLineChartLoadBotPositionsParams = {
  bot_id?: number;
  symbol_key?: string;
  status?: KLineChartPositionStatus[];
  order_status?: string[];
};

export type KLineChartWorkerPosition = {
  symbol_id: number;
  bot_id: number;
};

export type KLineChartLoadWorkerPositionsParams = {
  workerId: number;
  status?: KLineChartPositionStatus[];
  page?: number;
  page_size?: number;
};

export type KLineChartLoadBarsParams = {
  symbolKey: string;
  timeStart?: number;
  timeEnd?: number;
  timeframe: number;
  limit?: number;
};

export type KLineChartBar = {
  time: number;
  open: number;
  close: number;
  high: number;
  low: number;
  qty_buy: number;
  qty_sell: number;
};

export type KLineChartSubscribeTrade = (
  symbolKey: string,
  handler: (event: WebsocketTradeEvent) => void
) => () => void;

export type KLineChartSubscribeMarketDecision = (
  symbolKey: string,
  handler: (event: MarketDecision) => void
) => () => void;

export type KLineChartAlertLine = {
  id: string;
  price: number;
  label: string;
  color?: string;
  /** Whether the alert can still trigger; omitted = active. Settings → Alerts can hide the rest. */
  active?: boolean;
};

/** Where an alert was asked for: the toolbar alert button, the chart menu, or the hotkey. */
export type KLineChartAlertSource = "toolbar" | "context_menu" | "hotkey";

/** `onCreateAlert`: the app opens its alert form at `price` for `symbolKey`. */
export type KLineChartAlertRequest = {
  /** Exact symbol key of the chart. */
  symbolKey: string;
  price: number;
  source: KLineChartAlertSource;
  /**
   * The chart's last price (the last bar's real close) when the alert was asked for, so the
   * app can tell whether `price` is below or above it; `null` before the bars load.
   */
  lastPrice: number | null;
};

/** `plusMenuItems`: the price-axis plus button at `price`; `isBuy` when below the last price. */
export type KLineChartPlusMenuRequest = {
  /** Exact symbol key of the chart. */
  symbolKey: string;
  /** The price the menu shows: on the symbol's price tick, else its price precision. */
  price: number;
  isBuy: boolean;
};

/**
 * `tradingShortcuts`: one of the consumer's trading keys (the trade page's order keys and amount
 * presets), listed under Trading in the chart's Keyboard shortcuts dialog.
 */
export type KLineChartTradingShortcut = {
  id: string;
  /** What the key does. */
  label: string;
  /** The key as the Plus menu rows show it: keys joined by "+" ("L", "Shift+C"). */
  keys: string;
};

export type KLineChartDataAdapter = {
  loadSymbols: (params: KLineChartLoadSymbolsParams) => Promise<SymbolType[]>;
  loadBars: (params: KLineChartLoadBarsParams) => Promise<KLineChartBar[]>;
  loadBotPositions?: (
    params: KLineChartLoadBotPositionsParams
  ) => Promise<{ data: KLineChartPosition[] }>;
  loadWorkerPositions?: (
    params: KLineChartLoadWorkerPositionsParams
  ) => Promise<{ data: KLineChartWorkerPosition[] }>;
  loadAlerts?: (params: {
    symbolKey: string;
  }) => Promise<KLineChartAlertLine[]>;
  /**
   * An alert line dragged to `newPrice`. `lastPrice` is the chart's last price (the last bar's
   * real close) at the drop, so the app can tell which side of it the line now sits on; `null`
   * without bars.
   */
  updateAlertPrice?: (
    alertId: string,
    newPrice: number,
    lastPrice: number | null
  ) => Promise<void>;
  deleteAlert?: (alertId: string) => Promise<void>;
  onAlertError?: (message: string) => void;
  subscribeTrade?: KLineChartSubscribeTrade;
  subscribeMarketDecision?: KLineChartSubscribeMarketDecision;
  /**
   * Where chart drawings are kept, keyed by exact symbol key. Without it drawings are kept in
   * browser storage (`createBrowserDrawingStorage`).
   */
  drawingStorage?: DrawingStorage;
};
