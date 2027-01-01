import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { getSupportedIndicators } from "klinecharts";
import { useQueryClient } from "@tanstack/react-query";

import {
  addCatalogIndicator,
  indicatorCatalog,
} from "../components/IndicatorsDialog";
import { rememberCompareSymbol } from "../compare/recentCompareSymbols";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { useSymbolKey } from "../context/symbolKey";
import { canAggregateInterval } from "../data/customIntervals";
import { fetchKLines, getParams } from "../data/klineQuery";
import { usePriceScaleAutoView } from "../display/usePriceScaleAuto";
import { sharedDrawingStorageArea } from "../drawings/browserDrawingStorage";
import { browserDrawingTemplateStorage } from "../drawings/drawingTemplates";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { DRAWING_FIELD_TABLES } from "../drawings/settings/fieldTables";
import { barDurationMs } from "../drawings/geometry/forecasting";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import { useIndicatorOperations } from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import { indicatorVisibilityFilter } from "../indicators/indicatorVisibility";
import { goToAvailable } from "../navigation/BottomToolbar";
import { useReplaySession } from "../replay/replayContext";
import { useChartScreenshot } from "../screenshot/useChartScreenshot";
import { useIndicatorLibrary } from "../settings/indicatorLibraryStorage";
import { useSettingsTemplates } from "../settings/settingsTemplateStorage";
import {
  resolveChartFeatures,
  type KLineChartFeatures,
} from "../types/client/features";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "../types/client/notice";
import type { ChartScreenshotOutcome } from "../types/client/screenshot";
import type { SymbolType } from "../types/client/symbol";
import { useUndo } from "../undo/undoContext";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import type { AgentSettingsStore } from "./agentChartSettings";
import { saveIndicatorInputs } from "./agentIndicators";
import type { AgentPanePixel } from "./agentLocate";
import { registerChartCommandSurface } from "./chartCommandRegistry";
import {
  createChartCommandSurface,
  type ChartCommandSource,
} from "./chartCommandSurface";
import { chartControls } from "./chartControlRegistry";
import type { ChartQuickSearchSlot } from "./chartQuickSearchSlot";

type Props = {
  /** The chart's settings name: the surface's `chartId`. */
  chartSettingName: string;
  layoutId: string | null;
  features: KLineChartFeatures;
  /** The interval the chart shows (seconds). */
  timeframe: number;
  supportedTimeframes: readonly number[];
  /** A backtest replay locks the interval. */
  timeframeLocked: boolean;
  /** The Simulation's interval rule while a forecast is shown. */
  isTimeframeAllowed: ((seconds: number) => boolean) | undefined;
  /** The symbol's price tick size; `null` when it has none. */
  priceTickSize: number | null;
  /** The symbol key the bars are loaded with (Go to loads older pages with it). */
  dataSymbolKey: string | undefined;
  /** The end of the chart's data (a backtest), as the bars loader has it. */
  timeEndLoader: number | undefined;
  /** Quick search's rows, published by the chart's top toolbar. */
  quickSearch: ChartQuickSearchSlot;
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
  onNotice?: (notice: KLineChartNotice) => void;
  onDrawingStorageError?: (error: DrawingStorageError) => void;
  /** Resets the price scale with Reset chart view. */
  onResetPriceScale?: () => void;
};

const NO_SYMBOLS: readonly SymbolType[] = [];

/**
 * Registers the chart's command surface (`chartCommandRegistry`) while the chart is mounted:
 * an assistant reads and changes this chart through the paths the chart's own controls take.
 * It renders nothing.
 */
export function KLineChartCommandSurface({
  chartSettingName,
  layoutId,
  features,
  timeframe,
  supportedTimeframes,
  timeframeLocked,
  isTimeframeAllowed,
  priceTickSize,
  dataSymbolKey,
  timeEndLoader,
  quickSearch,
  onScreenshot,
  onNotice,
  onDrawingStorageError,
  onResetPriceScale,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const session = useDrawingSession();
  const replay = useReplaySession();
  const undo = useUndo();
  // Bring into view shows a target's prices through the price axis' Auto.
  const priceScaleAuto = usePriceScaleAutoView();
  const adapter = useKLineChartDataAdapter();
  const queryClient = useQueryClient();
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    chartSettingName,
    styleOf === undefined ? {} : { styleOf }
  );
  const { library } = useIndicatorLibrary(onNotice);
  const settingsTemplates = useSettingsTemplates(onNotice);
  const symbols = useSymbolsAll().data ?? NO_SYMBOLS;
  const screenshot = useChartScreenshot({
    hotkeysEnabled: false,
    displayRow: false,
    ...(onScreenshot === undefined ? {} : { onScreenshot }),
  });
  const resolved = useMemo(
    () => resolveChartFeatures(features, true),
    [features]
  );
  const revealRef = useRef<(() => void) | null>(null);
  // A Go to still loading bars stops with the chart.
  useEffect(
    () => () => {
      revealRef.current?.();
      revealRef.current = null;
    },
    []
  );

  const reportStorageError = (error: DrawingStorageError) =>
    onDrawingStorageError?.(error);
  const settingsStore: AgentSettingsStore = {
    read: () => loadChartSettings(chartSettingName),
    write: (update) => {
      partialUpdateChartSettings(chartSettingName, update);
      notifyChartSettingsUpdated(chartSettingName);
    },
    push: undo.push,
  };
  const indicatorShown = indicatorVisibilityFilter({
    timeframe,
    indicatorsVisible: settings.drawings.indicatorsVisible,
  });

  /** The Indicators dialog's catalog: the templates registered now. */
  const catalog = () => indicatorCatalog(getSupportedIndicators());

  /** Whether bars exist before `first`: the chart's own next older page, through the cache. */
  const hasOlderBars = (first: number): Promise<boolean> => {
    const params = getParams(
      timeframe,
      { type: "forward", timestamp: first },
      timeEndLoader,
      Date.now()
    );
    if (
      params === undefined ||
      dataSymbolKey === undefined ||
      (timeEndLoader !== undefined && first > timeEndLoader)
    ) {
      return Promise.resolve(false);
    }
    return fetchKLines(
      queryClient,
      adapter.loadBars,
      dataSymbolKey,
      params
    ).then((bars) => bars.length > 0);
  };

  const source: ChartCommandSource = {
    symbolKey,
    layoutId,
    features: resolved,
    timeframe,
    settings,
    session,
    replay,
    undo,
    quickSearch,
    fieldTables: DRAWING_FIELD_TABLES,
    catalog,
    bars: () => chart?.getDataList() ?? [],
    visibleRange: () => chart?.getVisibleRange() ?? null,
    locate: {
      paneBox: (paneId) =>
        chart?.getDom(paneId, "main")?.getBoundingClientRect() ?? null,
      pixels: (points, paneId) => {
        if (chart === null) {
          return null;
        }
        const converted = chart.convertToPixel(
          points.map(({ timestamp, value }) => ({ timestamp, value })),
          { paneId }
        );
        const pixels: AgentPanePixel[] = [];
        for (const { x, y } of Array.isArray(converted)
          ? converted
          : [converted]) {
          if (x === undefined || y === undefined) {
            return null;
          }
          pixels.push({ x, y });
        }
        return pixels;
      },
      // A drawing is where its overlay is: the overlay is hidden while the drawing is not shown
      // (its eye, Hide all, its intervals, the replay), and only the charts it syncs to have one.
      shownDrawing: (id) => {
        const drawing = session?.drawing(id) ?? null;
        const overlay = chart?.getOverlays({ id })[0];
        return drawing === null || overlay === undefined || !overlay.visible
          ? null
          : {
              tool: drawing.tool,
              paneId: overlay.paneId,
              points: drawing.points,
            };
      },
      controlBox: (id) =>
        chart === null
          ? null
          : (chartControls(chart).element(id)?.getBoundingClientRect() ?? null),
    },
    liveIndicators: () =>
      chart?.getIndicators().map(({ id, paneId }) => ({ id, paneId })) ?? [],
    indicatorRows: (id) => chart?.getIndicators({ id })[0] ?? null,
    drawings: () => {
      const list = chart?.getDataList() ?? [];
      return {
        session,
        barTimes: list.map(({ timestamp }) => timestamp),
        barMs:
          (chart === null ? null : barDurationMs(chart.getPeriod(), list)) ??
          timeframe * 1000,
        paneIndicators:
          chart?.getIndicators().map(({ id, paneId }) => ({ id, paneId })) ??
          [],
        fieldTables: DRAWING_FIELD_TABLES,
      };
    },
    indicators: {
      operations,
      stored: () => loadChartSettings(chartSettingName).indicators,
      locked: settings.drawings.lockIndicators,
      catalog,
      add: (entry) =>
        chart === null || operations === null
          ? null
          : addCatalogIndicator(chart, operations, library, entry),
      saveInputs: (item, calcParams) =>
        chart !== null &&
        operations !== null &&
        saveIndicatorInputs(
          chart,
          operations,
          item,
          calcParams,
          indicatorShown
        ),
    },
    chartSettings: {
      store: settingsStore,
      features: resolved,
      intervals: timeframeLocked
        ? null
        : {
            supported: supportedTimeframes,
            canAggregate: (seconds) =>
              canAggregateInterval(seconds, supportedTimeframes),
            isTimeframeAllowed,
          },
      chartTypes: {
        priceTickSize,
        replay: replay !== null && replay.state.status !== "off",
      },
      drawings: session,
      templates: settingsTemplates,
      compare: {
        symbols,
        chartSymbolKey: symbolKey,
        remember: (key) => {
          rememberCompareSymbol(sharedDrawingStorageArea(), key);
        },
      },
      ...(onNotice === undefined ? {} : { onNotice }),
    },
    view: {
      chart,
      goToAvailable:
        symbolKey !== "" && goToAvailable(chart, timeframeLocked, replay),
      hasOlderBars,
      marginRightBars: settings.canvas.marginRightBars,
      ...(onResetPriceScale === undefined ? {} : { onResetPriceScale }),
      ...(priceScaleAuto === null
        ? {}
        : { showPrices: priceScaleAuto.auto.showPrices }),
      ...(onNotice === undefined ? {} : { onNotice }),
      reveal: revealRef,
    },
    screenshot: (action) => {
      const row = screenshot.items.find(
        (item) => item.kind === "action" && item.id === action
      );
      if (row === undefined || row.kind !== "action" || !screenshot.available) {
        return false;
      }
      row.onSelect();
      return true;
    },
    templates: {
      load: (tool) =>
        (
          adapter.drawingStorage?.templates ??
          browserDrawingTemplateStorage(reportStorageError)
        ).load(tool),
    },
    onDrawingStorageError: reportStorageError,
  };

  // Commands read the chart of the latest render.
  const sourceRef = useRef(source);
  useLayoutEffect(() => {
    sourceRef.current = source;
  });
  // One surface per settings name, registered while the chart is mounted.
  useEffect(
    () =>
      registerChartCommandSurface(
        createChartCommandSurface(chartSettingName, () => sourceRef.current)
      ),
    [chartSettingName]
  );
  return null;
}
