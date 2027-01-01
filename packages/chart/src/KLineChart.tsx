import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { init, dispose, type Chart, type Period } from "klinecharts";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import { loadChartSettings } from "./utils/chart";
import { retainEqualSettings } from "./utils/retainEqualSettings";
import { effectiveChartSettings } from "./utils/effectiveChartSettings";
import { resolveTimeframeSpan } from "./utils/timeframe";
import { BacktestPnlEntryContext } from "./context/backtestPnlEntry";
import { ForecastSourceContext } from "./context/forecastSource";
import { ChartContext } from "./context/chart";
import { ChartSettingsContext } from "./context/chartSettings";
import {
  PnlSeriesSettingsContext,
  type PnlSeriesSettingsEntry,
} from "./context/pnlSeriesSettings";
import { SymbolKeyContext } from "./context/symbolKey";
import { KLineChartMarketDecisionProvider } from "./context/marketDecision";
import { useSubscribeTrade } from "./context/dataAdapterContext";
import { KLineCrossSync, type SyncedCursor } from "./components/KLineCrossSync";
import {
  KLineChartHeaderControls,
  type HeaderSettingsDialog,
  type HeaderSymbolSearch,
} from "./components/KLineChartHeaderControls";
import { KLineChartCommandSurface } from "./agent/KLineChartCommandSurface";
import { createChartQuickSearchSlot } from "./agent/chartQuickSearchSlot";
import { KLineChartBotPnl } from "./components/KLineChartBotPnl";
import { KLineChartPnlSeries } from "./components/KLineChartPnlSeries";
import { KLineChartIndicators } from "./components/KLineChartIndicators";
import { KLineChartQuickAddButton } from "./components/KLineChartQuickAddButton";
import { MountAfterPaint } from "./components/MountAfterPaint";
import { PositionInfoPopover } from "./components/PositionInfoPopover";
import {
  KLineChartViewport,
  type ViewportPriceScaleCorner,
} from "./components/KLineChartViewport";
import { CompareLegendRows } from "./compare/CompareLegendRows";
import { compareActive } from "./compare/compareSymbols";
import {
  chartTimeframes,
  resolveIntervalTimeframe,
  timeframesKey,
  timeframesOfKey,
} from "./data/customIntervals";
import { DisplayItemsProvider } from "./display/DisplayItemsProvider";
import { readChartTheme } from "./display/chartTheme";
import { composeChartStyles } from "./display/composeChartStyles";
import { useChartDisplay } from "./display/useChartDisplay";
import { PriceScaleAutoContext } from "./display/usePriceScaleAuto";
import { DrawingDataLoader } from "./drawings/DrawingDataLoader";
import { DrawingHint } from "./drawings/DrawingHint";
import { DrawingPointerEffect } from "./drawings/DrawingPointerEffect";
import { DrawingSessionProvider } from "./drawings/DrawingSessionProvider";
import { chartClipboard } from "./drawings/drawingClipboard";
import { drawingsPanelVisible } from "./drawings/drawingSettings";
import { DrawingToolbar } from "./drawings/DrawingToolbar";
import { FavoriteDrawingToolsBar } from "./drawings/FavoriteDrawingToolsBar";
import { DRAWING_FIELD_TABLES } from "./drawings/settings/fieldTables";
import { ForecastBar } from "./forecast/ForecastBar";
import { KLineChartForecast } from "./forecast/KLineChartForecast";
import {
  forecastTimeBased,
  forecastToolbarState,
} from "./forecast/forecastDisplayBars";
import type { ChartForecastProps } from "./forecast/types";
import { useForecastSource } from "./forecast/useForecastSource";
import { KLineChartBacktestPositions } from "./position/KLineChartBacktestPositions";
import { KLineChartRunArrivalCount } from "./position/KLineChartRunArrivalCount";
import type { RunArrivalCount } from "./position/overlayPool";
import { useSymbolKeyFromAll } from "./hooks/api/symbolHooks";
import {
  isCompactChartWidth,
  useElementWidth,
} from "./hooks/ui/useElementWidth";
import { useFullscreen } from "./hooks/ui/useFullscreen";
import {
  CANDLE_PANE_ID,
  chartSettingsIndicatorStore,
  indicatorOperations,
} from "./indicators/indicatorOperations";
import { indicatorStyleOf } from "./indicators/indicatorSettings";
import {
  BACKTEST_PNL_INDICATOR,
  DEFAULT_PNL_SERIES_SETTINGS,
  botPnlIndicatorId,
  botPnlLegendName,
  botPnlSettingsOf,
  type PnlSeriesSettings,
} from "./indicators/pnlSeries";
import { ChartLegend } from "./legend/ChartLegend";
import { BottomToolbar } from "./navigation/BottomToolbar";
import { NavigationButtons } from "./navigation/NavigationButtons";
import { ScrollToRealTimeButton } from "./navigation/ScrollToRealTimeButton";
import { applyTimeScaleSettings } from "./navigation/dateFormats";
import { PANE_MIN_HEIGHT } from "./navigation/paneStretch";
import { keepTimeAxisLabelsWhole } from "./navigation/timeAxisTicks";
import { usePaneStretch } from "./navigation/usePaneStretch";
import { useSessionBreaks } from "./navigation/useSessionBreaks";
import { useViewKeptOnResize } from "./navigation/useViewKeptOnResize";
import { useWheelModifiers } from "./navigation/useWheelModifiers";
import { ReplayBar } from "./replay/ReplayBar";
import { ReplayProvider } from "./replay/ReplayProvider";
import type { ReplayState } from "./replay/replayState";
import { CHART_LEGEND_ATTRIBUTE } from "./screenshot/captureChart";
import type { ChartSettingsTab } from "./settings/ChartSettingsDialog";
import { SymbolWatermark } from "./settings/SymbolWatermark";
import { useCanvasStyles } from "./settings/useCanvasStyles";
import { settingsDialogPreview } from "./settings/useSettingsDraft";
import { useActiveChart } from "./store/activeChartStore";
import { UndoProvider } from "./undo/UndoProvider";
import type {
  BacktestReplaySource,
  BacktestRunWithPositionsSchema,
} from "./types/backtest/backtestRun";
import type { BacktestRunIndicatorSchema } from "./types/backtest/backtestRunIndicator";
import type { BacktestRunPositionSchema } from "./types/backtest/backtestRunPosition";
import type { ChartBotPnl } from "./types/client/botPnl";
import type { ChartSettings } from "./types/client/chart";
import type { ChartViewState } from "./types/client/chartView";
import type {
  KLineChartAlertRequest,
  KLineChartPlusMenuRequest,
  KLineChartTradingShortcut,
} from "./types/client/dataAdapter";
import {
  resolveChartFeatures,
  type KLineChartFeatures,
} from "./types/client/features";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "./types/client/notice";
import type { ChartScreenshotOutcome } from "./types/client/screenshot";
import type {
  KLineChartSymbolFavorites,
  KLineChartSymbolSearchState,
} from "./types/client/symbol";

import "./indicators";
import "./overlays";

type Token = {
  symbol_key: string;
  market_data_symbol_key?: string;
  price_precision?: number;
};
type Props = {
  token?: Token;
  chartSettingName: string;
  /**
   * Timeframes (seconds) the API provider supports for the token; empty while loading. Seconds
   * timeframes are ignored: the chart has no seconds intervals.
   */
  supportedTimeframes: readonly number[];
  height?: number;
  enableRealTime?: boolean;
  /**
   * Status rows under the symbol row of the legend. Make each line a `LegendStatusLine`, so
   * Status line Background paints one box per line, as on the legend's other rows.
   */
  chartInfo?: ReactNode;
  timeEndLoader?: number;
  /**
   * Crosshair sync: this chart's crosshair, at most once a frame; `null` when the pointer leaves
   * the chart. Pass it to the other charts of the layout as `syncedTimestamp`.
   */
  onTimestampSelect?: (cursor: SyncedCursor | null) => void;
  /**
   * The crosshair to draw as dashed lines (any chart's `onTimestampSelect`); this chart's own
   * and `null` draw none.
   */
  syncedTimestamp?: SyncedCursor | null;
  /**
   * Chart tools of this surface (presets `CHART_FEATURES_*`). An omitted prop or flag keeps
   * `CHART_FEATURES_MINIMAL`. Replay is market replay unless `replaySource` is given.
   */
  features?: Partial<KLineChartFeatures>;
  /**
   * A bounded replay source (backtest replay): the replay feed reads its bars, the cursor stays
   * in `[start, end)`, and the timeframe is locked to its `timeframe` while a replay runs or its
   * start is chosen. Keep the same object (and `loadBars`) between renders.
   */
  replaySource?: Pick<
    BacktestReplaySource,
    "timeframe" | "start" | "end" | "loadBars"
  >;
  /** The replay cursor (open time, ms, of the newest revealed bar); `null` when no replay runs. */
  onReplayCursor?: (cursor: number | null) => void;
  /**
   * What a screenshot download or copy did. The chart shows no notification of its own: the
   * consumer shows the outcome's `message` with its own notifications.
   */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
  /**
   * A backtest run drawn on this chart with the live trading layers: its positions with their
   * fills, its indicators and its "Backtest PnL" (`pnl_series`, own pane, removable and added
   * again from the Indicators dialog, its lines hidden one by one in its settings). Unlike
   * `children`, they stay while a bar replay runs; a run with a replay source shows its
   * positions and PnL as they stood at the replay cursor (`replay.at`). `KLineChartBacktest`
   * passes its run here.
   */
  backtestRun?: BacktestRunWithPositionsSchema;
  /**
   * The consumer's "Bot PnL" lines (one per toggled bot, each drawing the lines of "Backtest
   * PnL") in one pane under the candles, each movable to a pane of its own through the legend's
   * Move to. Like `backtestRun`, they stay while a bar replay runs.
   */
  botPnl?: ChartBotPnl;
  /**
   * The Simulation's forecast: while it is passed, the Forecasting fly-out of the left toolbar
   * lists the Forecast row, the forecast bar docks under the chart pane, the chart draws the
   * path and the start mark, the Replay toggle is hidden, and the interval menu and the date
   * ranges offer only the intervals `isTimeframeAllowed` accepts. With a drawn path its bars are
   * candles in the chart data (`useForecastSource`), so the chart scrolls, zooms and shows the
   * crosshair over them; the last price mark is hidden while they are shown.
   */
  forecast?: ChartForecastProps;
  /** The chart's timeframe and bar-replay state, on mount and on every change. */
  onViewChange?: (view: ChartViewState) => void;
  /**
   * A message for the user (for example Go to on a date before the data). The chart shows
   * no pop-up of its own: the consumer shows the notice with its own notifications.
   */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * A drawing storage read or write failed (for example the browser storage is full). The
   * drawings on the chart stay; the consumer tells the user with its own notifications.
   */
  onDrawingStorageError?: (error: DrawingStorageError) => void;
  /**
   * The app's symbol search at item 2 of the top toolbar (for example the kit `SymbolPicker`
   * dialog). The chart owns its open state: the symbol name, a letter typed on the chart
   * (`features.typeToSearch`) and the legend's symbol name open it. Without it the symbol name
   * is plain text. Not used while `features.symbolName` is off.
   */
  renderSymbolSearch?: (state: KLineChartSymbolSearchState) => ReactNode;
  /**
   * The app's favourite markets, the list its own market picker stars: the compare picker
   * shows the same stars and a Favorites tab. Without it the compare picker has no stars.
   */
  symbolFavorites?: KLineChartSymbolFavorites;
  /**
   * Create alert: the toolbar's Alert button (at the last close), Alt+A (at the crosshair over
   * the price pane, else the last close) and the Plus menu's "Add alert" row. The app opens its
   * alert form and shows its own messages. Without it there is no Alert button.
   */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /**
   * The consumer's rows of the Plus menu on the price axis (the trade page's order rows). A row
   * with a `shortcut` (keys joined by "+", as "Shift+C") also runs from that key while the Plus
   * button shows, at the button's price, as a click on it would.
   */
  plusMenuItems?: (
    request: KLineChartPlusMenuRequest
  ) => readonly ActionMenuEntry[];
  /** The price of the Plus button while it shows; `null` when it hides. */
  onHoverPriceChange?: (price: number | null) => void;
  /**
   * The consumer's trading keys (the trade page's order keys and amount presets): the Keyboard
   * shortcuts dialog lists them under Trading. Without it there is no Trading section.
   */
  tradingShortcuts?: readonly KLineChartTradingShortcut[];
  /**
   * The layout the chart is in: while it holds another chart, bar replay offers "Replay on ▸
   * Current chart / All charts".
   */
  layoutId?: string;
};

/** The Settings dialog of a chart: open on a tab, or closed. */
type SettingsDialogState = { open: boolean; tab: ChartSettingsTab };
const SETTINGS_CLOSED: SettingsDialogState = { open: false, tab: "symbol" };
/** The app's symbol search: open with the text typed on the chart, or closed. */
type SymbolSearchState = { open: boolean; query: string };
const SYMBOL_SEARCH_CLOSED: SymbolSearchState = { open: false, query: "" };

/** A klinecharts instance with the symbol, price precision and query client it was made for. */
type ChartInstance = {
  chart: Chart;
  symbolKey: string;
  pricePrecision: number;
  queryClient: QueryClient;
};

const NO_POSITIONS: readonly BacktestRunPositionSchema[] = [];
const NO_INDICATORS: readonly BacktestRunIndicatorSchema[] = [];
const NO_PNL_SERIES_SETTINGS: ReadonlyMap<string, PnlSeriesSettingsEntry> =
  new Map();
const BACKTEST_PNL_ID = "backtest_pnl";
const BACKTEST_PNL_PANE_ID = "backtest_pnl_pane";
/** Marks the legend layer, so a screenshot draws its rows (`captureChart`). */
const LEGEND_LAYER_PROPS = { [CHART_LEGEND_ATTRIBUTE]: "" };

/**
 * The indicator restore and the indicator lock are not user changes: they record no undo
 * entry. The pane double-click uses the operations on the chart's undo history
 * (`KLineChartHeaderControls`).
 */
function noUndo() {}

function convertTimeframeToPeriod(timeframeSeconds: number): Period {
  const { unit, span } = resolveTimeframeSpan(timeframeSeconds);
  return { type: unit.periodType, span };
}

/**
 * The chart. `children` are its live parts (positions, orders, alerts, QuickAdd): they are
 * not mounted while a bar replay runs, together with the realtime feeds and the order book.
 * The layers of `backtestRun` and `botPnl` stay mounted.
 */
export function KLineChart({
  chartSettingName,
  supportedTimeframes: sourceTimeframes,
  token,
  children,
  timeEndLoader,
  height = 300,
  enableRealTime = true,
  chartInfo,
  onTimestampSelect,
  syncedTimestamp,
  features,
  replaySource,
  onReplayCursor,
  onScreenshot,
  backtestRun,
  botPnl,
  forecast,
  onViewChange,
  onNotice,
  onDrawingStorageError,
  renderSymbolSearch,
  symbolFavorites,
  onCreateAlert,
  plusMenuItems,
  onHoverPriceChange,
  tradingShortcuts,
  layoutId,
}: PropsWithChildren<Props>) {
  // The chart has no seconds intervals: the source's seconds timeframes are left out here,
  // so the interval menu, replay, loaders and the bottom toolbar never see them. The list
  // follows the values, not a new array of the same values.
  const sourceTimeframesKey = timeframesKey(sourceTimeframes);
  const supportedTimeframes = useMemo(
    () => chartTimeframes(timeframesOfKey(sourceTimeframesKey)),
    [sourceTimeframesKey]
  );
  const themeMode = "dark" as const;
  const rootRef = useRef<HTMLDivElement>(null);
  const chartEl = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const [cursorTime, setCursorTime] = useState<number | undefined>(undefined);
  const [cursorPrice, setCursorPrice] = useState<number | undefined>(undefined);
  /** The crosshair's price over the price pane (Alt+A); `null` without a crosshair there. */
  const crosshairPriceRef = useRef<number | null>(null);
  const crosshairPrice = useCallback(() => crosshairPriceRef.current, []);
  /** The crosshair's bar time (Quick search's cursor line lock); `null` without a crosshair. */
  const crosshairTimeRef = useRef<number | null>(null);
  const crosshairTime = useCallback(() => crosshairTimeRef.current, []);
  const [editIndicatorId, setEditIndicatorId] = useState<string | null>(null);
  /** Lock vertical cursor line by time (chart menu): the locked time (ms), or `null`. */
  const [lockedTime, setLockedTime] = useState<number | null>(null);
  /** The legend's eye on the symbol row: the candles, bars or area are drawn. */
  const [mainSeriesVisible, setMainSeriesVisible] = useState(true);
  /** The interval menu is open (the legend's interval opens it too). */
  const [intervalMenuOpen, setIntervalMenuOpen] = useState(false);
  /** Go to is open (the bottom toolbar's button, Alt+G and Quick search open it). */
  const [goToOpen, setGoToOpen] = useState(false);
  /** Quick search's rows, which the top toolbar publishes for the chart's command surface. */
  const [quickSearchCommands] = useState(createChartQuickSearchSlot);
  const [chartInstance, setChartInstance] = useState<ChartInstance | null>(
    null
  );
  /** Open time (ms) of the newest bar a running bar replay shows; `null` without a replay. */
  const [replayCursor, setReplayCursor] = useState<number | null>(null);
  const [replayStatus, setReplayStatus] =
    useState<ReplayState["status"]>("off");
  /**
   * The id of the run whose "Backtest PnL" was removed. A refetch of the same run keeps it
   * removed; it is cleared while no run is shown, so the next run shows it again.
   */
  const [pnlRemovedForRun, setPnlRemovedForRun] = useState<number | null>(null);
  if (backtestRun === undefined && pnlRemovedForRun !== null) {
    setPnlRemovedForRun(null);
  }
  /**
   * The chart has shown its run since it mounted. That run's layers mount after the first
   * paint, when the chart may have its bars and have restored its saved drawings already; they
   * stack at the overlay count taken where they mounted with the chart (`runArrivalCount`), so
   * below the drawings, as when drawn first, and the session breaks and price levels that came
   * before them stack above them, as then. A run that comes to the mounted chart later stacks
   * above the drawings there. Cleared while no run is shown.
   */
  const [runFromMount, setRunFromMount] = useState(backtestRun !== undefined);
  if (backtestRun === undefined && runFromMount) {
    setRunFromMount(false);
  }
  /** The overlay count the run shown from mount arrives with (`KLineChartRunArrivalCount`). */
  const runArrivalCount = useRef<RunArrivalCount | null>(null);
  /** The "Backtest PnL" lines hidden in its settings; kept for the next run. */
  const [runPnlSettings, setRunPnlSettings] = useState<PnlSeriesSettings>(
    DEFAULT_PNL_SERIES_SETTINGS
  );
  const chartRef = useRef<Chart | null>(null);
  const onTimestampSelectRef =
    useRef<typeof onTimestampSelect>(onTimestampSelect);
  const queryClient = useQueryClient();
  const [chartHeight, setChartHeight] = useState(height);

  const {
    drawings,
    chartType,
    priceScale,
    screenshot,
    compare,
    replay,
    typeToSearch,
    symbolName,
  } = resolveChartFeatures(features, true);
  const resolvedFeatures = useMemo<KLineChartFeatures>(
    () => ({
      drawings,
      chartType,
      priceScale,
      screenshot,
      compare,
      replay,
      typeToSearch,
      symbolName,
    }),
    [
      drawings,
      chartType,
      priceScale,
      screenshot,
      compare,
      replay,
      typeToSearch,
      symbolName,
    ]
  );
  // The app's symbol search renders in the toolbar's symbol name: without the name there is
  // no symbol search (the legend's name and a typed letter do not open it).
  const symbolSearchRender = symbolName ? renderSymbolSearch : undefined;

  const [settings, setSettings] = useState(() =>
    loadChartSettings(chartSettingName)
  );
  /** The Settings dialog, and its draft the chart shows while it is open (live preview). */
  const [settingsDialog, setSettingsDialog] =
    useState<SettingsDialogState>(SETTINGS_CLOSED);
  const [settingsDraft, setSettingsDraft] = useState<ChartSettings | null>(
    null
  );
  const [symbolSearch, setSymbolSearch] =
    useState<SymbolSearchState>(SYMBOL_SEARCH_CLOSED);
  // Another settings name (a consumer that switches the symbol without a remount) shows that
  // name's settings at once, with the dialogs of the previous one closed.
  const [settingsSource, setSettingsSource] = useState(chartSettingName);
  if (settingsSource !== chartSettingName) {
    setSettingsSource(chartSettingName);
    setSettings(loadChartSettings(chartSettingName));
    setSettingsDialog(SETTINGS_CLOSED);
    setSettingsDraft(null);
    setSymbolSearch(SYMBOL_SEARCH_CLOSED);
    setEditIndicatorId(null);
  }
  // A backtest replay runs on the run's timeframe. A stored timeframe the source neither has
  // nor builds falls back without being persisted.
  const timeframeLocked = replaySource !== undefined && replayStatus !== "off";
  const timeframe = timeframeLocked
    ? replaySource.timeframe
    : resolveIntervalTimeframe(settings.timeframe, supportedTimeframes);
  const effectiveSettings = useMemo(
    () =>
      effectiveChartSettings(
        settingsDialogPreview(settings, settingsDraft),
        timeframe,
        {
          chartType,
          priceScale,
          compare,
        }
      ),
    [settings, settingsDraft, timeframe, chartType, priceScale, compare]
  );
  const tokenSymbolKey = token?.symbol_key;
  const tokenMarketDataSymbolKey =
    token?.market_data_symbol_key ?? tokenSymbolKey;
  const tokenPricePrecision = token?.price_precision ?? 8;
  // The chart the hooks and layers work on. A new symbol or price precision makes the init
  // effect dispose the instance, and React runs that disposal before the setups of the same
  // commit: from that render on the instance is not handed out, so no setup works on it disposed.
  const chartStore =
    chartInstance !== null &&
    chartInstance.symbolKey === tokenSymbolKey &&
    chartInstance.pricePrecision === tokenPricePrecision &&
    chartInstance.queryClient === queryClient
      ? chartInstance.chart
      : null;

  const compact = isCompactChartWidth(useElementWidth(rootRef));
  const hotkeysEnabled = useActiveChart(rootRef, chartStore);
  const compareOn = compareActive(
    effectiveSettings.compare,
    tokenSymbolKey ?? "",
    effectiveSettings.chartType
  );
  const chartTheme = useMemo(
    () => readChartTheme(chartStore?.getDom() ?? null),
    [chartStore]
  );
  // The legend's symbol row: the symbol's name and source; the tick size for the chart types.
  const symbol = useSymbolKeyFromAll(tokenSymbolKey) ?? null;
  // The bars are live as the data loader's realtime merge is (`KLineDataLoader`), and no bar
  // replay runs: the countdown then goes on while a quiet market has no new bar.
  const subscribeTrade = useSubscribeTrade();
  const barsLive =
    enableRealTime && subscribeTrade !== undefined && replayCursor === null;
  // The main series with its in-pane high and low marks, the price-mark texts, the price scale
  // and its Auto. The legend's eye hides the main-series indicator of the painted chart types.
  const display = useChartDisplay(
    chartStore,
    {
      chartType: effectiveSettings.chartType,
      priceScale: effectiveSettings.priceScale,
      // The symbol's own precision: Settings → Symbol → Precision only changes the labels.
      pricePrecision: tokenPricePrecision,
      compareActive: compareOn,
      chartStyles: effectiveSettings.chartStyles,
      mainSeriesVisible,
      highLowMarks: effectiveSettings.display.highLowMarks,
      scale: effectiveSettings.scale,
      timeframe,
      live: barsLive,
      ...(symbol === null ? {} : { symbolName: symbol.symbol }),
      settingsName: chartSettingName,
      settingsPreview: settingsDraft !== null,
      symbolKey: tokenSymbolKey ?? "",
      resetKey: `${tokenSymbolKey ?? ""}|${effectiveSettings.chartType}|${timeframe}`,
    },
    chartTheme
  );
  const priceScaleAuto = display.auto;
  // Reset chart view (navigation button, Alt+R) turns Auto of the price axis on again.
  const resetPriceScale = useCallback(() => {
    priceScaleAuto?.auto.setAuto(CANDLE_PANE_ID, true);
  }, [priceScaleAuto]);

  // Settings → Canvas: grid, crosshair and pane separators (the margins apply themselves).
  const canvasStyles = useCanvasStyles(
    chartStore,
    effectiveSettings.canvas,
    chartTheme
  );
  // The Simulation's forecast candles for the data loader (`ForecastSourceContext`, so new
  // candles leave the memoized top toolbar out); the price marks read it too.
  const forecastSource = useForecastSource({
    forecast: forecast ?? null,
    timeframe,
    chartType: effectiveSettings.chartType,
    dataSymbolKey: tokenMarketDataSymbolKey,
    onNotice,
  });
  const forecastShown = forecastSource !== null;
  // The chart's styles: the legend without canvas tooltips, the chart type's
  // candles (hidden with the legend's eye, with their price marks), the price marks, Settings →
  // Canvas and the crosshair lines of the Cursors group. `setStyles(themeMode)` merges the
  // whole preset, so it runs first and the composed styles go on top in the same effect.
  const composedStyles = useMemo(
    () =>
      composeChartStyles({
        chartType: effectiveSettings.chartType,
        chartStyles: effectiveSettings.chartStyles,
        mainSeriesVisible,
        scale: effectiveSettings.scale,
        timeframe,
        canvas: canvasStyles,
        cursor: effectiveSettings.drawings.cursor,
        theme: chartTheme,
        forecastShown,
      }),
    [
      effectiveSettings.chartType,
      effectiveSettings.chartStyles,
      mainSeriesVisible,
      effectiveSettings.scale,
      timeframe,
      canvasStyles,
      effectiveSettings.drawings.cursor,
      chartTheme,
      forecastShown,
    ]
  );
  useEffect(() => {
    if (chartStore === null) {
      return;
    }
    chartStore.setStyles(themeMode);
    chartStore.setStyles(composedStyles);
  }, [chartStore, themeMode, composedStyles]);

  // Settings → Symbol → Precision; "default" is the symbol's own.
  const { precision } = effectiveSettings.symbol;
  const pricePrecision =
    precision === "default" ? tokenPricePrecision : precision;
  const pricePrecisionRef = useRef(pricePrecision);
  useEffect(() => {
    pricePrecisionRef.current = pricePrecision;
  }, [pricePrecision]);

  const fullscreen = useFullscreen(onNotice);

  const { timeScale } = effectiveSettings;
  const lockIndicators = effectiveSettings.drawings.lockIndicators;
  const paneOperations = useMemo(
    () =>
      chartStore === null
        ? null
        : indicatorOperations({
            chart: chartStore,
            store: chartSettingsIndicatorStore(chartSettingName),
            push: noUndo,
          }),
    [chartStore, chartSettingName]
  );
  useEffect(() => {
    paneOperations?.setLocked(lockIndicators);
  }, [paneOperations, lockIndicators]);
  // Every settings write gives a new settings object: the time axis is set again only when
  // one of its values changes (each call lays the chart out again).
  const { timezone, sessionBreaks, dateFormat, hours, dayOfWeek } = timeScale;
  useEffect(() => {
    if (chartStore !== null) {
      applyTimeScaleSettings(chartStore, {
        timezone,
        sessionBreaks,
        dateFormat,
        hours,
        dayOfWeek,
      });
    }
  }, [chartStore, timezone, sessionBreaks, dateFormat, hours, dayOfWeek]);
  useWheelModifiers({ chart: chartStore, enabled: true });
  // A resize keeps the space right of the last bar, also after a layout too narrow for it (the
  // phone width while the sidebar margin animates away, the compact trade page's closed chart).
  useViewKeptOnResize(chartStore);
  // The panes share the chart's height; the price pane keeps the largest part.
  usePaneStretch(chartStore);
  useSessionBreaks({
    chart: chartStore,
    enabled: sessionBreaks,
    timeframe,
    timeZone: timezone,
  });

  useEffect(() => {
    onTimestampSelectRef.current = onTimestampSelect;
  }, [onTimestampSelect]);

  useEffect(() => {
    const container = chartEl.current;
    if (!tokenSymbolKey || container === null) {
      return;
    }

    // The preset at once; the style effect applies it again under the composed styles. Every
    // pane, the price pane included, fits its pane buttons (`PANE_MIN_HEIGHT`).
    const chart = init(container, {
      styles: themeMode,
      decimalFold: {
        threshold: tokenPricePrecision,
      },
      layout: { pane: { minHeight: PANE_MIN_HEIGHT } },
    });
    chartRef.current = chart;
    setChartInstance(
      chart === null
        ? null
        : {
            chart,
            symbolKey: tokenSymbolKey,
            pricePrecision: tokenPricePrecision,
            queryClient,
          }
    );

    if (!chart) {
      return;
    }

    chart.setSymbol({
      ticker: tokenSymbolKey,
      pricePrecision: pricePrecisionRef.current,
      volumePrecision: 2,
    });
    chart.setPeriod(convertTimeframeToPeriod(timeframe));
    // A time-axis label near either end shows whole or not at all, never cut by the axis.
    keepTimeAxisLabelsWhole(chart);
    const emitCursorSync = (cursor: SyncedCursor | null) => {
      onTimestampSelectRef.current?.(cursor);
    };

    let syncRafId: number | undefined;
    let pendingCursor: SyncedCursor | null | undefined;
    let lastEmittedTimestamp: number | undefined;
    let lastEmittedPrice: number | null | undefined;

    // At most one cursor a frame; a new bar or a new price is sent, so the other charts'
    // horizontal line follows the price within a bar.
    const scheduleEmitCursorSync = (cursor: SyncedCursor | null) => {
      pendingCursor = cursor;
      if (syncRafId === undefined) {
        syncRafId = requestAnimationFrame(() => {
          syncRafId = undefined;
          if (pendingCursor !== undefined) {
            const newTs = pendingCursor?.timestamp;
            const newPrice = pendingCursor?.price;
            if (
              newTs !== lastEmittedTimestamp ||
              newPrice !== lastEmittedPrice
            ) {
              lastEmittedTimestamp = newTs;
              lastEmittedPrice = newPrice;
              emitCursorSync(pendingCursor);
            }
            pendingCursor = undefined;
          }
        });
      }
    };

    // `price` is the candle pane's price, `null` on another pane.
    const syncTimestamp = (
      timestamp: number | undefined,
      price: number | null
    ) => {
      if (!timestamp) {
        return;
      }

      scheduleEmitCursorSync({
        timestamp,
        price,
        source: chartSettingName,
      });
    };

    // The crosshair position, converted on the pane it is on.
    const syncCrosshair = (
      x: number,
      y: number,
      paneId: string | undefined
    ) => {
      const converted = chart.convertFromPixel(
        [{ x, y }],
        paneId ? { paneId } : undefined
      );
      const point = Array.isArray(converted) ? converted[0] : converted;
      const value = point?.value;
      const time = point?.timestamp;
      crosshairPriceRef.current =
        paneId === CANDLE_PANE_ID &&
        value !== undefined &&
        Number.isFinite(value)
          ? value
          : null;
      crosshairTimeRef.current =
        time !== undefined && Number.isFinite(time) ? time : null;
      syncTimestamp(point?.timestamp, crosshairPriceRef.current);
    };

    // The library passes the crosshair untyped: read only what is checked here.
    chart.subscribeAction("onCrosshairChange", (crosshair) => {
      if (
        typeof crosshair !== "object" ||
        crosshair === null ||
        !("x" in crosshair) ||
        typeof crosshair.x !== "number" ||
        !("y" in crosshair) ||
        typeof crosshair.y !== "number"
      ) {
        crosshairPriceRef.current = null;
        crosshairTimeRef.current = null;
        return;
      }
      syncCrosshair(
        crosshair.x,
        crosshair.y,
        "paneId" in crosshair && typeof crosshair.paneId === "string"
          ? crosshair.paneId
          : undefined
      );
    });

    // The stored indicators, each in its pane, pin, visual order and Style tab values. The
    // legend's rows hide, edit and remove them (`ChartLegend`).
    indicatorOperations({
      chart,
      store: chartSettingsIndicatorStore(chartSettingName),
      push: noUndo,
      styleOf: indicatorStyleOf(chart),
    }).restore();

    const handleResize = () => {
      chart.resize();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // Browsers can pause canvas rendering while this tab is hidden.
        chart.resize();
      }
    };

    const handleMouseLeave = () => {
      crosshairPriceRef.current = null;
      crosshairTimeRef.current = null;
      setCursorTime(undefined);
      setCursorPrice(undefined);
      scheduleEmitCursorSync(null);
    };

    // Listen to window resize
    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    container.addEventListener("mouseleave", handleMouseLeave);

    // Listen to container resize (for parent component resizes)
    const resizeObserver = new ResizeObserver(() => {
      chart.resize();
    });
    resizeObserver.observe(container);

    return () => {
      if (syncRafId !== undefined) {
        cancelAnimationFrame(syncRafId);
      }
      dispose(chart);
      chartRef.current = null;
      setChartInstance(null);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      container.removeEventListener("mouseleave", handleMouseLeave);
      resizeObserver.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, tokenSymbolKey, tokenPricePrecision, themeMode]);

  // The synced lines follow another chart's crosshair. `null` (the pointer left that chart) and
  // this chart's own crosshair draw none. Another settings name or symbol clears them, the
  // edited indicator and the locked cursor line, also when the synced crosshair changes in the
  // same render. Set while rendering, when one of these props changes.
  const [cursorSource, setCursorSource] = useState({
    syncedTimestamp,
    chartSettingName,
    tokenSymbolKey,
  });
  if (
    cursorSource.syncedTimestamp !== syncedTimestamp ||
    cursorSource.chartSettingName !== chartSettingName ||
    cursorSource.tokenSymbolKey !== tokenSymbolKey
  ) {
    setCursorSource({ syncedTimestamp, chartSettingName, tokenSymbolKey });
    if (
      cursorSource.chartSettingName !== chartSettingName ||
      cursorSource.tokenSymbolKey !== tokenSymbolKey
    ) {
      setCursorTime(undefined);
      setCursorPrice(undefined);
      setEditIndicatorId(null);
      setLockedTime(null);
    } else if (syncedTimestamp !== undefined) {
      const synced =
        syncedTimestamp !== null && syncedTimestamp.source !== chartSettingName
          ? syncedTimestamp
          : null;
      setCursorTime(synced?.timestamp);
      setCursorPrice(synced?.price ?? undefined);
    }
  }

  useEffect(() => {
    chartRef.current?.setPeriod(convertTimeframeToPeriod(timeframe));
  }, [timeframe]);

  // A changed precision sets the symbol again (klinecharts reloads the bars with it).
  useEffect(() => {
    const current = chartStore?.getSymbol();
    if (
      chartStore === null ||
      current === null ||
      current === undefined ||
      current.pricePrecision === pricePrecision
    ) {
      return;
    }
    chartStore.setSymbol({ ...current, pricePrecision });
  }, [chartStore, pricePrecision]);

  useEffect(() => {
    const handleSettingsUpdated = (
      event: WindowEventMap["klinechart:settings-updated"]
    ) => {
      // Unchanged fields keep their objects, so a write that changes one field re-renders only
      // what reads it, and an equal reload renders nothing.
      if (event.detail.name === chartSettingName) {
        setSettings((previous) =>
          retainEqualSettings(previous, loadChartSettings(chartSettingName))
        );
      }
    };
    window.addEventListener(
      "klinechart:settings-updated",
      handleSettingsUpdated
    );
    return () =>
      window.removeEventListener(
        "klinechart:settings-updated",
        handleSettingsUpdated
      );
  }, [chartSettingName]);

  // The canvas gets the height the top toolbar and the bottom toolbar leave (200 px minimum).
  useEffect(() => {
    const rows = [controlsRef.current, bottomBarRef.current].flatMap(
      (element) => (element === null ? [] : [element])
    );
    const updateChartHeight = () => {
      const rowsHeight = rows.reduce(
        (total, element) => total + element.clientHeight,
        0
      );
      setChartHeight(Math.max(height - rowsHeight, 200));
    };

    updateChartHeight();

    // Observe the rows' size changes (when content is added/removed)
    const resizeObserver = new ResizeObserver(() => {
      updateChartHeight();
    });
    rows.forEach((element) => resizeObserver.observe(element));
    return () => resizeObserver.disconnect();
  }, [height]);

  // A replay shows nothing after its cursor: a synced cursor from another chart past it is
  // not drawn, and neither are drawings with a point after it.
  const syncedTime =
    cursorTime !== undefined &&
    (replayCursor === null || cursorTime <= replayCursor)
      ? cursorTime
      : undefined;
  const replayActive = replayCursor !== null;
  const replayOn = replayStatus !== "off";

  const chartTypeTimeBased = forecastTimeBased(effectiveSettings.chartType);

  useEffect(() => {
    onViewChange?.({ timeframe, replay: replayOn, chartTypeTimeBased });
  }, [onViewChange, timeframe, replayOn, chartTypeTimeBased]);

  // A run with a replay source shows what it held at the replay cursor, with nothing after it.
  const runReplay = backtestRun?.replay;
  const shownRun = useMemo(
    () =>
      runReplay !== undefined && replayCursor !== null
        ? runReplay.at(replayCursor)
        : backtestRun,
    [backtestRun, runReplay, replayCursor]
  );
  const runId = backtestRun?.id;
  const removeRunPnl = useCallback(
    () => setPnlRemovedForRun(runId ?? null),
    [runId]
  );
  const addRunPnl = useCallback(() => setPnlRemovedForRun(null), []);
  const runPnlSeries =
    runId !== undefined && pnlRemovedForRun !== runId
      ? shownRun?.pnl_series
      : undefined;
  const runPnlShown = runPnlSeries !== undefined;
  // The Indicators dialog lists "Backtest PnL" while the chart shows a run with PnL data.
  const runPnlEntry = useMemo(
    () =>
      backtestRun?.pnl_series === undefined
        ? undefined
        : { shown: runPnlShown, onAdd: addRunPnl },
    [backtestRun?.pnl_series, runPnlShown, addRunPnl]
  );
  // Order info opened on one set of trading layers (the live `children` or a run) closes
  // when the chart switches to another.
  const tradingLayers =
    backtestRun !== undefined
      ? "run"
      : children === null || children === undefined
        ? "none"
        : "live";
  // The settings dialog of "Backtest PnL" edits its lines here; that of each "Bot PnL" line
  // edits its lines through the consumer, and the legend's Move to its pane.
  const pnlSeriesSettings = useMemo(() => {
    const entries: [string, PnlSeriesSettingsEntry][] = [];
    if (runPnlShown) {
      entries.push([
        BACKTEST_PNL_ID,
        {
          kind: "run",
          name: BACKTEST_PNL_INDICATOR,
          settings: runPnlSettings,
          onChange: setRunPnlSettings,
        },
      ]);
    }
    if (botPnl !== undefined) {
      const { lines, onSettingsChange, onPaneChange } = botPnl;
      lines.forEach((line) => {
        entries.push([
          botPnlIndicatorId(line.id),
          {
            kind: "report",
            name: botPnlLegendName(line.name),
            settings: botPnlSettingsOf(line.settings),
            onChange: (settings) => onSettingsChange(line.id, settings),
            pane: line.pane,
            onPaneChange: (pane) => onPaneChange(line.id, pane),
          },
        ]);
      });
    }
    return entries.length === 0 ? NO_PNL_SERIES_SETTINGS : new Map(entries);
  }, [botPnl, runPnlShown, runPnlSettings]);

  // The legend's Remove on a PnL series: "Backtest PnL" here, a "Bot PnL" line through the
  // consumer.
  const removePnlSeries = useCallback(
    (indicatorId: string) => {
      if (indicatorId === BACKTEST_PNL_ID) {
        removeRunPnl();
        return;
      }
      const line = botPnl?.lines.find(
        ({ id }) => botPnlIndicatorId(id) === indicatorId
      );
      if (line !== undefined) {
        botPnl?.onRemove(line.id);
      }
    },
    [botPnl, removeRunPnl]
  );
  const openIntervalMenu = useCallback(() => setIntervalMenuOpen(true), []);
  const openSettings = useCallback(
    (tab: ChartSettingsTab) => setSettingsDialog({ open: true, tab }),
    []
  );
  const openSymbolSettings = useCallback(
    () => openSettings("symbol"),
    [openSettings]
  );
  const openScaleSettings = useCallback(
    () => openSettings("scales"),
    [openSettings]
  );
  const headerSettingsDialog = useMemo<HeaderSettingsDialog>(
    () => ({
      open: settingsDialog.open,
      tab: settingsDialog.tab,
      onOpen: openSettings,
      onClose: () =>
        setSettingsDialog((current) => ({ ...current, open: false })),
      onPreview: setSettingsDraft,
    }),
    [settingsDialog, openSettings]
  );
  const headerSymbolSearch = useMemo<HeaderSymbolSearch | undefined>(
    () =>
      symbolSearchRender === undefined
        ? undefined
        : {
            render: symbolSearchRender,
            open: symbolSearch.open,
            query: symbolSearch.query,
            onOpenChange: (open, query) =>
              setSymbolSearch(open ? { open, query } : SYMBOL_SEARCH_CLOSED),
          },
    [symbolSearchRender, symbolSearch]
  );
  const openSymbolSearch = useCallback(
    () => setSymbolSearch({ open: true, query: "" }),
    []
  );
  // The left drawing toolbar: Main menu → Drawings panel; hidden on compact charts by default.
  const showDrawingsPanel = drawingsPanelVisible(
    effectiveSettings.drawings,
    compact
  );
  // The Simulation's forecast: the Forecast row of the left toolbar and the favourites bar
  // (it continues a drawn path; disabled on price-based chart types), and the intervals the
  // interval menu and the date ranges offer.
  // Memoized on the spec, the only part it reads: the memoized drawing toolbar keeps its props
  // across chart renders, also when a result hands the chart new forecast bars.
  const forecastSpec = forecast?.spec;
  const forecastToolbar = useMemo(
    () =>
      forecastToolbarState(
        forecastSpec === undefined ? undefined : { spec: forecastSpec },
        effectiveSettings.chartType
      ),
    [forecastSpec, effectiveSettings.chartType]
  );
  const isTimeframeAllowed = forecast?.isTimeframeAllowed;
  // The forecast bar's parts of the forecast: new forecast bars (a result) leave it out.
  const forecastChange = forecast?.onChange;
  const forecastClear = forecast?.onClear;
  const forecastBarForecast = useMemo(
    () =>
      forecastSpec === undefined ||
      forecastChange === undefined ||
      forecastClear === undefined
        ? undefined
        : {
            spec: forecastSpec,
            onChange: forecastChange,
            onClear: forecastClear,
          },
    [forecastSpec, forecastChange, forecastClear]
  );
  // The price-axis corner, its right-click menu and Quick search's price-axis rows.
  const priceScaleCorner = useMemo<ViewportPriceScaleCorner | undefined>(
    () =>
      priceScale
        ? {
            name: chartSettingName,
            compareActive: compareOn,
            timeframe,
            onMoreSettings: openScaleSettings,
            compare,
          }
        : undefined,
    [
      priceScale,
      chartSettingName,
      compareOn,
      timeframe,
      openScaleSettings,
      compare,
    ]
  );
  const openGoTo = useCallback(() => setGoToOpen(true), []);
  // The memoized toolbars keep their props across chart renders that do not change these.
  const closeIndicatorSettings = useCallback(
    () => setEditIndicatorId(null),
    []
  );
  const intervalMenu = useMemo(
    () => ({ open: intervalMenuOpen, onOpenChange: setIntervalMenuOpen }),
    [intervalMenuOpen]
  );
  const cursorLock = useMemo(
    () => ({ lockedTime, onLockedTimeChange: setLockedTime }),
    [lockedTime]
  );
  const goTo = useMemo(
    () => ({ open: goToOpen, onOpenChange: setGoToOpen }),
    [goToOpen]
  );

  return (
    <KLineChartMarketDecisionProvider
      symbolKey={tokenSymbolKey}
      marketDataSymbolKey={tokenMarketDataSymbolKey}
      enabled={enableRealTime && !replayActive}
    >
      <ChartSettingsContext.Provider value={effectiveSettings}>
        <SymbolKeyContext.Provider value={tokenSymbolKey ?? ""}>
          <ChartContext.Provider value={chartStore}>
            <PriceScaleAutoContext.Provider value={priceScaleAuto}>
              <DisplayItemsProvider>
                <UndoProvider>
                  <DrawingSessionProvider
                    settingsName={chartSettingName}
                    drawingsEnabled={drawings}
                    hotkeysEnabled={hotkeysEnabled}
                    hideAfter={replayCursor}
                    layoutId={layoutId ?? null}
                    timeframe={timeframe}
                    tickSize={symbol?.price_tick_size ?? null}
                    onStorageError={onDrawingStorageError}
                    onNotice={onNotice}
                    fieldTables={DRAWING_FIELD_TABLES}
                  >
                    <ReplayProvider
                      enabled={replay}
                      timeframe={timeframe}
                      hotkeysEnabled={hotkeysEnabled}
                      range={
                        replaySource === undefined
                          ? null
                          : {
                              start: replaySource.start,
                              end: replaySource.end,
                            }
                      }
                      onCursorChange={(cursor) => {
                        setReplayCursor(cursor);
                        onReplayCursor?.(cursor);
                      }}
                      onStatusChange={setReplayStatus}
                      settingsName={chartSettingName}
                      supportedTimeframes={supportedTimeframes}
                      forecast={forecast !== undefined}
                      {...(layoutId === undefined ? {} : { layoutId })}
                      {...(tokenMarketDataSymbolKey === undefined
                        ? {}
                        : { dataSymbolKey: tokenMarketDataSymbolKey })}
                    >
                      <PositionInfoPopover key={tradingLayers} />
                      <KLineChartCommandSurface
                        chartSettingName={chartSettingName}
                        layoutId={layoutId ?? null}
                        features={resolvedFeatures}
                        timeframe={timeframe}
                        supportedTimeframes={supportedTimeframes}
                        timeframeLocked={timeframeLocked}
                        isTimeframeAllowed={isTimeframeAllowed}
                        priceTickSize={symbol?.price_tick_size ?? null}
                        dataSymbolKey={tokenMarketDataSymbolKey}
                        timeEndLoader={timeEndLoader}
                        quickSearch={quickSearchCommands}
                        onScreenshot={onScreenshot}
                        onNotice={onNotice}
                        onDrawingStorageError={onDrawingStorageError}
                        onResetPriceScale={resetPriceScale}
                      />
                      <KLineChartForecast
                        forecast={forecast ?? null}
                        onNotice={onNotice}
                      />
                      {tokenMarketDataSymbolKey ? (
                        // The lower-timeframe bars of the volume profiles, from the bars the
                        // chart loads (the market-data key); none at or after the run's end.
                        <DrawingDataLoader
                          symbolKey={tokenMarketDataSymbolKey}
                          timeframe={timeframe}
                          supportedTimeframes={supportedTimeframes}
                          timeEndLoader={timeEndLoader}
                        />
                      ) : null}
                      {backtestRun !== undefined && shownRun !== undefined ? (
                        // A run's layers mount one painted frame after the chart that takes the
                        // run, in a task of their own; a run that replaces another updates them.
                        // A run shown from mount gets its overlay count taken here, where they
                        // mounted with the chart.
                        <>
                          {runFromMount ? (
                            <KLineChartRunArrivalCount
                              countRef={runArrivalCount}
                            />
                          ) : null}
                          <MountAfterPaint>
                            <KLineChartBacktestPositions
                              positions={shownRun.positions ?? NO_POSITIONS}
                              onNotice={onNotice}
                              arrivalCountRef={runArrivalCount}
                            />
                            <KLineChartIndicators
                              indicators={
                                backtestRun.indicators ?? NO_INDICATORS
                              }
                            />
                            {runPnlSeries !== undefined ? (
                              <KLineChartPnlSeries
                                id={BACKTEST_PNL_ID}
                                kind="run"
                                paneId={BACKTEST_PNL_PANE_ID}
                                series={runPnlSeries}
                                settings={runPnlSettings}
                              />
                            ) : null}
                          </MountAfterPaint>
                        </>
                      ) : null}
                      {botPnl === undefined ? null : (
                        <KLineChartBotPnl botPnl={botPnl} />
                      )}
                      <PnlSeriesSettingsContext.Provider
                        value={pnlSeriesSettings}
                      >
                        {/* `isolate`: the chart's own stacking context. Its layers (library canvases
                            1 and 2, legend and buttons 10, drawing bars and pane separators 20)
                            order among themselves and never paint over the page, such as a
                            sticky app header. */}
                        <div
                          ref={rootRef}
                          className="isolate flex min-w-0 flex-col"
                        >
                          <div ref={controlsRef}>
                            <BacktestPnlEntryContext.Provider
                              value={runPnlEntry}
                            >
                              <ForecastSourceContext.Provider
                                value={forecastSource}
                              >
                                <KLineChartHeaderControls
                                  chart={chartStore}
                                  chartSettingName={chartSettingName}
                                  timeframe={timeframe}
                                  supportedTimeframes={supportedTimeframes}
                                  tokenSymbolKey={tokenSymbolKey}
                                  tokenMarketDataSymbolKey={
                                    tokenMarketDataSymbolKey
                                  }
                                  enableRealTime={enableRealTime}
                                  timeEndLoader={timeEndLoader}
                                  editIndicatorId={editIndicatorId}
                                  onEditIndicatorComplete={
                                    closeIndicatorSettings
                                  }
                                  onIndicatorSettings={setEditIndicatorId}
                                  features={resolvedFeatures}
                                  compact={compact}
                                  hotkeysEnabled={hotkeysEnabled}
                                  heikinAshi={
                                    effectiveSettings.chartType ===
                                    "heikin_ashi"
                                  }
                                  compareActive={compareOn}
                                  replayLoadBars={replaySource?.loadBars}
                                  timeframeLocked={timeframeLocked}
                                  onScreenshot={onScreenshot}
                                  priceTickSize={
                                    symbol?.price_tick_size ?? null
                                  }
                                  intervalMenu={intervalMenu}
                                  onNotice={onNotice}
                                  onResetPriceScale={resetPriceScale}
                                  cursorLock={cursorLock}
                                  onCreateAlert={onCreateAlert}
                                  crosshairPrice={crosshairPrice}
                                  crosshairTime={crosshairTime}
                                  {...(priceScaleCorner === undefined
                                    ? {}
                                    : { priceScaleCorner })}
                                  onGoTo={openGoTo}
                                  drawingForecast={forecastToolbar}
                                  onDrawingStorageError={onDrawingStorageError}
                                  symbolSearch={headerSymbolSearch}
                                  symbolFavorites={symbolFavorites}
                                  settingsDialog={headerSettingsDialog}
                                  fullscreen={fullscreen}
                                  isTimeframeAllowed={isTimeframeAllowed}
                                  tradingShortcuts={tradingShortcuts}
                                  quickSearchCommands={quickSearchCommands}
                                >
                                  {children}
                                </KLineChartHeaderControls>
                              </ForecastSourceContext.Provider>
                            </BacktestPnlEntryContext.Provider>
                          </div>
                          <div className="flex w-full flex-1">
                            {tokenSymbolKey && drawings && showDrawingsPanel ? (
                              // The drawing toolbar is as tall as the chart; in a short chart it
                              // scrolls its tools, with an arrow at each end (the kit Toolbar's
                              // `scroll`).
                              <div
                                className="flex shrink-0"
                                style={{ height: chartHeight }}
                              >
                                <DrawingToolbar
                                  forecast={forecastToolbar}
                                  onStorageError={onDrawingStorageError}
                                />
                              </div>
                            ) : null}
                            <KLineChartViewport
                              chartRef={chartEl}
                              chartHeight={chartHeight}
                              tokenPresent={Boolean(token)}
                              underlay={<SymbolWatermark symbol={symbol} />}
                              {...(priceScaleCorner === undefined
                                ? {}
                                : { priceScaleCorner })}
                              drawingSelection={{
                                compact,
                                settingsName: chartSettingName,
                                timeframe,
                                onNotice,
                                onStorageError: onDrawingStorageError,
                                fieldTables: DRAWING_FIELD_TABLES,
                              }}
                              contextMenu={{
                                settingsName: chartSettingName,
                                timeframe,
                                lockedTime,
                                onLockedTimeChange: setLockedTime,
                                onResetPriceScale: resetPriceScale,
                                onCreateAlert,
                                onNotice,
                                onOpenSettings: openSettings,
                                onIndicatorSettings: setEditIndicatorId,
                                onRemoveSeries: removePnlSeries,
                                // The drawing session's clipboard: Paste adds it.
                                onCopyIndicator: chartClipboard.copyIndicator,
                              }}
                              floating={
                                <>
                                  <div
                                    {...LEGEND_LAYER_PROPS}
                                    className="pointer-events-none absolute inset-0"
                                  >
                                    <ChartLegend
                                      settingsName={chartSettingName}
                                      symbol={symbol}
                                      dataSymbolKey={
                                        tokenMarketDataSymbolKey ?? null
                                      }
                                      timeframe={timeframe}
                                      supportedTimeframes={supportedTimeframes}
                                      mainSeriesVisible={mainSeriesVisible}
                                      onMainSeriesVisibleChange={
                                        setMainSeriesVisible
                                      }
                                      statusRows={chartInfo}
                                      {...(compare
                                        ? {
                                            paneRows: (paneId: string) => (
                                              <CompareLegendRows
                                                name={chartSettingName}
                                                paneId={paneId}
                                              />
                                            ),
                                          }
                                        : {})}
                                      {...(symbolSearchRender === undefined
                                        ? {}
                                        : {
                                            onSymbolSearch: openSymbolSearch,
                                          })}
                                      {...(timeframeLocked
                                        ? {}
                                        : {
                                            onIntervalMenu: openIntervalMenu,
                                          })}
                                      onOpenSettings={openSymbolSettings}
                                      onIndicatorSettings={setEditIndicatorId}
                                      onRemoveSeries={removePnlSeries}
                                      // The drawing session's clipboard: Ctrl+V pastes it.
                                      onCopyIndicator={
                                        chartClipboard.copyIndicator
                                      }
                                    />
                                  </div>
                                  <NavigationButtons
                                    visibility={
                                      effectiveSettings.canvas.navigationButtons
                                    }
                                    marginRightBars={
                                      effectiveSettings.canvas.marginRightBars
                                    }
                                    onResetPriceScale={resetPriceScale}
                                  />
                                  <ScrollToRealTimeButton />
                                  <DrawingPointerEffect />
                                  <DrawingHint />
                                  <FavoriteDrawingToolsBar
                                    forecast={forecastToolbar}
                                    onStorageError={onDrawingStorageError}
                                  />
                                  <KLineChartQuickAddButton
                                    onCreateAlert={onCreateAlert}
                                    plusMenuItems={plusMenuItems}
                                    onHoverPriceChange={onHoverPriceChange}
                                  />
                                </>
                              }
                            />
                            <KLineCrossSync
                              chart={chartStore}
                              selectedTime={syncedTime}
                              selectedPrice={cursorPrice}
                              fixedTime={lockedTime}
                              themeMode={themeMode}
                            />
                          </div>
                          <div ref={bottomBarRef}>
                            {tokenSymbolKey ? (
                              <>
                                {/* The Simulation's forecast bar, in the replay bar's place
                                    (the Simulation hides the replay). */}
                                {forecastBarForecast !== undefined &&
                                forecastToolbar !== undefined ? (
                                  <ForecastBar
                                    forecast={forecastBarForecast}
                                    toolbar={forecastToolbar}
                                    compact={compact}
                                    onStorageError={onDrawingStorageError}
                                  />
                                ) : null}
                                <ReplayBar compact={compact} />
                                <BottomToolbar
                                  chartSettingName={chartSettingName}
                                  timeframe={timeframe}
                                  supportedTimeframes={supportedTimeframes}
                                  timeframeLocked={timeframeLocked}
                                  dataSymbolKey={tokenMarketDataSymbolKey}
                                  timeEndLoader={timeEndLoader}
                                  compact={compact}
                                  hotkeysEnabled={hotkeysEnabled}
                                  isTimeframeAllowed={isTimeframeAllowed}
                                  onResetPriceScale={resetPriceScale}
                                  onNotice={onNotice}
                                  goTo={goTo}
                                />
                              </>
                            ) : null}
                          </div>
                        </div>
                      </PnlSeriesSettingsContext.Provider>
                    </ReplayProvider>
                  </DrawingSessionProvider>
                </UndoProvider>
              </DisplayItemsProvider>
            </PriceScaleAutoContext.Provider>
          </ChartContext.Provider>
        </SymbolKeyContext.Provider>
      </ChartSettingsContext.Provider>
    </KLineChartMarketDecisionProvider>
  );
}
