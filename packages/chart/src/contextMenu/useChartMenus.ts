import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import { useApplePlatform } from "../components/useChartHotkeys";
import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { formatAxisPrice } from "../display/priceScaleLabels";
import { timeAxisMenuItems } from "../display/timeAxisMenuItems";
import { useChartClipboard } from "../drawings/drawingClipboard";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { resetChartView, resetTimeScale } from "../navigation/timeScaleActions";
import { selectedTimeZone, type TimeZoneOption } from "../navigation/timeZones";
import type { ChartSettings } from "../types/client/chart";
import type { KLineChartAlertRequest } from "../types/client/dataAdapter";
import type { KLineChartNotice } from "../types/client/notice";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { lastClosePrice } from "../utils/lastClosePrice";
import {
  chartContextMenuItems,
  copiedPriceText,
  copyPrice,
} from "./chartContextMenuItems";

/** Where the chart menu acts: the pane, and the price and bar time there. */
export type ChartMenuPlace = {
  paneId: string;
  /** The price there; Copy price and the alert row show only on the price pane with one. */
  price: number | null;
  /** Open time (ms) of the bar there; `null` before bars load (no cursor line lock). */
  time: number | null;
};

/** What the chart menu needs from the chart's owner. */
export type ChartMenuOptions = {
  /** Lock vertical cursor line by time: the locked time (ms), or `null`. */
  lockedTime: number | null;
  /** The lock row was chosen: the bar time to lock the line at, or `null` to unlock it. */
  onLockedTimeChange: (time: number | null) => void;
  /** Reset chart view turns the price axis' Auto on again (`usePriceScaleAuto`). */
  onResetPriceScale?: () => void;
  /** "Add alert at {price}…": the app's alert form. Without it there is no row. */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /** Copy price reports here ("Price copied"); the chart shows no message itself. */
  onNotice?: (notice: KLineChartNotice) => void;
  /** Settings… (Symbol tab); without it there is no row. */
  onOpenSettings?: () => void;
  /** Table view: opens the caller's Table view dialog. */
  onTableView: () => void;
};

/**
 * The chart menu (`chartContextMenuItems`) with the chart's state and actions, for a place on
 * the chart: the right-click menu at the pointer (`ChartContextMenu`) and Quick search at the
 * crosshair or the last bar show it.
 */
export function useChartMenuItems(
  options: ChartMenuOptions
): (place: ChartMenuPlace) => ActionMenuEntry[] {
  const {
    lockedTime,
    onLockedTimeChange,
    onResetPriceScale,
    onCreateAlert,
    onNotice,
    onOpenSettings,
    onTableView,
  } = options;
  const chart = useChart();
  const session = useDrawingSession();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const clipboard = useChartClipboard();
  const apple = useApplePlatform();
  const marginRightBars = settings.canvas.marginRightBars;

  return ({ paneId, price, time }) => {
    if (chart === null) {
      return [];
    }
    const onPrice = paneId === CANDLE_PANE_ID && price !== null;
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    return chartContextMenuItems(
      {
        priceText: onPrice ? formatAxisPrice(chart, price) : null,
        pasteAvailable: clipboard !== null,
        cursorLocked: lockedTime !== null,
        cursorLockAvailable: time !== null,
        indicatorCount: session?.indicatorCount ?? 0,
        drawingCount: session?.removableDrawingCount ?? 0,
        shortcut: (id) => shortcutText(id, apple),
      },
      {
        resetView: () =>
          resetChartView(chart, marginRightBars, onResetPriceScale),
        copyPrice: () => {
          if (price !== null) {
            void copyPrice(
              copiedPriceText(price, precision),
              (text) => navigator.clipboard.writeText(text),
              onNotice
            );
          }
        },
        paste: () => {
          session?.paste();
        },
        ...(onCreateAlert === undefined || !onPrice
          ? {}
          : {
              createAlert: () =>
                onCreateAlert({
                  symbolKey,
                  price,
                  source: "context_menu",
                  lastPrice: lastClosePrice(chart),
                }),
            }),
        setCursorLocked: (locked) => onLockedTimeChange(locked ? time : null),
        tableView: onTableView,
        removeIndicators: () => session?.removeObjects("indicators"),
        removeDrawings: () => session?.removeObjects("drawings"),
        ...(onOpenSettings === undefined ? {} : { settings: onOpenSettings }),
      }
    );
  };
}

/** What the time-axis menu needs from the chart's owner. */
export type TimeAxisMenuOptions = {
  /** The chart settings key the menu's rows write. */
  settingsName: string;
  /** The chart's interval (seconds): Session breaks is off on 1D and above. */
  timeframe: number;
  /** More settings…: Settings on Scales and lines; without it there is no row. */
  onMoreSettings?: () => void;
};

/**
 * The time-axis menu (`timeAxisMenuItems`) with the chart's state and actions, for the time
 * zones the caller read when its menu opened (`timeZoneOptions`): the time axis' right-click
 * menu (`ChartContextMenu`) and Quick search show it.
 */
export function useTimeAxisMenuItems(
  options: TimeAxisMenuOptions
): (zones: readonly TimeZoneOption[]) => ActionMenuEntry[] {
  const { settingsName, timeframe, onMoreSettings } = options;
  const chart = useChart();
  const settings = useChartSettings();
  const apple = useApplePlatform();
  const { timeScale } = settings;
  const marginRightBars = settings.canvas.marginRightBars;
  const writeSettings = (
    patch: (previous: ChartSettings) => Partial<ChartSettings>
  ) => {
    partialUpdateChartSettings(settingsName, patch);
    notifyChartSettingsUpdated(settingsName);
  };

  return (zones) =>
    timeAxisMenuItems(
      {
        timeframe,
        sessionBreaks: timeScale.sessionBreaks,
        zones,
        selectedZone: selectedTimeZone(timeScale.timezone, zones),
        resetShortcut: shortcutText("reset_time_scale", apple),
      },
      {
        resetTimeScale: () => {
          if (chart !== null) {
            resetTimeScale(chart, marginRightBars);
          }
        },
        setTimeZone: (zone) =>
          writeSettings((previous) => ({
            timeScale: { ...previous.timeScale, timezone: zone },
          })),
        setSessionBreaks: (on) =>
          writeSettings((previous) => ({
            timeScale: { ...previous.timeScale, sessionBreaks: on },
          })),
        ...(onMoreSettings === undefined
          ? {}
          : { moreSettings: onMoreSettings }),
      }
    );
}
