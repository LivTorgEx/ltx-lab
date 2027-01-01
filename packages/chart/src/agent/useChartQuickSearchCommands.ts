import type { Chart, Nullable } from "klinecharts";
import { getSupportedOverlays } from "klinecharts";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import {
  usePriceAxisOptions,
  type ViewportPriceScaleCorner,
} from "../components/KLineChartViewport";
import type { QuickSearchCommand } from "../components/QuickSearchDialog";
import {
  intervalMenu,
  intervalMenuInput,
  intervalOfValue,
  intervalValue,
  pickInterval,
} from "../components/intervalMenuOptions";
import { useApplePlatform } from "../components/useChartHotkeys";
import {
  chartCommands,
  chartTypeCommands,
  intervalCommands,
  type ChartCommandSection,
} from "../constants/chartCommands";
import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import {
  useChartMenuItems,
  useTimeAxisMenuItems,
  type ChartMenuOptions,
} from "../contextMenu/useChartMenus";
import {
  readPriceScaleMenuView,
  usePriceScaleMenuItems,
  type PriceScaleMenuView,
} from "../display/PriceScaleCorner";
import { changeChartType, chartTypeMenuRows } from "../display/chartType";
import { useDisplayRows } from "../display/displayItemsContext";
import {
  displayMenuEntries,
  type DisplaySettingsWrite,
} from "../display/displayMenuEntries";
import { hideMenuItems } from "../drawings/DrawingHideMenu";
import { lockMenuItems } from "../drawings/DrawingLockMenu";
import { removeMenuItems } from "../drawings/DrawingRemoveMenu";
import { syncMenuItems } from "../drawings/DrawingSyncMenu";
import { flyoutEntries, type FlyoutActions } from "../drawings/DrawingToolbar";
import { magnetMenuItems } from "../drawings/MagnetMenu";
import type { DrawingStorageErrorHandler } from "../drawings/browserDrawingStorage";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import {
  DRAWING_TOOL_GROUP_LABELS,
  HIDE_OPTIONS_LABEL,
  KEEP_DRAWING_LABEL,
  LOCK_OPTIONS_LABEL,
  MAGNETS_LABEL,
  REMOVE_OBJECTS_LABEL,
  SYNC_DRAWINGS_LABEL,
  ZOOM_OUT_LABEL,
  chooseToolbarItem,
  drawingFlyoutRows,
  drawingToolbarSlots,
  toolbarItemLabel,
  toolbarItemShortcut,
  withFavorite,
  type DrawingToolbarForecast,
  type DrawingToolbarSlot,
  type DrawingToolbarSlotsContext,
} from "../drawings/toolbarGroups";
import type { ChartDrawingToolbarItem } from "../drawings/types";
import { useDrawingToolPreferences } from "../drawings/useDrawingToolPreferences";
import { lastRealBar } from "../forecast/forecastData";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { timeZoneOptions, type TimeZoneOption } from "../navigation/timeZones";
import { useChartScreenshot } from "../screenshot/useChartScreenshot";
import type { ChartType } from "../types/client/chart";
import type { ChartScreenshotOutcome } from "../types/client/screenshot";
import { useUndo } from "../undo/undoContext";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { lastClosePrice } from "../utils/lastClosePrice";

const HOUR_MS = 3_600_000;

/** What the chart's top toolbar gives Quick search to build its rows from. */
export type ChartQuickSearchInput = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** The chart's interval, seconds. */
  timeframe: number;
  /** The main menu's rows (and the toolbar's dialogs), as the header builds them. */
  mainMenu: readonly ActionMenuEntry[];
  /**
   * The chart menu's options. Quick search shows the menu at the crosshair over the price
   * pane when it opened, else at the last bar and its close (as Alt+A does).
   */
  chartMenu: ChartMenuOptions;
  /** The crosshair's price over the price pane now; `null` without one there. */
  crosshairPrice?: () => number | null;
  /** The crosshair's bar time now; `null` without a crosshair. */
  crosshairTime?: () => number | null;
  /** The price-axis corner's options; omitted: the chart has no price-axis menu. */
  priceScaleCorner?: ViewportPriceScaleCorner;
  /** The time axis' More settings… (Settings on Scales and lines). */
  onScaleSettings?: () => void;
  /** The interval menu's sources; `null` while the interval cannot be changed. */
  intervals: {
    supported: readonly number[];
    canAggregate: (seconds: number) => boolean;
    isTimeframeAllowed?: (seconds: number) => boolean;
  } | null;
  /** The chart type menu's inputs; `null` without the chart type menu. */
  chartTypes: {
    priceTickSize: number | null;
    replay: boolean;
  } | null;
  /** The left toolbar's tools and options; `null` without drawing tools. */
  drawings: {
    forecast: DrawingToolbarForecast | null;
    onStorageError?: DrawingStorageErrorHandler;
  } | null;
  /** The snapshot menu's outcomes; `null` without the snapshot menu. */
  snapshot: {
    onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
  } | null;
  /** Go to (Alt+G); `null` without the bottom toolbar. */
  goTo: { available: boolean; onOpen: () => void } | null;
};

/**
 * Where the menus open: the price and bar time the chart menu acts at, and the time zones the
 * time-axis menu lists (they change with the hour).
 */
export type ChartQuickSearchPlace = {
  price: number | null;
  time: number | null;
  zones: readonly TimeZoneOption[];
};

/** What the menus read when Quick search opens: the place and the price axis' ratio. */
export type ChartQuickSearchOpened = ChartQuickSearchPlace & {
  priceAxis: PriceScaleMenuView;
};

/**
 * What the menus read of `chart` now: the crosshair over the price pane (its price and bar
 * time) when given, else the last real bar and its close, as Alt+A does.
 */
export function readChartQuickSearchOpened(
  chart: Nullable<Chart>,
  crosshairPrice?: () => number | null,
  crosshairTime?: () => number | null
): ChartQuickSearchOpened {
  const last = lastRealBar(chart?.getDataList() ?? []);
  return {
    price: crosshairPrice?.() ?? lastClosePrice(chart),
    time: crosshairTime?.() ?? last?.timestamp ?? null,
    priceAxis: readPriceScaleMenuView(chart),
    zones: timeZoneOptions(Math.floor(Date.now() / HOUR_MS) * HOUR_MS),
  };
}

/**
 * Quick search's rows of a chart, from the menus' own builders, so every menu action is
 * reachable from one list: the main menu, the chart menu (Add alert, Copy price and the
 * cursor line lock at the place given), Go to, the price-axis and time-axis menus, the Display
 * menu, the intervals, the chart types, the left toolbar's tools and options, and the snapshot
 * menu. `priceAxis` is the price axis' ratio as the caller read it (`readChartQuickSearchOpened`).
 * Quick search builds its list from it, and the chart's command surface lists and runs the
 * same rows.
 */
export function useChartQuickSearchCommands(
  {
    name,
    timeframe,
    mainMenu,
    chartMenu,
    priceScaleCorner,
    onScaleSettings,
    intervals,
    chartTypes,
    drawings,
    snapshot,
    goTo,
  }: ChartQuickSearchInput,
  priceAxisView: PriceScaleMenuView
): (place: ChartQuickSearchPlace) => QuickSearchCommand[] {
  const chart = useChart();
  const settings = useChartSettings();
  const session = useDrawingSession();
  const apple = useApplePlatform();
  const { push } = useUndo();
  const tools = useDrawingToolPreferences(drawings?.onStorageError);
  const screenshot = useChartScreenshot({
    hotkeysEnabled: false,
    displayRow: false,
    ...(snapshot?.onScreenshot === undefined
      ? {}
      : { onScreenshot: snapshot.onScreenshot }),
  });
  const displayRows = useDisplayRows(settings);
  const chartMenuAt = useChartMenuItems(chartMenu);
  const timeAxisMenuFor = useTimeAxisMenuItems({
    settingsName: name,
    timeframe,
    ...(onScaleSettings === undefined
      ? {}
      : { onMoreSettings: onScaleSettings }),
  });
  const priceAxis = usePriceAxisOptions(priceScaleCorner);
  const priceAxisItems = usePriceScaleMenuItems(
    priceAxis ?? { name, compareActive: false, timeframe },
    priceAxisView
  );

  const writeSettings = (change: DisplaySettingsWrite) => {
    partialUpdateChartSettings(name, change);
    notifyChartSettingsUpdated(name);
  };

  return (place) => {
    const sections: ChartCommandSection[] = [
      { group: "Chart", menu: "Main menu", entries: mainMenu },
      {
        group: "Chart",
        menu: "Chart menu",
        entries: chartMenuAt({
          paneId: CANDLE_PANE_ID,
          price: place.price,
          time: place.time,
        }),
      },
    ];
    // The axes exist once the chart does (a market is picked).
    if (chart !== null && priceAxis !== undefined) {
      sections.push({
        group: "Scales",
        menu: "Price scale menu",
        entries: priceAxisItems,
      });
    }
    if (chart !== null) {
      sections.push({
        group: "Scales",
        menu: "Time scale menu",
        entries: timeAxisMenuFor(place.zones),
      });
    }
    sections.push({
      group: "Display",
      menu: "Display",
      entries: displayMenuEntries(displayRows, writeSettings),
      qualifyChoices: true,
    });

    // The left toolbar's columns in its order, each fly-out under its group's name.
    if (drawings !== null && session !== null && session.drawingsEnabled) {
      const overlays = getSupportedOverlays();
      const context: DrawingToolbarSlotsContext = {
        overlayRegistered: (overlay) => overlays.includes(overlay),
        forecast: drawings.forecast,
        syncAvailable: session.syncAvailable,
      };
      const { armed } = session;
      const drawingsSettings = session.drawingsSettings;
      const choose = (item: ChartDrawingToolbarItem) => {
        chooseToolbarItem(session, item);
        tools.remember(item);
      };
      const actions: FlyoutActions = {
        armed,
        cursor: drawingsSettings.cursor,
        apple,
        preferences: tools.preferences,
        valuesTooltipOnLongPress: drawingsSettings.valuesTooltipOnLongPress,
        onChoose: choose,
        onFavorite: (item, active) => {
          tools.update((stored) => withFavorite(stored, item, active));
        },
        onValuesTooltip: session.setValuesTooltipOnLongPress,
      };
      const toolRow = (item: ChartDrawingToolbarItem): ActionMenuEntry => {
        const shortcut = toolbarItemShortcut(item, apple);
        return {
          kind: "action",
          id: item.kind,
          label: toolbarItemLabel(item),
          ...(shortcut === null ? {} : { shortcut }),
          onSelect: () => choose(item),
        };
      };
      const slotSection = (
        slot: DrawingToolbarSlot
      ): ChartCommandSection | null => {
        switch (slot.kind) {
          case "group":
            // The Icons group picks an emoji or icon in its panel: no menu rows.
            return slot.group === "icons"
              ? null
              : {
                  // The cursors apart: the Arrow cursor and the Arrow tool share a name.
                  group: slot.group === "cursors" ? "Cursors" : "Drawings",
                  menu: DRAWING_TOOL_GROUP_LABELS[slot.group],
                  entries: flyoutEntries(
                    drawingFlyoutRows(slot.group, context),
                    actions
                  ),
                };
          case "measure":
            return {
              group: "Drawings",
              menu: "Drawing tools",
              entries: [toolRow({ kind: "measure" })],
            };
          case "zoom":
            return {
              group: "Drawings",
              menu: "Drawing tools",
              entries: [
                session.zoomed && armed?.kind !== "zoom"
                  ? {
                      kind: "action",
                      id: "zoom_out",
                      label: ZOOM_OUT_LABEL,
                      onSelect: () => {
                        session.zoomOut();
                      },
                    }
                  : toolRow({ kind: "zoom" }),
              ],
            };
          case "magnets":
            return {
              group: "Drawings",
              menu: MAGNETS_LABEL,
              entries: magnetMenuItems(session),
            };
          case "keep_drawing":
            return {
              group: "Drawings",
              menu: "Drawing tools",
              entries: [
                {
                  kind: "checkbox",
                  id: "keep_drawing",
                  label: KEEP_DRAWING_LABEL,
                  checked: drawingsSettings.keepDrawing,
                  onCheckedChange: session.setKeepDrawing,
                },
              ],
            };
          case "lock":
            return {
              group: "Drawings",
              menu: LOCK_OPTIONS_LABEL,
              entries: lockMenuItems(session),
            };
          case "hide":
            return {
              group: "Drawings",
              menu: HIDE_OPTIONS_LABEL,
              entries: hideMenuItems(
                session,
                shortcutText("hide_drawings", apple)
              ),
            };
          case "sync":
            return {
              group: "Drawings",
              menu: SYNC_DRAWINGS_LABEL,
              entries: syncMenuItems(session),
            };
          case "remove":
            return {
              group: "Drawings",
              menu: REMOVE_OBJECTS_LABEL,
              entries: removeMenuItems(session),
              // Remove N drawings and Remove N indicators are the chart menu's rows.
              exclude: ["drawings", "indicators"],
            };
          case "separator":
            return null;
        }
      };
      drawingToolbarSlots(context).forEach((slot) => {
        const section = slotSection(slot);
        if (section !== null) {
          sections.push(section);
        }
      });
    }

    if (snapshot !== null && screenshot.available) {
      sections.push({
        group: "Snapshot",
        menu: "Chart snapshot",
        entries: screenshot.items,
      });
    }

    const more: QuickSearchCommand[] = [];
    if (goTo !== null) {
      const keys = shortcutText("go_to_date", apple);
      more.push({
        id: "go_to",
        label: "Go to…",
        group: "Chart",
        keywords: ["Go to date", "Custom range"],
        ...(keys === undefined ? {} : { shortcut: keys }),
        ...(goTo.available ? {} : { disabled: true }),
        run: goTo.onOpen,
      });
    }
    if (intervals !== null) {
      const input = intervalMenuInput(settings, intervals.supported, {
        canAggregate: intervals.canAggregate,
        isTimeframeAllowed: intervals.isTimeframeAllowed,
      });
      more.push(
        ...intervalCommands(
          intervalMenu(input).options,
          intervalValue(input.current),
          (value) => {
            const seconds = intervalOfValue(value);
            if (seconds !== null) {
              partialUpdateChartSettings(
                name,
                pickInterval(settings, seconds, input.supported)
              );
              notifyChartSettingsUpdated(name);
            }
          }
        )
      );
    }
    if (chartTypes !== null) {
      const chartTypeStore = {
        read: (): ChartType => loadChartSettings(name).chartType,
        write: (next: ChartType) => {
          partialUpdateChartSettings(name, { chartType: next });
          notifyChartSettingsUpdated(name);
        },
      };
      more.push(
        ...chartTypeCommands(
          chartTypeMenuRows(settings.chartType, [], {
            priceTickSize: chartTypes.priceTickSize,
            replay: chartTypes.replay,
          }),
          (type) => changeChartType(chartTypeStore, type, push)
        )
      );
    }

    return chartCommands(sections, more);
  };
}
