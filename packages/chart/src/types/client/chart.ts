import type { IndicatorCreate, PaneOptions } from "klinecharts";

import type { ChartColor } from "./color";

/**
 * Settings of one chart (`chartSettingName`), stored as JSON. `schemaVersion` stays 1: fields
 * are only added and unions only widened. `parseChartSettings` (`utils/chart.ts`) fills every
 * missing or invalid field with its default, so readers always get every field.
 */
export type ChartSettings = {
  schemaVersion: 1;
  timeframe: number;
  /** Timeframes (seconds) shown inline in the chart header when the provider supports them. */
  favoriteTimeframes: number[];
  /** Intervals (seconds) added through the interval menu's "Search or add". */
  customTimeframes: number[];
  /** Standard intervals (seconds) removed from the interval menu in its edit mode. */
  hiddenTimeframes: number[];
  indicators: ChartSettingsIndicator[];
  klinechart: ChartSettingsKLine;
  orderBook: ChartSettingsOrderBook;
  orderHistory: ChartSettingsOrderHistory;
  position: ChartSettingsPosition;
  chartType: ChartType;
  /** Settings of every chart type (Settings → Symbol), kept per type. */
  chartStyles: ChartTypeStyles;
  /** Chart types shown next to the chart type button, in the order they were starred. */
  favoriteChartTypes: ChartType[];
  priceScale: ChartPriceScale;
  /** Price axis: the price-axis menu, its Labels and Lines, Settings → Scales and lines. */
  scale: ChartSettingsScale;
  /** Time axis and clock: Settings → Scales and lines, the time-axis menu, the clock menu. */
  timeScale: ChartSettingsTimeScale;
  /** The legend of the price pane: Settings → Status line. */
  statusLine: ChartSettingsStatusLine;
  /** Settings → Symbol, data modification part. */
  symbol: ChartSettingsSymbol;
  /** Settings → Canvas. */
  canvas: ChartSettingsCanvas;
  /** The Display menu rows that have no older key of their own. */
  display: ChartSettingsDisplay;
  /** Settings → Alerts. */
  alerts: ChartSettingsAlerts;
  /** Bar replay state kept between sessions. */
  replay: ChartSettingsReplay;
  /** Symbols drawn over the main series, in the order they were added. */
  compare: ChartSettingsCompare[];
  /** Left drawing toolbar state of this chart. */
  drawings: ChartSettingsDrawings;
};

/** How a stored indicator is pinned to a price scale (legend More → Pin to scale). */
export const CHART_INDICATOR_PINS = [
  "pane_default",
  "right",
  "left",
  "new_right",
  "new_left",
  "none",
] as const;

/**
 * `pane_default`: the pane's own axis (today). `right` / `left`: the pane's right or left
 * scale. `new_right` / `new_left`: a scale of its own on that side. `none`: no scale (a hidden
 * axis, as Volume on the price pane).
 */
export type ChartIndicatorPin = (typeof CHART_INDICATOR_PINS)[number];

export type ChartSettingsIndicator = {
  id: string;
  indicator: IndicatorCreate;
  isStack: boolean;
  paneOptions?: Pick<PaneOptions, "id">;
  /** Pin to scale; missing = `pane_default`. */
  pin?: ChartIndicatorPin;
  /** Visual order among the pane's indicators (klinecharts `zLevel`); missing = creation order. */
  zLevel?: number;
  /** Style tab values; a figure without an entry keeps its template style. */
  style?: IndicatorFigureStyles;
  /** Visibility tab: the intervals the indicator is drawn on; missing = every interval. */
  visibility?: IntervalVisibility;
};

export const CHART_LINE_STYLES = ["solid", "dashed", "dotted"] as const;

export type ChartLineStyle = (typeof CHART_LINE_STYLES)[number];

export const CHART_LINE_WIDTHS = [1, 2, 3, 4] as const;

/** Line width in pixels, as the line-width menu offers it. */
export type ChartLineWidth = (typeof CHART_LINE_WIDTHS)[number];

/** The Style tab values of one indicator figure. */
export type IndicatorFigureStyle = {
  color: ChartColor;
  width: ChartLineWidth;
  lineStyle: ChartLineStyle;
  visible: boolean;
};

/** Style tab values by figure key (`figures[].key` of the indicator template). */
export type IndicatorFigureStyles = {
  [figureKey: string]: IndicatorFigureStyle;
};

/** One interval unit of the Visibility tab: shown from `from` to `to` units when enabled. */
export type IntervalRange = { enabled: boolean; from: number; to: number };

/**
 * The intervals a drawing or an indicator is drawn on (Visibility tab). A timeframe belongs
 * to the largest unit that divides it exactly. The chart has no tick, seconds or range
 * intervals, so there are no rows for them.
 */
export type IntervalVisibility = {
  minutes: IntervalRange;
  hours: IntervalRange;
  days: IntervalRange;
  weeks: IntervalRange;
  months: IntervalRange;
};

export type ChartSettingsKLine = {
  /** Magnet mode of the drawing tools. */
  mode: "normal" | "weak_magnet" | "strong_magnet";
};

export type ChartSettingsPosition = {
  /** Display row "Historical positions". */
  showFinished: boolean;
};

export type ChartSettingsOrderBook = {
  /** Display row "Order book lines". */
  show: boolean;
};

export type ChartSettingsOrderHistory = {
  /** Display row "Historical orders". */
  show: boolean;
};

/** Every chart type, in the order of TradingView's chart type menu. */
export const CHART_TYPES = [
  "bars",
  "candles",
  "hollow_candles",
  "volume_candles",
  "line",
  "line_with_markers",
  "step_line",
  "area",
  "hlc_area",
  "baseline",
  "columns",
  "high_low",
  "volume_footprint",
  "tpo",
  "session_volume_profile",
  "heikin_ashi",
  "renko",
  "line_break",
  "kagi",
  "point_and_figure",
] as const;

/** How the main series is drawn. */
export type ChartType = (typeof CHART_TYPES)[number];

export const CHART_PRICE_SCALES = [
  "linear",
  "log",
  "percent",
  "indexed",
] as const;

/**
 * Scale of the candle pane price axis; `linear` is labelled Regular, `indexed` is Indexed to
 * 100 (the first visible close is 100).
 */
export type ChartPriceScale = (typeof CHART_PRICE_SCALES)[number];

/** The value of a bar a series draws: one OHLC field or an average of them. */
export const CHART_PRICE_SOURCES = [
  "open",
  "high",
  "low",
  "close",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
] as const;

export type ChartPriceSource = (typeof CHART_PRICE_SOURCES)[number];

/** Up and down colours of one candle part, and whether the part is drawn. */
export type ChartCandlePart = {
  visible: boolean;
  up: ChartColor;
  down: ChartColor;
};

/** Candles, hollow candles, volume candles and Heikin Ashi. */
export type ChartCandleTypeStyle = {
  /** Colour by the previous bar's close instead of the bar's own open. */
  colorByPreviousClose: boolean;
  body: ChartCandlePart;
  borders: ChartCandlePart;
  wick: ChartCandlePart;
};

export type ChartBarsTypeStyle = {
  colorByPreviousClose: boolean;
  /** Bars without the open tick. */
  hlcBars: boolean;
  /** One-pixel bars. */
  thinBars: boolean;
  up: ChartColor;
  down: ChartColor;
};

/** A line of a series: its colour and width. */
export type ChartSeriesLine = { color: ChartColor; width: ChartLineWidth };

/** Line, line with markers and step line. */
export type ChartLineTypeStyle = {
  priceSource: ChartPriceSource;
  line: ChartSeriesLine;
  lineStyle: ChartLineStyle;
};

export type ChartAreaTypeStyle = {
  priceSource: ChartPriceSource;
  line: ChartSeriesLine;
  /** Fill colour at the line. */
  fillTop: ChartColor;
  /** Fill colour at the pane bottom. */
  fillBottom: ChartColor;
};

export type ChartHlcAreaTypeStyle = {
  high: ChartSeriesLine;
  low: ChartSeriesLine;
  close: ChartSeriesLine;
  /** Fill between the high and the close line. */
  fillHighClose: ChartColor;
  /** Fill between the close and the low line. */
  fillCloseLow: ChartColor;
};

export type ChartBaselineTypeStyle = {
  priceSource: ChartPriceSource;
  /** Base level in percent of the visible price range, from its bottom. */
  baseLevelPercent: number;
  topLine: ChartSeriesLine;
  bottomLine: ChartSeriesLine;
  topFill: ChartColor;
  bottomFill: ChartColor;
};

export type ChartColumnsTypeStyle = {
  priceSource: ChartPriceSource;
  colorByPreviousClose: boolean;
  up: ChartColor;
  down: ChartColor;
};

/** A part of a series that can be switched off, with its colour. */
export type ChartColoredPart = { visible: boolean; color: ChartColor };

export type ChartHighLowTypeStyle = {
  body: ChartColor;
  borders: ChartColoredPart;
  /** The high and low value texts. */
  labels: ChartColoredPart;
};

/** How a price-based type sizes its boxes (or its Kagi reversal). */
export type ChartBoxSize =
  | { kind: "atr"; length: number }
  /** `size` in price units; `null` until the user types one (the dialog prefills the ATR size). */
  | { kind: "traditional"; size: number | null }
  | { kind: "percentage"; percent: number };

/** Colours of a price-based bar that is still forming. */
export type ChartProjectionColors = { up: ChartColor; down: ChartColor };

export type ChartRenkoTypeStyle = {
  source: "close" | "ohlc";
  boxSize: ChartBoxSize;
  wicks: boolean;
  up: ChartColor;
  down: ChartColor;
  borderUp: ChartColor;
  borderDown: ChartColor;
  wickUp: ChartColor;
  wickDown: ChartColor;
  projection: ChartProjectionColors;
};

export type ChartLineBreakTypeStyle = {
  /** Number of lines a reversal has to break. */
  lines: number;
  up: ChartColor;
  down: ChartColor;
  projection: ChartProjectionColors;
};

export type ChartKagiTypeStyle = {
  reversal: ChartBoxSize;
  /** Thick (yang) line. */
  up: ChartColor;
  /** Thin (yin) line. */
  down: ChartColor;
  projection: ChartProjectionColors;
};

export type ChartPointAndFigureTypeStyle = {
  source: "high_low" | "close";
  boxSize: ChartBoxSize;
  /** Boxes a new column needs. */
  reversal: number;
  oneStepBack: boolean;
  up: ChartColor;
  down: ChartColor;
  projection: ChartProjectionColors;
};

/** Price row size of the volume-based types. */
export type ChartRowSize =
  | { kind: "auto"; atrLength: number }
  | { kind: "ticks"; ticksPerRow: number };

/** A level that can be switched off, with its percent value (value area, imbalance). */
export type ChartPercentLevel = { visible: boolean; percent: number };

export type ChartFootprintTypeStyle = {
  rowSize: ChartRowSize;
  display: "cluster" | "profile";
  type: "buy_and_sell" | "delta" | "total" | "ladder";
  gradient: boolean;
  unfinishedAuction: boolean;
  valueArea: ChartPercentLevel;
  poc: boolean;
  summaryInfo: boolean;
  imbalance: ChartPercentLevel;
  stackedLevels: { visible: boolean; count: number };
  minimalVolume: number;
  ignoreZeros: boolean;
  /** Intrabar bars, or the live trades for bars formed since the chart loaded. */
  source: "intrabar" | "ticks";
  buy: ChartColor;
  sell: ChartColor;
  pocColor: ChartColor;
};

export type ChartTpoTypeStyle = {
  /**
   * The price line drawn with the profiles (TradingView support 43000725590: "Additionally,
   * a price chart is displayed as a line"; its Line settings are the price source, the line
   * colour and the thickness).
   */
  priceSource: ChartPriceSource;
  line: ChartSeriesLine;
  /** Seconds of one letter block. */
  blockSize: number;
  period: "day" | "week" | "month";
  periods: number;
  rowSize: { kind: "auto" } | { kind: "ticks"; ticksPerRow: number };
  valueAreaPercent: number;
  initialBalance: { visible: boolean; blocks: number };
  levels: {
    poc: boolean;
    vah: boolean;
    val: boolean;
    poorHighLow: boolean;
    singlePrints: boolean;
    open: boolean;
    close: boolean;
    midpoint: boolean;
  };
  blocks: boolean;
  letters: boolean;
  /** Opacity (percent) of the blocks outside the value area. */
  nonValueAreaOpacity: number;
  volumeProfile: { visible: boolean; values: boolean };
  letterColor: ChartColor;
  valueAreaColor: ChartColor;
  pocColor: ChartColor;
};

/** Session volume profile: the profile part; its candles use `chartStyles.candles`. */
export type ChartSessionProfileTypeStyle = {
  rowsLayout:
    | { kind: "rows"; rows: number }
    | { kind: "ticks"; ticksPerRow: number };
  volume: "up_down" | "total" | "delta";
  valueAreaPercent: number;
  extendPocVaRight: boolean;
  poc: { visible: boolean; width: ChartLineWidth };
  vahVal: boolean;
  developingPoc: boolean;
  developingVa: boolean;
  /** Width of the profile in percent of the session's width. */
  widthPercent: number;
  placement: "left" | "right";
  values: boolean;
  up: ChartColor;
  down: ChartColor;
  valueAreaUp: ChartColor;
  valueAreaDown: ChartColor;
  pocColor: ChartColor;
};

/** Settings → Symbol fields of every chart type, keyed by the type id. */
export type ChartTypeStyles = {
  bars: ChartBarsTypeStyle;
  candles: ChartCandleTypeStyle;
  hollow_candles: ChartCandleTypeStyle;
  volume_candles: ChartCandleTypeStyle;
  line: ChartLineTypeStyle;
  line_with_markers: ChartLineTypeStyle;
  step_line: ChartLineTypeStyle;
  area: ChartAreaTypeStyle;
  hlc_area: ChartHlcAreaTypeStyle;
  baseline: ChartBaselineTypeStyle;
  columns: ChartColumnsTypeStyle;
  high_low: ChartHighLowTypeStyle;
  volume_footprint: ChartFootprintTypeStyle;
  tpo: ChartTpoTypeStyle;
  session_volume_profile: ChartSessionProfileTypeStyle;
  heikin_ashi: ChartCandleTypeStyle;
  renko: ChartRenkoTypeStyle;
  line_break: ChartLineBreakTypeStyle;
  kagi: ChartKagiTypeStyle;
  point_and_figure: ChartPointAndFigureTypeStyle;
};

export type ChartSettingsScale = {
  /** Auto (fits data to screen). */
  auto: boolean;
  /** Lock price to bar ratio: price units per bar; `null` when not locked. */
  lockRatio: number | null;
  /** Scale price chart only: the range ignores indicators and compares. */
  mainSeriesOnly: boolean;
  invert: boolean;
  position: "right" | "left";
  plusButton: boolean;
  /** Display row "Y-axis". */
  visible: boolean;
  /** No overlapping labels. */
  noOverlap: boolean;
  labels: {
    symbolName: boolean;
    lastPrice: boolean;
    prevDayClose: boolean;
    /** Price-axis labels at the visible range's high and low. */
    highLow: boolean;
    bidAsk: boolean;
    indicatorNames: boolean;
    indicatorValues: boolean;
    countdown: boolean;
  };
  lines: {
    price: boolean;
    prevDayClose: boolean;
    /** Lines at the visible range's high and low. */
    highLow: boolean;
    bidAsk: boolean;
  };
};

/**
 * Date formats of the time axis and the crosshair label (Settings → Scales and lines), as
 * TradingView names them. `navigation/dateFormats.ts` formats each.
 */
export const CHART_DATE_FORMATS = [
  "dd MMM 'yy",
  "MMM dd, yyyy",
  "MMM dd",
  "yyyy-MM-dd",
  "yy-MM-dd",
  "yy/MM/dd",
  "yyyy/MM/dd",
  "dd-MM-yyyy",
  "dd-MM-yy",
  "dd/MM/yy",
  "dd/MM/yyyy",
  "MM/dd/yy",
  "MM/dd/yyyy",
] as const;

export type ChartDateFormat = (typeof CHART_DATE_FORMATS)[number];

export type ChartSettingsTimeScale = {
  /** IANA time zone of the time axis and the clock; `""` is the runtime zone. */
  timezone: string;
  sessionBreaks: boolean;
  dateFormat: ChartDateFormat;
  hours: "24" | "12";
  /** Day of week on labels. */
  dayOfWeek: boolean;
};

export type ChartSettingsStatusLine = {
  /** The symbol row's title. */
  title: boolean;
  titleFormat: "description" | "ticker" | "ticker_description";
  ohlc: boolean;
  /** Bar change values. */
  change: boolean;
  /** The main series' volume in the symbol row. */
  volume: boolean;
  lastDayChange: boolean;
  background: boolean;
  /** Opacity (percent) of the legend background. */
  backgroundOpacity: number;
  indicatorTitles: boolean;
  indicatorInputs: boolean;
  indicatorValues: boolean;
  /** The legend shows only the symbol row. */
  collapsed: boolean;
};

export type ChartSettingsSymbol = {
  /** Price precision: the symbol's own, or this many decimals (0 to 10). */
  precision: "default" | number;
};

/** When the pane and navigation buttons show: on mouse over, always, or never. */
export type ChartButtonsVisibility = "hover" | "always" | "hidden";

export type ChartSettingsCanvas = {
  gridVertical: boolean;
  gridHorizontal: boolean;
  crosshairStyle: ChartLineStyle;
  watermark: boolean;
  /** Top margin of the price pane, percent of its height. */
  marginTop: number;
  /** Bottom margin of the price pane, percent of its height. */
  marginBottom: number;
  /** Space right of the last bar, in bars. */
  marginRightBars: number;
  paneButtons: ChartButtonsVisibility;
  navigationButtons: ChartButtonsVisibility;
  paneSeparatorColor: ChartColor;
};

/** How a trading label states a profit or loss: price value, price ticks or percent. */
export type ChartTradingLabelUnit = "value" | "ticks" | "percentage";

export type ChartSettingsDisplay = {
  openOrders: boolean;
  /** Display row "Cost of positions". */
  positions: boolean;
  liquidationPrice: boolean;
  breakevenPrice: boolean;
  priceAlerts: boolean;
  tpSlLabel: ChartTradingLabelUnit;
  positionPnl: ChartTradingLabelUnit;
  executionLabels: boolean;
  extendLinesLeft: boolean;
  lineAlignment: "left" | "center" | "right";
  tradingOnScreenshots: boolean;
  /** The price pane's own high and low marks. */
  highLowMarks: boolean;
  /**
   * Display row "Spread": the order book's spread block at the current price row (spread, its
   * percent and the summed bid and ask amounts).
   */
  spread: boolean;
};

export type ChartSettingsAlerts = {
  activeOnly: boolean;
};

/** Where the last bar replay of this chart stopped (start menu "Continue"). */
export type ChartReplaySession = {
  symbolKey: string;
  timeframe: number;
  /** Time (ms) of the bar the replay stood on. */
  cursorTime: number;
};

export type ChartSettingsReplay = {
  lastSession: ChartReplaySession | null;
};

/** How a compared symbol is drawn. */
export type ChartCompareMode = "same_percent" | "new_scale" | "new_pane";

/** The bar value a compared symbol draws. */
export type ChartComparePriceSource = "open" | "high" | "low" | "close";

export type ChartSettingsCompare = {
  /** Exact symbol key of the compared symbol. */
  symbolKey: string;
  /**
   * How the series is drawn. The decoder (`compare/compareSettings.ts`) gives an item stored
   * before modes existed `same_percent`, shown, on `close`.
   */
  mode: ChartCompareMode;
  /** The legend eye: a hidden compare keeps its row and draws no line. */
  visible: boolean;
  priceSource: ChartComparePriceSource;
};

/** Cursor of the Cursors group. */
export type ChartDrawingCursor =
  | "cross"
  | "horizontal"
  | "vertical"
  | "dot"
  | "arrow"
  | "demonstration"
  | "magic";

export type ChartSettingsDrawings = {
  /** Hide drawings off: every drawing of the chart is shown. */
  visible: boolean;
  /** Hide indicators off. */
  indicatorsVisible: boolean;
  /** Hide positions and orders off. */
  tradingVisible: boolean;
  /** What the Hide options button applies. */
  hideOption: "drawings" | "indicators" | "trading" | "all";
  lockDrawings: boolean;
  lockIndicators: boolean;
  /** What the Lock options button applies. */
  lockOption: "drawings" | "indicators" | "all";
  keepDrawing: boolean;
  /** The magnet the Magnets button turns on; `klinechart.mode` is the magnet in effect. */
  magnetChoice: "weak_magnet" | "strong_magnet";
  snapToIndicators: boolean;
  alwaysRemoveLocked: boolean;
  /** Sync of new drawings: this chart, its layout, or every chart of the symbol. */
  newDrawingSync: "chart" | "layout" | "global";
  /** Main menu "Drawings panel" on wide charts; `null` until chosen there: shown. */
  panelVisible: boolean | null;
  /** Main menu "Drawings panel" on compact charts; `null` until chosen there: hidden. */
  compactPanelVisible: boolean | null;
  cursor: ChartDrawingCursor;
  valuesTooltipOnLongPress: boolean;
  /** Where the floating drawing toolbar was dragged (px from its start); `null` = start. */
  toolbarOffset: { x: number; y: number } | null;
};
