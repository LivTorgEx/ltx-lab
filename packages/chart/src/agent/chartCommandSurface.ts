import type { KLineData } from "klinecharts";

import type { IndicatorCatalogEntry } from "../components/IndicatorsDialog";
import type { DrawingStorageErrorHandler } from "../drawings/browserDrawingStorage";
import type { DrawingSession } from "../drawings/drawingSessionContext";
import type { DrawingFieldTables } from "../drawings/settings/fieldTypes";
import { reachForecast } from "../forecast/forecastReach";
import type { IndicatorView } from "../indicators/indicatorOperations";
import type { ReplaySession } from "../replay/replayContext";
import type { ChartSettings } from "../types/client/chart";
import type { UndoHistory } from "../undo/undoContext";
import {
  agentBars,
  agentCommandInfos,
  agentDrawingDetail,
  agentDrawingSummaries,
  agentLastClosed,
  agentToolFields,
  agentVisibleRange,
} from "./agentChartState";
import {
  agentBringIntoView,
  agentEndBringIntoView,
  agentReplay,
  agentView,
  type AgentViewContext,
} from "./agentChartView";
import {
  agentApplyTemplate,
  agentArrange,
  agentDraw,
  agentDrawingTemplates,
  agentEdit,
  agentRemove,
  type AgentDrawingContext,
  type AgentTemplateStorage,
} from "./agentDrawings";
import {
  agentIndicatorValues,
  type AgentIndicatorRows,
} from "./agentIndicatorValues";
import {
  agentIndicator,
  agentIndicators,
  type AgentIndicatorContext,
} from "./agentIndicators";
import { agentSettings, type AgentSettingsContext } from "./agentChartSettings";
import {
  agentLocate,
  agentTargetPlace,
  type AgentLocateContext,
} from "./agentLocate";
import { commandDone, commandFailed, commandOk } from "./chartCommandResult";
import type {
  ChartAgentFeatures,
  ChartCommandSurface,
  ChartScreenshotAction,
} from "./chartCommandTypes";
import type { ChartQuickSearchSlot } from "./chartQuickSearchSlot";

/** What a chart's command surface reads of the chart when a command runs. */
export type ChartCommandSource = {
  /** The exact symbol key of the chart ("" before a market is picked). */
  symbolKey: string;
  layoutId: string | null;
  features: ChartAgentFeatures;
  /** The interval the chart shows (seconds). */
  timeframe: number;
  /** The settings the chart draws with. */
  settings: ChartSettings;
  /** What the state reads of the drawing session; `null` without one. */
  session: Pick<
    DrawingSession,
    "magnet" | "drawingsVisible" | "drawingSummaries" | "drawing"
  > | null;
  replay: ReplaySession | null;
  undo: UndoHistory;
  /** Quick search's rows, published by the chart's top toolbar. */
  quickSearch: ChartQuickSearchSlot;
  fieldTables: DrawingFieldTables;
  /** The Indicators dialog's catalog now. */
  catalog: () => readonly IndicatorCatalogEntry[];
  /** The chart's bars (with forecast bars at the end); none without a chart. */
  bars: () => readonly KLineData[];
  /** The chart's visible data range (`getVisibleRange`); `null` without a chart. */
  visibleRange: () => { from: number; to: number } | null;
  /** Where the chart's panes, drawings and controls are on the screen. */
  locate: AgentLocateContext;
  /** The chart's indicators and their panes. */
  liveIndicators: () => readonly Pick<IndicatorView, "id" | "paneId">[];
  /** The computed rows of the chart's indicator `id`; `null` when the chart has none. */
  indicatorRows: (id: string) => AgentIndicatorRows | null;
  drawings: () => AgentDrawingContext;
  indicators: AgentIndicatorContext;
  chartSettings: AgentSettingsContext;
  view: AgentViewContext;
  /** Runs a snapshot row; `false` when the snapshot menu has no such row. */
  screenshot: (action: ChartScreenshotAction) => boolean;
  templates: AgentTemplateStorage;
  onDrawingStorageError: DrawingStorageErrorHandler;
};

/**
 * The command surface of the chart `chartId`. Every call reads the chart as it is then
 * (`read`), so one surface serves the chart while it is mounted.
 */
export function createChartCommandSurface(
  chartId: string,
  read: () => ChartCommandSource
): ChartCommandSurface {
  return {
    chartId,
    get symbolKey() {
      return read().symbolKey;
    },
    get layoutId() {
      return read().layoutId;
    },
    get features() {
      return read().features;
    },
    state: () => {
      const source = read();
      const { session, settings, undo } = source;
      const range = source.visibleRange();
      const list = source.bars();
      return {
        chartId,
        symbolKey: source.symbolKey,
        timeframe: source.timeframe,
        chartType: settings.chartType,
        priceScale: settings.priceScale,
        lastClosed: agentLastClosed(list, source.timeframe, Date.now()),
        magnet: session?.magnet ?? "normal",
        drawingsVisible: session?.drawingsVisible ?? settings.drawings.visible,
        drawingSummaries: agentDrawingSummaries(
          session?.drawingSummaries ?? []
        ),
        indicators: agentIndicators(
          source.indicators.stored(),
          source.liveIndicators(),
          source.catalog()
        ),
        compare: settings.compare.map(({ symbolKey, mode, visible }) => ({
          symbolKey,
          mode,
          visible,
        })),
        visibleRange: range === null ? null : agentVisibleRange(list, range),
        replay: source.replay?.state.status ?? null,
        undo: undo.undoLabel,
        redo: undo.redoLabel,
      };
    },
    drawing: (id) => read().session?.drawing(id) ?? null,
    drawingDetails: (ids) => {
      const { session } = read();
      return [...new Set(ids)].flatMap((id) => {
        const drawing = session?.drawing(id) ?? null;
        return drawing === null ? [] : [agentDrawingDetail(drawing)];
      });
    },
    bars: (range) => agentBars(read().bars(), range),
    indicatorValues: (id, range, figures) => {
      const source = read();
      const entry = agentIndicators(
        source.indicators.stored(),
        source.liveIndicators(),
        source.catalog()
      ).find((item) => item.id === id);
      const rows = entry === undefined ? null : source.indicatorRows(id);
      if (entry === undefined || rows === null) {
        return commandFailed("unknown_indicator");
      }
      return agentIndicatorValues(entry, rows, source.bars(), range, figures);
    },
    locate: (target) => {
      const box = agentLocate(read().locate, target);
      return box === null
        ? null
        : new DOMRect(box.left, box.top, box.width, box.height);
    },
    bringIntoView: (target) => {
      const source = read();
      return agentBringIntoView(
        source.view,
        agentTargetPlace(source.locate, target),
        reachForecast
      );
    },
    endBringIntoView: () => {
      agentEndBringIntoView(read().view);
    },
    toolFields: (tool) => agentToolFields(read().fieldTables.stored(tool)),
    indicatorCatalog: () => read().catalog(),
    commands: () => agentCommandInfos(read().quickSearch.rows()),
    draw: (input) => agentDraw(read().drawings(), input),
    edit: (input) => agentEdit(read().drawings(), input),
    remove: (ids) => agentRemove(read().drawings(), ids),
    arrange: (op) => agentArrange(read().drawings(), op),
    indicator: (op) => agentIndicator(read().indicators, op),
    settings: (op) => agentSettings(read().chartSettings, op),
    runCommand: (id) => {
      const row = read()
        .quickSearch.rows()
        .find((entry) => entry.id === id);
      if (row === undefined) {
        return commandFailed("unknown_command");
      }
      if (row.disabled === true) {
        return commandFailed("not_available");
      }
      row.run();
      return commandDone();
    },
    replay: (op) => agentReplay(read().replay, op),
    view: (op) => agentView(read().view, op),
    screenshot: (action) => {
      const source = read();
      return Promise.resolve(
        source.features.screenshot &&
          source.symbolKey !== "" &&
          source.screenshot(action)
          ? commandDone()
          : commandFailed("not_available")
      );
    },
    undo: (op) => {
      const { undo } = read();
      const able = op === "undo" ? undo.canUndo : undo.canRedo;
      if (!able) {
        return commandFailed("not_available");
      }
      const label = op === "undo" ? undo.undoLabel : undo.redoLabel;
      if (op === "undo") {
        undo.undo();
      } else {
        undo.redo();
      }
      return commandOk({ label });
    },
    drawingTemplates: (tool) => {
      const source = read();
      return agentDrawingTemplates(
        source.templates,
        tool,
        source.onDrawingStorageError
      );
    },
    applyTemplate: (ids, name) => {
      const source = read();
      return agentApplyTemplate(
        () => read().drawings(),
        source.templates,
        ids,
        name,
        source.onDrawingStorageError
      );
    },
  };
}
