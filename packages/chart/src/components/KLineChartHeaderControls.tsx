import { memo, useMemo, useState, type ReactNode } from "react";
import type { Chart } from "klinecharts";
import {
  Toolbar,
  ToolbarSeparator,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import { KLineDataLoader } from "./KLineDataLoader";
import { KLineChartOrderBook } from "./KLineChartOrderBook";
import { KLineChartAlerts } from "./KLineChartAlerts";
import { TradingKLineChartControls } from "./TradingKLineChartControls";
import { intervalControlShown, intervalMenuInput } from "./intervalMenuOptions";
import { IndicatorSettingsDialog } from "./IndicatorSettingsDialog";
import { ChartMainMenu } from "./ChartMainMenu";
import { SymbolLabel } from "./SymbolLabel";
import { AlertButton } from "./AlertButton";
import { IndicatorsButton } from "./IndicatorsButton";
import { IndicatorsDialog } from "./IndicatorsDialog";
import { IndicatorFavoritesMenu } from "./IndicatorFavoritesMenu";
import { ChartQuickSearch } from "./ChartQuickSearch";
import { KLineChartPaneDoubleClick } from "./KLineChartPaneDoubleClick";
import type { ViewportPriceScaleCorner } from "./KLineChartViewport";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog";
import { TableViewDialog } from "./TableViewDialog";
import { useApplePlatform, useChartHotkeys } from "./useChartHotkeys";
import { KLineChartQuickSearchCommands } from "../agent/KLineChartQuickSearchCommands";
import type { ChartQuickSearchSlot } from "../agent/chartQuickSearchSlot";
import type { ChartQuickSearchInput } from "../agent/useChartQuickSearchCommands";
import { IntrabarDataLoader } from "../chartTypes/IntrabarDataLoader";
import { CompareDialog } from "../compare/CompareDialog";
import { KLineChartCompare } from "../compare/KLineChartCompare";
import { shortcutText, type ChartShortcutId } from "../constants/shortcuts";
import { useChartSettings } from "../context/chartSettings";
import {
  useKLineChartDataAdapter,
  useSubscribeMarketDecision,
} from "../context/dataAdapterContext";
import { canAggregateInterval } from "../data/customIntervals";
import { ChartTypeMenu } from "../display/ChartTypeMenu";
import { DisplayMenu } from "../display/DisplayMenu";
import { KLineChartPriceLevels } from "../display/KLineChartPriceLevels";
import { readPriceScaleMenuView } from "../display/PriceScaleCorner";
import { usePriceScaleHotkeys } from "../display/usePriceScaleHotkeys";
import type { DrawingStorageErrorHandler } from "../drawings/browserDrawingStorage";
import {
  drawingsPanelVisible,
  withDrawingsPanelVisible,
} from "../drawings/drawingSettings";
import type { DrawingToolbarForecast } from "../drawings/toolbarGroups";
import type { FullscreenState } from "../hooks/ui/useFullscreen";
import { useLabelsFit } from "../hooks/ui/useLabelsFit";
import { goToAvailable } from "../navigation/BottomToolbar";
import { KLineReplayDataLoader } from "../replay/KLineReplayDataLoader";
import { ReplayToggleButton } from "../replay/ReplayToggleButton";
import { useReplaySession } from "../replay/replayContext";
import { ScreenshotMenu } from "../screenshot/ScreenshotMenu";
import {
  ChartSettingsDialog,
  type ChartSettingsTab,
} from "../settings/ChartSettingsDialog";
import { UndoRedoButtons } from "../undo/UndoRedoButtons";
import { useUndoHotkeys } from "../undo/useUndoHotkeys";
import type { ChartSettings } from "../types/client/chart";
import type {
  KLineChartAlertRequest,
  KLineChartDataAdapter,
  KLineChartTradingShortcut,
} from "../types/client/dataAdapter";
import type { KLineChartFeatures } from "../types/client/features";
import type { KLineChartNotice } from "../types/client/notice";
import type { ChartScreenshotOutcome } from "../types/client/screenshot";
import type {
  KLineChartSymbolFavorites,
  KLineChartSymbolSearchState,
} from "../types/client/symbol";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { lastClosePrice } from "../utils/lastClosePrice";

/** The Settings dialog's state: the chart's, because the legend and the price corner open it too. */
export type HeaderSettingsDialog = {
  open: boolean;
  tab: ChartSettingsTab;
  onOpen: (tab: ChartSettingsTab) => void;
  onClose: () => void;
  /** The dialog's draft while it is open (live preview), `null` once it closes. */
  onPreview: (draft: ChartSettings | null) => void;
};

/** The app's symbol search: its state is the chart's (the legend's symbol name opens it too). */
export type HeaderSymbolSearch = {
  render: (state: KLineChartSymbolSearchState) => ReactNode;
  open: boolean;
  /** Text typed on the chart that opened it; `""` from the symbol button. */
  query: string;
  onOpenChange: (open: boolean, query: string) => void;
};

type Props = {
  chart: Chart | null;
  chartSettingName: string;
  timeframe: number;
  supportedTimeframes: readonly number[];
  tokenSymbolKey?: string;
  tokenMarketDataSymbolKey?: string;
  enableRealTime: boolean;
  timeEndLoader?: number;
  /** Live parts of the chart: not mounted while a bar replay runs. */
  children?: ReactNode;
  /** The indicator whose Settings dialog is open (`IndicatorSettingsDialog`), or `null`. */
  editIndicatorId: string | null;
  onEditIndicatorComplete: () => void;
  /** Opens an indicator's Settings dialog (a double-click on its series). */
  onIndicatorSettings: (indicatorId: string) => void;
  features: KLineChartFeatures;
  /**
   * A narrow chart: icon-only toolbar items, only the current interval inline, the drawings
   * panel starts hidden.
   */
  compact: boolean;
  /** Keyboard shortcuts of this chart are on (the active chart). */
  hotkeysEnabled: boolean;
  /** The chart type is Heikin Ashi: the data loaders transform the bars. */
  heikinAshi: boolean;
  /** A compare symbol is drawn: the price scale is percent. */
  compareActive: boolean;
  /** The bars of a bounded replay source (backtest replay); omitted: market replay. */
  replayLoadBars?: KLineChartDataAdapter["loadBars"];
  /** The timeframe cannot be changed (a backtest replay runs on the run's timeframe). */
  timeframeLocked: boolean;
  /** Receives what a screenshot download or copy did (`KLineChart` `onScreenshot`). */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
  /** The symbol's price tick size, for the chart types that need it; `null` when unknown. */
  priceTickSize: number | null;
  /** The interval menu's open state (the legend's interval opens it too). */
  intervalMenu: { open: boolean; onOpenChange: (open: boolean) => void };
  /** Messages for the app's own notifications (`KLineChart` `onNotice`). */
  onNotice?: (notice: KLineChartNotice) => void;
  /** Reset chart view's price-axis part (Auto on again), for Quick search's Reset chart view. */
  onResetPriceScale?: () => void;
  /** Lock vertical cursor line by time (the chart menu's row, in Quick search too). */
  cursorLock: {
    lockedTime: number | null;
    onLockedTimeChange: (time: number | null) => void;
  };
  /** Create alert (toolbar Alert, Alt+A); without it there is no Alert button. */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /** The crosshair's price over the price pane now; `null` without a crosshair there (Alt+A). */
  crosshairPrice?: () => number | null;
  /** The crosshair's bar time now; `null` without a crosshair (Quick search's cursor lock). */
  crosshairTime?: () => number | null;
  /** The price-axis corner's options (Quick search's price-axis rows); omitted: none. */
  priceScaleCorner?: ViewportPriceScaleCorner;
  /** Opens Go to (Quick search); omitted without the bottom toolbar. */
  onGoTo?: () => void;
  /** The Simulation forecast as the left toolbar sees it (Quick search's Forecast row). */
  drawingForecast?: DrawingToolbarForecast;
  /** Failed reads and writes of the drawing tool preferences (Quick search's tool rows). */
  onDrawingStorageError?: DrawingStorageErrorHandler;
  /** The app's symbol search (`KLineChart` `renderSymbolSearch`); without it the name is text. */
  symbolSearch?: HeaderSymbolSearch;
  /** The app's favourite markets for the compare picker (`KLineChart` `symbolFavorites`). */
  symbolFavorites?: KLineChartSymbolFavorites;
  /** The Settings dialog (main menu Settings…); without it there is no Settings row. */
  settingsDialog?: HeaderSettingsDialog;
  /** Fullscreen mode of the main menu and Shift+F; without it the row is left out. */
  fullscreen?: FullscreenState;
  /**
   * The Simulation's interval rule while a forecast is shown (`forecast.isTimeframeAllowed`):
   * the interval menu disables the intervals it rejects.
   */
  isTimeframeAllowed?: (seconds: number) => boolean;
  /** The consumer's trading keys, under Trading in the Keyboard shortcuts dialog. */
  tradingShortcuts?: readonly KLineChartTradingShortcut[];
  /** Where Quick search's rows are published for the chart's command surface. */
  quickSearchCommands: ChartQuickSearchSlot;
};

/** Without fullscreen mode the main menu row does nothing. */
function noFullscreen() {}

/**
 * The top toolbar in TradingView's order: main menu, symbol (with `features.symbolName`),
 * compare, interval, chart type, indicators and their favourites, Display, Alert, Replay,
 * Undo and Redo, then the snapshot
 * menu at the end. It also mounts the dialogs these open (Indicators, Settings, Quick search,
 * Keyboard shortcuts), an indicator's Settings dialog (from the legend, the right-click menu
 * and a double-click on its series) and the parts that draw no toolbar DOM: the
 * data loaders (the replay loader while a bar replay runs, the live one and the
 * lower-timeframe one otherwise), the order book, the price alerts, the price levels, the
 * compare lines and the live `children`. A running replay stops the order book, the alerts,
 * the compare realtime feed and the live `children`. Ctrl+Z / Ctrl+Y undo and redo the
 * chart's changes here; the pane double-click (`KLineChartPaneDoubleClick`, off an indicator's
 * series and a drawing) sets the pane state through the chart's indicator operations on this
 * undo history. It publishes Quick search's rows to `quickSearchCommands`, so the chart's
 * command surface lists and runs the same rows. Memoized: a chart render with the same props
 * leaves it out.
 */
export const KLineChartHeaderControls = memo(function KLineChartHeaderControls({
  chart,
  chartSettingName,
  timeframe,
  supportedTimeframes,
  tokenSymbolKey,
  tokenMarketDataSymbolKey,
  enableRealTime,
  timeEndLoader,
  children,
  editIndicatorId,
  onEditIndicatorComplete,
  onIndicatorSettings,
  features,
  compact,
  hotkeysEnabled,
  heikinAshi,
  compareActive,
  replayLoadBars,
  timeframeLocked,
  onScreenshot,
  priceTickSize,
  intervalMenu,
  onNotice,
  onResetPriceScale,
  cursorLock,
  onCreateAlert,
  crosshairPrice,
  crosshairTime,
  priceScaleCorner,
  onGoTo,
  drawingForecast,
  onDrawingStorageError,
  symbolSearch,
  symbolFavorites,
  settingsDialog,
  fullscreen,
  isTimeframeAllowed,
  tradingShortcuts,
  quickSearchCommands,
}: Props) {
  const settings = useChartSettings();
  const adapter = useKLineChartDataAdapter();
  const bidAskAvailable = useSubscribeMarketDecision() !== undefined;
  const replay = useReplaySession();
  const apple = useApplePlatform();
  const replayActive = replay?.state.status === "active";
  const replayOn = replay !== null && replay.state.status !== "off";
  const live = enableRealTime && !replayActive;
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [intervalQuery, setIntervalQuery] = useState("");
  useUndoHotkeys(hotkeysEnabled);
  usePriceScaleHotkeys({
    name: chartSettingName,
    enabled: hotkeysEnabled && features.priceScale,
    compareActive,
  });
  const drawingTools = features.drawings && tokenSymbolKey !== undefined;
  const panelVisible = drawingsPanelVisible(settings.drawings, compact);
  // On a compact chart and while the toolbar lacks the room for its labels, text buttons show
  // icons only. The starred intervals stay inline; only a compact chart collapses them to the
  // current interval, and a wider toolbar that still overflows scrolls sideways.
  const { labelsFit, onToolbarMetrics } = useLabelsFit();
  const iconOnly = compact || !labelsFit;
  // The memos below follow the supported list's values, not a new array of the same values.
  const supportedKey = supportedTimeframes.join(",");
  const supported = useMemo(
    () => (supportedKey === "" ? [] : supportedKey.split(",").map(Number)),
    [supportedKey]
  );

  const createAlert =
    onCreateAlert === undefined || tokenSymbolKey === undefined
      ? undefined
      : () => {
          // At the crosshair over the price pane; the last close without one.
          const lastPrice = lastClosePrice(chart);
          const price = crosshairPrice?.() ?? lastPrice;
          if (price !== null) {
            onCreateAlert({
              symbolKey: tokenSymbolKey,
              price,
              source: "hotkey",
              lastPrice,
            });
          }
        };
  const openSettings =
    settingsDialog === undefined
      ? undefined
      : () => settingsDialog.onOpen("symbol");
  const toggleFullscreen = fullscreen?.toggle ?? noFullscreen;
  const setPanelVisible = (visible: boolean) => {
    partialUpdateChartSettings(chartSettingName, (previous) => ({
      drawings: withDrawingsPanelVisible(previous.drawings, compact, visible),
    }));
    notifyChartSettingsUpdated(chartSettingName);
  };

  // Type-to-search: a letter opens the app's symbol search, a digit or "," the interval menu.
  const typedSymbolSearch =
    symbolSearch === undefined || tokenSymbolKey === undefined
      ? undefined
      : (text: string) => symbolSearch.onOpenChange(true, text);
  const typedIntervalSearch = timeframeLocked
    ? undefined
    : (text: string) => {
        setIntervalQuery(text);
        intervalMenu.onOpenChange(true);
      };
  useChartHotkeys({
    enabled: hotkeysEnabled,
    typeToSearch: features.typeToSearch,
    onQuickSearch: () => setQuickSearchOpen(true),
    onIndicators: () => setIndicatorsOpen(true),
    onFullscreen: toggleFullscreen,
    onKeyboardShortcuts: () => setShortcutsOpen(true),
    ...(createAlert === undefined ? {} : { onCreateAlert: createAlert }),
    ...(typedSymbolSearch === undefined
      ? {}
      : { onSymbolSearch: typedSymbolSearch }),
    ...(typedIntervalSearch === undefined
      ? {}
      : { onIntervalSearch: typedIntervalSearch }),
  });
  // The Keyboard shortcuts dialog lists a key only where it does something: type-to-search
  // where it opens something, Alt+A where the chart creates alerts, the replay keys where the
  // chart has bar replay. Memoized on those conditions, so the memoized dialog keeps its props.
  const noSymbolSearch =
    !features.typeToSearch || typedSymbolSearch === undefined;
  const noIntervalSearch =
    !features.typeToSearch || typedIntervalSearch === undefined;
  const noCreateAlert = createAlert === undefined;
  const noReplay = replay === null;
  const unavailableShortcuts = useMemo(() => {
    const unavailable: ChartShortcutId[] = [];
    if (noSymbolSearch) {
      unavailable.push("change_symbol");
    }
    if (noIntervalSearch) {
      unavailable.push("change_interval");
    }
    if (noCreateAlert) {
      unavailable.push("create_alert");
    }
    if (noReplay) {
      unavailable.push("replay_play_pause", "replay_step");
    }
    return unavailable;
  }, [noSymbolSearch, noIntervalSearch, noCreateAlert, noReplay]);

  const { chartType, chartStyles } = settings;
  const canAggregate = useMemo(
    () => (seconds: number) => canAggregateInterval(seconds, supported),
    [supported]
  );
  // Before a market is picked the interval control has nothing to show: the toolbar leaves
  // out its slot and its separator.
  const intervalShown = intervalControlShown(
    intervalMenuInput(settings, supported, {
      canAggregate,
      isTimeframeAllowed,
    })
  );

  // The main menu's actions and the toolbar's dialogs, the first rows of Quick search.
  const mainMenuEntries: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "indicators",
      label: "Indicators, metrics, and strategies",
      shortcut: shortcutText("indicators", apple),
      onSelect: () => setIndicatorsOpen(true),
    },
    ...(openSettings === undefined
      ? []
      : [
          {
            kind: "action" as const,
            id: "settings",
            label: "Settings…",
            onSelect: openSettings,
          },
        ]),
    ...(fullscreen === undefined
      ? []
      : [
          {
            kind: "action" as const,
            id: "fullscreen",
            label: fullscreen.active
              ? "Exit fullscreen mode"
              : "Fullscreen mode",
            shortcut: shortcutText("fullscreen", apple),
            onSelect: fullscreen.toggle,
          },
        ]),
    ...(drawingTools
      ? [
          {
            kind: "action" as const,
            id: "drawings_panel",
            label: panelVisible ? "Hide drawings panel" : "Show drawings panel",
            onSelect: () => setPanelVisible(!panelVisible),
          },
        ]
      : []),
    {
      kind: "action",
      id: "keyboard_shortcuts",
      label: "Keyboard shortcuts",
      shortcut: shortcutText("keyboard_shortcuts", apple),
      onSelect: () => setShortcutsOpen(true),
    },
  ];
  // Quick search's rows: the main menu's actions and the toolbar's dialogs, then the rows of
  // the chart's other menus (`useChartQuickSearchCommands`). The chart's command surface lists
  // and runs the same rows (`KLineChartQuickSearchCommands`).
  const quickSearchInput: ChartQuickSearchInput = {
    name: chartSettingName,
    timeframe,
    mainMenu: mainMenuEntries,
    chartMenu: {
      lockedTime: cursorLock.lockedTime,
      onLockedTimeChange: cursorLock.onLockedTimeChange,
      onTableView: () => setTableOpen(true),
      ...(onResetPriceScale === undefined ? {} : { onResetPriceScale }),
      ...(onCreateAlert === undefined ? {} : { onCreateAlert }),
      ...(onNotice === undefined ? {} : { onNotice }),
      ...(openSettings === undefined ? {} : { onOpenSettings: openSettings }),
    },
    ...(crosshairPrice === undefined ? {} : { crosshairPrice }),
    ...(crosshairTime === undefined ? {} : { crosshairTime }),
    ...(priceScaleCorner === undefined || !tokenSymbolKey
      ? {}
      : { priceScaleCorner }),
    ...(settingsDialog === undefined
      ? {}
      : { onScaleSettings: () => settingsDialog.onOpen("scales") }),
    intervals:
      intervalShown && !timeframeLocked
        ? {
            supported,
            canAggregate,
            ...(isTimeframeAllowed === undefined ? {} : { isTimeframeAllowed }),
          }
        : null,
    chartTypes: features.chartType
      ? {
          priceTickSize,
          replay: replayOn,
        }
      : null,
    drawings: drawingTools
      ? {
          forecast: drawingForecast ?? null,
          ...(onDrawingStorageError === undefined
            ? {}
            : { onStorageError: onDrawingStorageError }),
        }
      : null,
    snapshot:
      features.screenshot && tokenSymbolKey
        ? { ...(onScreenshot === undefined ? {} : { onScreenshot }) }
        : null,
    goTo:
      onGoTo === undefined || !tokenSymbolKey
        ? null
        : {
            available: goToAvailable(chart, timeframeLocked, replay),
            onOpen: onGoTo,
          },
  };
  return (
    // A narrow chart scrolls the row sideways, with no scrollbar that takes height from the
    // chart: while items do not fit, an arrow at each end of the row (the kit Toolbar's
    // `scroll`) shows that items are hidden on its side and scrolls them.
    <Toolbar
      ariaLabel="Chart toolbar"
      scroll
      onScrollMetrics={onToolbarMetrics}
    >
      <ChartMainMenu
        name={chartSettingName}
        compact={compact}
        drawingTools={drawingTools}
        onQuickSearch={() => setQuickSearchOpen(true)}
        {...(openSettings === undefined
          ? {}
          : { onOpenSettings: openSettings })}
        onFullscreen={toggleFullscreen}
        fullscreenActive={fullscreen?.active ?? false}
        onKeyboardShortcuts={() => setShortcutsOpen(true)}
      />
      {features.symbolName && tokenSymbolKey ? (
        <SymbolLabel
          symbolKey={tokenSymbolKey}
          {...(symbolSearch === undefined
            ? {}
            : { renderSymbolSearch: symbolSearch.render })}
          searchState={{
            open: symbolSearch?.open ?? false,
            onOpenChange: (open) => symbolSearch?.onOpenChange(open, ""),
            query: symbolSearch?.query ?? "",
            compact,
          }}
        />
      ) : null}
      {features.compare && tokenSymbolKey ? (
        <CompareDialog name={chartSettingName} favorites={symbolFavorites} />
      ) : null}
      {intervalShown ? (
        <>
          <ToolbarSeparator />
          <TradingKLineChartControls
            name={chartSettingName}
            supportedTimeframes={supportedTimeframes}
            disabled={timeframeLocked}
            canAggregate={canAggregate}
            isTimeframeAllowed={isTimeframeAllowed}
            open={intervalMenu.open}
            onOpenChange={(open) => {
              if (!open) {
                setIntervalQuery("");
              }
              intervalMenu.onOpenChange(open);
            }}
            query={intervalQuery}
            onQueryChange={setIntervalQuery}
            collapsed={compact}
          />
        </>
      ) : null}
      {features.chartType ? (
        <>
          <ToolbarSeparator />
          <ChartTypeMenu
            name={chartSettingName}
            priceTickSize={priceTickSize}
          />
        </>
      ) : null}
      <ToolbarSeparator />
      <IndicatorsButton
        open={indicatorsOpen}
        onOpen={() => setIndicatorsOpen(true)}
        compact={iconOnly}
        disabled={chart === null}
      />
      <IndicatorFavoritesMenu
        name={chartSettingName}
        onNotice={onNotice}
        disabled={chart === null}
      />
      <DisplayMenu name={chartSettingName} compact={iconOnly} />
      {onCreateAlert !== undefined && tokenSymbolKey ? (
        <AlertButton
          symbolKey={tokenSymbolKey}
          onCreateAlert={onCreateAlert}
          compact={iconOnly}
        />
      ) : null}
      {tokenSymbolKey ? <ReplayToggleButton compact={iconOnly} /> : null}
      <ToolbarSeparator />
      <UndoRedoButtons />
      <div className="min-w-2 flex-1" />
      {features.screenshot && tokenSymbolKey ? (
        <ScreenshotMenu
          hotkeysEnabled={hotkeysEnabled}
          onScreenshot={onScreenshot}
        />
      ) : null}
      <IndicatorsDialog
        name={chartSettingName}
        open={indicatorsOpen}
        onOpenChange={setIndicatorsOpen}
        onNotice={onNotice}
      />
      {editIndicatorId === null ? null : (
        <IndicatorSettingsDialog
          key={editIndicatorId}
          name={chartSettingName}
          indicatorId={editIndicatorId}
          onClose={onEditIndicatorComplete}
          timeframe={timeframe}
          onNotice={onNotice}
        />
      )}
      {settingsDialog === undefined ? null : (
        <ChartSettingsDialog
          name={chartSettingName}
          open={settingsDialog.open}
          onOpenChange={(open) =>
            open
              ? settingsDialog.onOpen(settingsDialog.tab)
              : settingsDialog.onClose()
          }
          initialTab={settingsDialog.tab}
          alertsAvailable={adapter.loadAlerts !== undefined}
          bidAskAvailable={bidAskAvailable}
          priceToBarRatio={() => readPriceScaleMenuView(chart).ratio}
          onNotice={onNotice}
          onPreview={settingsDialog.onPreview}
        />
      )}
      {quickSearchOpen ? (
        <ChartQuickSearch
          onOpenChange={setQuickSearchOpen}
          {...quickSearchInput}
        />
      ) : null}
      <KLineChartQuickSearchCommands
        slot={quickSearchCommands}
        input={quickSearchInput}
      />
      <TableViewDialog open={tableOpen} onOpenChange={setTableOpen} />
      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        unavailable={unavailableShortcuts}
        trading={tradingShortcuts}
      />
      <KLineChartOrderBook
        symbolKey={tokenMarketDataSymbolKey ?? tokenSymbolKey}
        enabled={live}
      />
      {tokenSymbolKey && replayActive ? (
        <KLineReplayDataLoader
          symbolKey={tokenSymbolKey}
          marketDataSymbolKey={tokenMarketDataSymbolKey}
          heikinAshi={heikinAshi}
          loadBars={replayLoadBars}
        />
      ) : null}
      {tokenSymbolKey && !replayActive ? (
        <>
          <KLineDataLoader
            timeframe={timeframe}
            symbolKey={tokenSymbolKey}
            marketDataSymbolKey={tokenMarketDataSymbolKey}
            timeEndLoader={timeEndLoader}
            symbol={tokenSymbolKey}
            enableRealTime={enableRealTime}
            heikinAshi={heikinAshi}
            chartType={chartType}
            chartStyles={chartStyles}
            priceTickSize={priceTickSize}
            supportedTimeframes={supportedTimeframes}
          />
          <IntrabarDataLoader
            symbolKey={tokenMarketDataSymbolKey ?? tokenSymbolKey}
            timeframe={timeframe}
            chartType={chartType}
            styles={chartStyles}
            {...(priceTickSize === null ? {} : { priceTickSize })}
            supportedTimeframes={supportedTimeframes}
            timeEndLoader={timeEndLoader}
            enableRealTime={enableRealTime}
            indicators={settings.indicators}
          />
        </>
      ) : null}
      {tokenSymbolKey ? (
        <KLineChartPriceLevels
          timeframe={timeframe}
          dataSymbolKey={tokenMarketDataSymbolKey}
        />
      ) : null}
      {tokenSymbolKey && !replayActive && adapter.loadAlerts !== undefined ? (
        <KLineChartAlerts />
      ) : null}
      {replayActive ? null : children}
      {features.compare && tokenSymbolKey ? (
        <KLineChartCompare
          name={chartSettingName}
          timeEndLoader={timeEndLoader}
          realtime={live}
        />
      ) : null}
      <KLineChartPaneDoubleClick
        chart={chart}
        chartSettingName={chartSettingName}
        onIndicatorSettings={onIndicatorSettings}
      />
    </Toolbar>
  );
});
