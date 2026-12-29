import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from "react";
import { getSupportedOverlays } from "klinecharts";

import "../overlays";
import { setDrawingTickSize } from "../overlays/lines";
import { DrawingSettingsDialog } from "./DrawingSettingsDialog";
import {
  createBrowserDrawingStorage,
  sharedDrawingStorageArea,
} from "./browserDrawingStorage";
import { chartClipboard } from "./drawingClipboard";
import {
  createDrawingController,
  hideOptionPatch,
  IDLE_DRAWING_STATE,
  lockOptionPatch,
  removeObjectsLabel,
  type DrawingController,
  type DrawingControllerCallbacks,
  type DrawingControllerEvent,
  type DrawingControllerState,
  type DrawingTimeframe,
} from "./drawingController";
import { createUndoBatch } from "./drawingHistory";
import {
  DrawingSessionContext,
  type DrawingSession,
} from "./drawingSessionContext";
import { drawingSyncAvailable, sharedDrawingSyncLayouts } from "./drawingSync";
import { DRAWING_TOOL_DEFINITIONS } from "./drawingTools";
import { drawingOverlayStyle, newDrawingOverlayStyle } from "./figures";
import { barDurationMs, barsPatternWithSnapshot } from "./geometry/forecasting";
import { timeframeVisibilityInterval } from "./intervalVisibility";
import { toggledMagnet } from "./magnet";
import { sharedModifierKeys, modifierKeysOf } from "./modifierKeys";
import {
  NO_DRAWING_FIELD_TABLES,
  placedDrawingSettingsTab,
  readImageDataUrl,
  storeDrawingImage,
  type DrawingFieldTables,
} from "./settings/fieldTypes";
import { createTransientDrawingRegistry } from "./transientDrawings";
import type { DrawingMagnet } from "./types";
import { useDrawingHotkeys } from "./useDrawingHotkeys";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { useSymbolKey } from "../context/symbolKey";
import { readChartTheme } from "../display/chartTheme";
import {
  chartSettingsIndicatorStore,
  indicatorOperations,
} from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import { indicatorVisibilityFilter } from "../indicators/indicatorVisibility";
import type { ChartSettingsDrawings } from "../types/client/chart";
import type {
  DrawingStorageError,
  KLineChartNotice,
} from "../types/client/notice";
import { useUndo } from "../undo/undoContext";
import { partialUpdateChartSettings } from "../utils/chart";
import {
  notifyChartSettingsUpdated,
  notifyDrawingsUpdated,
} from "../utils/chartEvents";

type Props = PropsWithChildren<{
  /** `ChartSettings` name of the chart (magnet, drawings settings, indicators). */
  settingsName: string;
  /**
   * Saved drawings and the drawing tools (`features.drawings`). Measure, zoom and the
   * forecast tool work without them.
   */
  drawingsEnabled?: boolean;
  /** Keyboard shortcuts: on for the active chart only (`useActiveChart`). */
  hotkeysEnabled: boolean;
  /** Market replay cursor (ms): drawings with a point after it are hidden. */
  hideAfter?: number | null;
  /**
   * The multi-chart layout the chart is in (drawing sync); `null` outside one. Sync drawings
   * shows while the layout holds another chart.
   */
  layoutId?: string | null;
  /** The chart's timeframe (seconds): Visibility on intervals and arrow-key bar steps. */
  timeframe?: number | null;
  /**
   * The symbol's price tick: the arrow keys step by it (without it, by the chart's price
   * precision), and the drawings' "Change in ticks" counts with it (hidden without it).
   */
  tickSize?: number | null;
  /** A drawing storage read or write failed; the app shows it with its own toasts. */
  onStorageError?: (error: DrawingStorageError) => void;
  /** A message for the app's toasts (`KLineChart` `onNotice`), e.g. "Nothing to paste". */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * The field tables of the tools (`drawings/settings/fieldTables.ts`): the Settings dialog's
   * Inputs, Style and Text tabs. Without them it shows Coordinates and Visibility.
   */
  fieldTables?: DrawingFieldTables;
}>;

/** The controller of the mounted chart and its state, read with `useSyncExternalStore`. */
type ControllerSlot = {
  subscribe: (listener: () => void) => () => void;
  getState: () => DrawingControllerState;
  get: () => DrawingController | null;
  attach: (controller: DrawingController) => void;
  publish: (state: DrawingControllerState) => void;
  detach: (controller: DrawingController) => void;
};

function createControllerSlot(): ControllerSlot {
  let controller: DrawingController | null = null;
  let state = IDLE_DRAWING_STATE;
  const listeners = new Set<() => void>();
  const publish = (next: DrawingControllerState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    get: () => controller,
    attach: (next) => {
      controller = next;
    },
    publish,
    detach: (owner) => {
      if (controller === owner) {
        controller = null;
        publish(IDLE_DRAWING_STATE);
      }
    },
  };
}

function timeframeOf(seconds: number | null): DrawingTimeframe | null {
  return seconds === null || !(seconds > 0)
    ? null
    : {
        interval: timeframeVisibilityInterval(seconds),
        barMs: seconds * 1000,
      };
}

function isOverlayRegistered(name: string): boolean {
  return getSupportedOverlays().includes(name);
}

/**
 * Drawings of the chart in `ChartContext` for the symbol in `SymbolKeyContext`: restores them
 * from `KLineChartDataAdapter.drawingStorage` (browser storage without one), keeps the armed
 * tool, the selection, the drawing Settings dialog (and the text dialog of a placed text note)
 * and the chart's undo entries of the drawings, applies the Hide, Lock and Remove options, and
 * turns on the drawing hotkeys.
 */
export function DrawingSessionProvider({
  settingsName,
  drawingsEnabled = true,
  hotkeysEnabled,
  hideAfter = null,
  layoutId = null,
  timeframe = null,
  tickSize = null,
  onStorageError,
  onNotice,
  fieldTables = NO_DRAWING_FIELD_TABLES,
  children,
}: Props) {
  const chart = useChart();
  const symbolKey = useSymbolKey();
  const settings = useChartSettings();
  const adapterStorage = useKLineChartDataAdapter().drawingStorage;
  const { push } = useUndo();
  const magnet = settings.klinechart.mode;
  const drawings = settings.drawings;
  const indicatorCount = settings.indicators.length;

  const [slot] = useState(createControllerSlot);
  const [transients] = useState(createTransientDrawingRegistry);
  const state = useSyncExternalStore(
    slot.subscribe,
    slot.getState,
    slot.getState
  );

  // The chart counts as a chart of its layout while it is mounted: Sync drawings shows from
  // the layout's second chart on.
  const layoutChartKey = useId();
  const layouts = sharedDrawingSyncLayouts();
  useEffect(
    () =>
      layoutId === null ? undefined : layouts.join(layoutId, layoutChartKey),
    [layouts, layoutId, layoutChartKey]
  );
  const syncShown = () => drawingSyncAvailable(layoutId, layouts);
  const syncAvailable = useSyncExternalStore(
    layouts.subscribe,
    syncShown,
    syncShown
  );

  // Changes pushed while a batch runs (Remove objects) are one undo step.
  const batch = useMemo(() => createUndoBatch(push), [push]);
  const indicators = useMemo(
    () =>
      chart === null
        ? null
        : indicatorOperations({
            chart,
            store: chartSettingsIndicatorStore(settingsName),
            push: batch.push,
            styleOf: indicatorStyleOf(chart),
          }),
    [chart, settingsName, batch]
  );

  // The current values, for a controller created later (another chart or symbol). Declared
  // before the controller effect, so they are set when it runs.
  const magnetRef = useRef<DrawingMagnet>(magnet);
  const settingsRef = useRef<ChartSettingsDrawings>(drawings);
  const timeframeRef = useRef(timeframeOf(timeframe));
  const hideAfterRef = useRef(hideAfter);
  const tickSizeRef = useRef(tickSize);
  const onStorageErrorRef = useRef(onStorageError);
  const onNoticeRef = useRef(onNotice);
  const indicatorsRef = useRef(indicators);
  const fieldTablesRef = useRef(fieldTables);
  useEffect(() => {
    magnetRef.current = magnet;
    slot.get()?.setMagnet(magnet);
  }, [slot, magnet]);
  useEffect(() => {
    settingsRef.current = drawings;
    slot.get()?.setSettings(drawings);
  }, [slot, drawings]);
  useEffect(() => {
    timeframeRef.current = timeframeOf(timeframe);
    slot.get()?.setTimeframe(timeframeRef.current);
  }, [slot, timeframe]);
  useEffect(() => {
    hideAfterRef.current = hideAfter;
    slot.get()?.setHideAfter(hideAfter);
  }, [slot, hideAfter]);
  useEffect(() => {
    tickSizeRef.current = tickSize;
    onStorageErrorRef.current = onStorageError;
    onNoticeRef.current = onNotice;
    indicatorsRef.current = indicators;
    fieldTablesRef.current = fieldTables;
  }, [tickSize, onStorageError, onNotice, indicators, fieldTables]);
  // The drawings' templates read the price tick from the chart (`setDrawingTickSize`). Set
  // before the controller below draws the saved drawings; a tick size that arrives later shows
  // from the chart's next repaint (a pointer move or a new bar).
  useEffect(() => {
    if (chart !== null) {
      setDrawingTickSize(chart, tickSize);
    }
  }, [chart, tickSize]);

  useEffect(() => {
    if (chart === null || symbolKey === "") {
      return;
    }
    const sourceId = chart.id;
    const reportError = (error: DrawingStorageError) =>
      onStorageErrorRef.current?.(error);
    const controller = createDrawingController({
      chart,
      symbolKey,
      storage:
        adapterStorage ??
        createBrowserDrawingStorage(
          sharedDrawingStorageArea(),
          window,
          reportError
        ),
      drawingsEnabled,
      target: { chartId: settingsName, layoutId },
      settings: settingsRef.current,
      magnet: magnetRef.current,
      timeframe: timeframeRef.current,
      hideAfter: hideAfterRef.current,
      styles: (source) => {
        const theme = readChartTheme(chart.getDom());
        return typeof source === "string"
          ? newDrawingOverlayStyle(source, theme)
          : drawingOverlayStyle(source, theme);
      },
      isOverlayRegistered,
      modifiers: sharedModifierKeys(),
      transients,
      clipboard: chartClipboard,
      push: batch.push,
      onPasteIndicator: (copied) =>
        (indicatorsRef.current?.paste(copied) ?? null) !== null,
      tickSize: () => tickSizeRef.current,
      // A bars pattern takes its snapshot of the source bars as it is placed.
      completeDrawing: (drawing) => {
        const bars = chart.getDataList();
        const barMs =
          timeframeRef.current?.barMs ?? barDurationMs(chart.getPeriod(), bars);
        return (
          (barMs === null
            ? null
            : barsPatternWithSnapshot(drawing, bars, barMs / 1000)) ?? drawing
        );
      },
      placedSettingsTab: (tool) =>
        placedDrawingSettingsTab(tool, fieldTablesRef.current.stored(tool)),
      onChange: slot.publish,
      onSaved: () => notifyDrawingsUpdated({ symbolKey, sourceId }),
      onStorageError: reportError,
      onNotice: (notice) => onNoticeRef.current?.(notice),
    });
    slot.attach(controller);

    // Another chart of the symbol saved: reload (diffed by id).
    const onDrawingsUpdated = (
      event: WindowEventMap["ltx-chart:drawings-updated"]
    ) => {
      if (
        event.detail.symbolKey === symbolKey &&
        event.detail.sourceId !== sourceId
      ) {
        controller.reload();
      }
    };
    window.addEventListener("ltx-chart:drawings-updated", onDrawingsUpdated);

    // Wheel click removes the drawing under the pointer; Shift+click arms measure; a click
    // removes a finished measure and, off the drawings, clears the selection.
    const dom = chart.getDom();
    const onPointerDown = (event: PointerEvent) => {
      const held = modifierKeysOf(event);
      const handled = controller.pointerDown({
        button: event.button,
        shift: held.shift,
        mod: held.mod,
        x: event.clientX,
        y: event.clientY,
      });
      if (handled && event.button === 1) {
        event.preventDefault();
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      controller.pointerUp({
        button: event.button,
        x: event.clientX,
        y: event.clientY,
      });
    };
    dom?.addEventListener("pointerdown", onPointerDown, { capture: true });
    dom?.addEventListener("pointerup", onPointerUp, { capture: true });

    return () => {
      dom?.removeEventListener("pointerdown", onPointerDown, { capture: true });
      dom?.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener(
        "ltx-chart:drawings-updated",
        onDrawingsUpdated
      );
      controller.dispose();
      slot.detach(controller);
    };
  }, [
    chart,
    symbolKey,
    adapterStorage,
    drawingsEnabled,
    settingsName,
    layoutId,
    slot,
    transients,
    batch,
  ]);

  // Indicators added, moved or removed: drawings follow their indicator's pane. The chart
  // builds the panes in its own effects, so the drawings are placed after them.
  const indicatorKey = JSON.stringify(
    settings.indicators.map(({ id, paneOptions, visibility, indicator }) => [
      id,
      paneOptions?.id ?? null,
      visibility ?? null,
      indicator.visible ?? null,
    ])
  );
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        slot.get()?.refreshPanes();
      }
    });
    return () => {
      active = false;
    };
  }, [slot, indicatorKey]);

  // Hide indicators, and each indicator's Visibility on intervals.
  const indicatorsVisible = drawings.indicatorsVisible;
  useEffect(() => {
    if (indicators === null) {
      return;
    }
    let active = true;
    const visible = indicatorVisibilityFilter({ timeframe, indicatorsVisible });
    queueMicrotask(() => {
      if (active) {
        indicators.applyVisibility(visible);
      }
    });
    return () => {
      active = false;
    };
  }, [indicators, indicatorsVisible, timeframe, indicatorKey]);

  // Alt held with a drawing tool armed shows the demonstration cursor ("Alt+Draw").
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    const keys = sharedModifierKeys();
    const update = () => setAltHeld(keys.get().alt);
    update();
    return keys.subscribe(update);
  }, []);

  const session = useMemo<DrawingSession>(() => {
    const writeDrawings = (patch: Partial<ChartSettingsDrawings>) => {
      partialUpdateChartSettings(settingsName, (previous) => ({
        drawings: { ...previous.drawings, ...patch },
      }));
      notifyChartSettingsUpdated(settingsName);
    };
    const setMagnet = (mode: DrawingMagnet) => {
      partialUpdateChartSettings(settingsName, (previous) => ({
        klinechart: { ...previous.klinechart, mode },
      }));
      notifyChartSettingsUpdated(settingsName);
    };
    const controller = () => slot.get();
    const removeIndicators = (label: string) =>
      indicators?.remove(
        chartSettingsIndicatorStore(settingsName)
          .read()
          .map(({ id }) => id),
        label
      );
    const selectedIds =
      state.selection?.kind === "stored" ? state.selection.ids : [];
    const drawingTool =
      state.armed !== null &&
      (state.armed.kind === "drawing" || state.armed.kind === "glyph");

    return {
      armed: state.armed,
      armTool: (tool) => {
        if (
          (tool.kind === "drawing" || tool.kind === "glyph") &&
          drawingsEnabled &&
          !drawings.visible
        ) {
          // Hidden drawings cannot be drawn: arming a drawing tool shows them.
          writeDrawings({ visible: true });
        }
        controller()?.armTool(tool);
      },
      disarm: () => controller()?.disarm(),
      toolAvailable: (tool) =>
        isOverlayRegistered(DRAWING_TOOL_DEFINITIONS[tool].overlay),
      selection: state.selection,
      selected: state.selected,
      select: (ids) => controller()?.select(ids),
      selectTransient: (id) => controller()?.selectTransient(id),
      deselect: () => controller()?.deselect(),
      getHovered: () => controller()?.getHovered() ?? null,
      drawing: (id) => controller()?.drawing(id) ?? null,
      drawingCount: state.drawingCount,
      removableDrawingCount: state.removableCount,
      indicatorCount,
      drawingSummaries: state.summaries,
      drawingsEnabled,
      drawingsVisible: drawings.visible,
      setDrawingsVisible: (visible) => writeDrawings({ visible }),
      drawingsSettings: drawings,
      toggleHide: (option) => writeDrawings(hideOptionPatch(drawings, option)),
      toggleLock: (option) => writeDrawings(lockOptionPatch(drawings, option)),
      setKeepDrawing: (keepDrawing) => writeDrawings({ keepDrawing }),
      magnet,
      setMagnet,
      toggleMagnet: () =>
        setMagnet(toggledMagnet(magnet, drawings.magnetChoice)),
      setMagnetChoice: (magnetChoice) => {
        writeDrawings({ magnetChoice });
        setMagnet(magnetChoice);
      },
      setSnapToIndicators: (snapToIndicators) =>
        writeDrawings({ snapToIndicators }),
      setAlwaysRemoveLocked: (alwaysRemoveLocked) =>
        writeDrawings({ alwaysRemoveLocked }),
      syncAvailable,
      setNewDrawingSync: (newDrawingSync) => {
        writeDrawings({ newDrawingSync });
        controller()?.setSync(selectedIds, newDrawingSync);
      },
      cursor: altHeld && drawingTool ? "demonstration" : drawings.cursor,
      setCursor: (cursor) => {
        controller()?.disarm();
        writeDrawings({ cursor });
      },
      setValuesTooltipOnLongPress: (valuesTooltipOnLongPress) =>
        writeDrawings({ valuesTooltipOnLongPress }),
      setLocked: (ids, locked) =>
        controller()?.setLocked(typeof ids === "string" ? [ids] : ids, locked),
      setHidden: (ids, hidden) => controller()?.setHidden(ids, hidden),
      reorder: (ids, order) => controller()?.reorder(ids, order),
      setSync: (ids, choice) => controller()?.setSync(ids, choice),
      setIntervalVisibility: (ids, visibility) =>
        controller()?.setIntervalVisibility(ids, visibility),
      replaceDrawings: (command, next) =>
        controller()?.replaceDrawings(command, next),
      previewDrawings: (next) => controller()?.previewDrawings(next),
      cloneDrawings: (ids) => controller()?.cloneDrawings(ids),
      addDrawings: (next) => {
        const current = controller();
        if (current === null || !drawingsEnabled || next.length === 0) {
          return [];
        }
        if (!drawings.visible) {
          // Hidden drawings: the new ones would not show, so they are shown, as on arming.
          writeDrawings({ visible: true });
        }
        return current.addDrawings(next);
      },
      removeDrawings: (ids) => controller()?.removeDrawings(ids),
      removeDrawing: (id) => controller()?.removeDrawings([id]),
      removeAllDrawings: () => controller()?.removeAllDrawings(),
      removeObjects: (kind) => {
        const label = removeObjectsLabel(
          kind,
          state.removableCount,
          indicatorCount
        );
        switch (kind) {
          case "drawings":
            batch.run(label, () => controller()?.removeAllDrawings());
            return;
          case "indicators":
            removeIndicators(label);
            return;
          case "all":
            batch.run(label, () => {
              controller()?.removeAllDrawings();
              removeIndicators(label);
            });
            return;
        }
      },
      removeSelection: () => controller()?.removeSelection() ?? false,
      copySelection: () => controller()?.copySelection() ?? false,
      copyIndicator: (indicator) => chartClipboard.copyIndicator(indicator),
      paste: () => controller()?.paste() ?? false,
      nudge: (direction) => controller()?.nudge(direction) ?? false,
      editText: (id) => controller()?.editText(id),
      textEdit: state.textEdit,
      saveText: (text) => controller()?.saveText(text),
      cancelText: () => controller()?.cancelText(),
      settingsRequest: state.settingsRequest,
      requestSettings: (ids, tab) => controller()?.requestSettings(ids, tab),
      closeSettings: () => controller()?.closeSettings(),
      tableCell: state.tableCell,
      setTableCell: (cell) => controller()?.setTableCell(cell),
      moveTableCell: (backwards) =>
        controller()?.moveTableCell(backwards) ?? false,
      zoomed: state.zoomed,
      zoomOut: () => controller()?.zoomOut() ?? false,
      measureShown: state.measureShown,
      transients,
      transientCallbacks: (id) => {
        // The overlay keeps these callbacks; they reach the controller mounted at the event.
        const forward =
          (name: keyof DrawingControllerCallbacks) =>
          (event: DrawingControllerEvent) =>
            controller()?.transientCallbacks(id)[name]?.(event);
        return {
          onClick: forward("onClick"),
          onDoubleClick: forward("onDoubleClick"),
          onRightClick: forward("onRightClick"),
          onSelected: forward("onSelected"),
          onDeselected: forward("onDeselected"),
          onMouseEnter: forward("onMouseEnter"),
          onMouseLeave: forward("onMouseLeave"),
          onRemoved: forward("onRemoved"),
        };
      },
      storeImage: (image) =>
        storeDrawingImage(
          image,
          adapterStorage ?? {},
          readImageDataUrl,
          (error) => onStorageErrorRef.current?.(error),
          symbolKey === "" ? null : symbolKey
        ),
    };
  }, [
    state,
    slot,
    settingsName,
    drawingsEnabled,
    drawings,
    magnet,
    indicatorCount,
    indicators,
    batch,
    syncAvailable,
    altHeld,
    transients,
    adapterStorage,
    symbolKey,
  ]);

  // Off while the Settings dialog is open: its keys (Esc, Delete on a button, arrows on a
  // control) stay in the dialog and never change the drawings it edits.
  useDrawingHotkeys({
    session,
    enabled: hotkeysEnabled && state.settingsRequest === null,
  });

  return (
    <DrawingSessionContext.Provider value={session}>
      {children}
      <DrawingSettingsDialog
        fieldTables={fieldTables}
        barMs={timeframeOf(timeframe)?.barMs ?? null}
        runInOneStep={batch.run}
        onNotice={onNotice}
        onStorageError={onStorageError}
      />
    </DrawingSessionContext.Provider>
  );
}
