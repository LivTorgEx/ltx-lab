import { createElement, useContext, useEffect, useId, useRef } from "react";
import type { LucideIcon } from "lucide-react";
import { Copy, Download, ExternalLink } from "lucide-react";
import type { Chart } from "klinecharts";
import { Icon, type ActionMenuEntry } from "@livtorgex/ui-kit";

import { intervalLabel } from "../components/intervalMenuOptions";
import { shortcutText } from "../constants/shortcuts";
import { compareIndicatorId } from "../indicators/compare";
import { comparePickerLabeler } from "../compare/compareSymbols";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { readChartTheme } from "../display/chartTheme";
import type { DisplayItemState } from "../display/displayItems";
import { DisplayItemsContext } from "../display/displayItemsContext";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import { symbolLegendTitle } from "../legend/legendValues";
import type {
  ChartSettings,
  ChartSettingsCompare,
} from "../types/client/chart";
import type { ChartScreenshotOutcome } from "../types/client/screenshot";
import type { SymbolType } from "../types/client/symbol";
import {
  SCREENSHOT_DISPLAY_ROW,
  SCREENSHOT_SHORTCUTS,
  canCopyImage,
  captureChart,
  copyScreenshot,
  downloadScreenshot,
  openScreenshotTab,
  screenshotDisplayRowShown,
  screenshotFileName,
  screenshotOutcome,
  showScreenshotInTab,
  type ScreenshotAction,
} from "./captureChart";
import { useScreenshotHotkeys } from "./useScreenshotHotkeys";

type Options = {
  /** Keyboard shortcuts of this chart are on: Ctrl+Alt+S and Ctrl+Shift+S take snapshots. */
  hotkeysEnabled: boolean;
  /**
   * The snapshot menu is on the chart: it offers the Display row "Orders and positions on
   * screenshots" while the chart draws orders or positions.
   */
  displayRow: boolean;
  /**
   * Receives what a download, copy or new tab did, for the consumer's own notifications; the
   * chart shows none.
   */
  onScreenshot?: (outcome: ChartScreenshotOutcome) => void;
};

/** The snapshot rows and whether a snapshot can be taken now (the chart exists). */
export type ChartScreenshotMenu = {
  items: readonly ActionMenuEntry[];
  available: boolean;
};

/** A capture in progress: the PNG and the name it is downloaded with. */
type Screenshot = {
  png: Promise<Blob>;
  fileName: string;
};

/** What a snapshot reads of the chart when it is taken. */
type ScreenshotSource = {
  chart: Chart;
  settings: Pick<
    ChartSettings,
    "timeframe" | "chartType" | "compare" | "display"
  >;
  symbolKey: string;
  symbols: readonly SymbolType[];
};

const NO_SYMBOLS: readonly SymbolType[] = [];

/** The Display row's registration: always usable. */
const DISPLAY_ROW_STATE: DisplayItemState = {
  disabledReason: null,
  disabledOptions: [],
};

/** Apple platforms: the kit `useHotkey` reads `mod` as Cmd there, so the keys show Cmd. */
function isApplePlatform(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)
  );
}

function rowIcon(icon: LucideIcon) {
  return createElement(Icon, { icon, size: "sm", tone: "current" });
}

function listedSymbol(
  symbols: readonly SymbolType[],
  symbolKey: string
): SymbolType | undefined {
  return symbols.find((symbol) => symbol.symbol_key === symbolKey);
}

/**
 * Names of the stored compare symbols that have a line on the chart, in their order, as the
 * compare list and their legend rows name them.
 */
function drawnCompares(
  chart: Chart,
  compare: readonly ChartSettingsCompare[],
  symbols: readonly SymbolType[]
): string[] {
  const symbolLabel = comparePickerLabeler(symbols);
  return compare
    .filter(({ symbolKey }) =>
      chart
        .getIndicators({ id: compareIndicatorId(symbolKey) })
        .some((indicator) => indicator.visible)
    )
    .map(({ symbolKey }) =>
      symbolLabel(listedSymbol(symbols, symbolKey), symbolKey)
    );
}

/** Starts a capture of the chart as it is drawn now; `busy` holds while it runs. */
function capture(
  { chart, settings, symbolKey, symbols }: ScreenshotSource,
  busy: { current: boolean }
): Screenshot {
  const time = Date.now();
  const timeZone = chart.getTimezone();
  const timeframeText = intervalLabel(settings.timeframe);
  const caption = {
    // The chart's market by its market picker's name, as the toolbar title names it.
    symbol: symbolLegendTitle(
      listedSymbol(symbols, symbolKey) ?? null,
      symbolKey,
      "description"
    ),
    timeframe: timeframeText,
    chartType: settings.chartType,
    compares: drawnCompares(chart, settings.compare, symbols),
    time,
    timeZone,
  };
  const theme = readChartTheme(chart.getDom());
  // `captureChart` is async: from here every failure arrives through `png`.
  busy.current = true;
  const png = captureChart(chart, caption, theme, {
    tradingOnScreenshots: settings.display.tradingOnScreenshots,
  });
  const release = () => {
    busy.current = false;
  };
  void png.then(release, release);
  return {
    png,
    fileName: screenshotFileName(symbolKey, timeframeText, time, timeZone),
  };
}

/** What `action` does with a started capture. */
function finish(
  action: ScreenshotAction,
  screenshot: Screenshot
): Promise<void> {
  switch (action) {
    case "download":
      return screenshot.png.then((png) =>
        downloadScreenshot(png, screenshot.fileName)
      );
    case "copy":
      // Called before the first await: the clipboard write starts inside the user's event.
      return copyScreenshot(screenshot.png);
    case "open":
      // The tab opens inside the user's event; the image follows when the capture is done.
      return showScreenshotInTab(screenshot.png, openScreenshotTab());
  }
}

/**
 * Runs a snapshot row or key: nothing without a chart (`source` `null`) or while `busy` holds
 * a running capture. The capture, and the copy or the new tab, start before the first await,
 * inside the user's event. The outcome goes to `onScreenshot`.
 */
async function runScreenshot(
  action: ScreenshotAction,
  source: ScreenshotSource | null,
  busy: { current: boolean },
  onScreenshot: ((outcome: ChartScreenshotOutcome) => void) | undefined
): Promise<void> {
  const outcome = await screenshotOutcome(action, () => {
    if (source === null || busy.current) {
      return null;
    }
    return finish(action, capture(source, busy));
  });
  if (outcome !== null) {
    onScreenshot?.(outcome);
  }
}

/**
 * The chart snapshot rows, as TradingView's "Chart snapshot" menu: Download image
 * (Ctrl+Alt+S), Copy image (Ctrl+Shift+S, only where the browser can copy images) and Open in
 * new tab, under the "Chart snapshot" heading. The image is the chart canvas as drawn, with its
 * legend rows, under a caption strip (symbol, timeframe, chart type, compares, time); the
 * trading overlays are left out while Display "Orders and positions on screenshots" is off.
 * Each outcome goes to `onScreenshot`. The snapshot menu (`ScreenshotMenu`) and Quick search
 * show these rows; only the menu takes the keys and offers the Display row.
 */
export function useChartScreenshot({
  hotkeysEnabled,
  displayRow,
  onScreenshot,
}: Options): ChartScreenshotMenu {
  const chart = useChart();
  const { timeframe, chartType, compare, display } = useChartSettings();
  const symbolKey = useSymbolKey();
  const symbols = useSymbolsAll().data ?? NO_SYMBOLS;
  const busyRef = useRef(false);
  const canCopy = canCopyImage();

  const displayItems = useContext(DisplayItemsContext);
  const registerDisplayRow = displayItems?.register;
  const unregisterDisplayRow = displayItems?.unregister;
  const displayRowShown =
    displayRow &&
    displayItems !== null &&
    screenshotDisplayRowShown(displayItems.registry);
  const displayRowKey = useId();
  useEffect(() => {
    if (
      !displayRowShown ||
      registerDisplayRow === undefined ||
      unregisterDisplayRow === undefined
    ) {
      return;
    }
    registerDisplayRow(
      SCREENSHOT_DISPLAY_ROW,
      displayRowKey,
      DISPLAY_ROW_STATE
    );
    return () => unregisterDisplayRow(SCREENSHOT_DISPLAY_ROW, displayRowKey);
  }, [
    displayRowShown,
    registerDisplayRow,
    unregisterDisplayRow,
    displayRowKey,
  ]);

  const source: ScreenshotSource | null =
    chart === null
      ? null
      : {
          chart,
          settings: { timeframe, chartType, compare, display },
          symbolKey,
          symbols,
        };
  const run = (action: ScreenshotAction) =>
    void runScreenshot(action, source, busyRef, onScreenshot);

  useScreenshotHotkeys({
    enabled: hotkeysEnabled && chart !== null,
    canCopy,
    onDownload: () => run("download"),
    onCopy: () => run("copy"),
  });

  const apple = isApplePlatform();
  const heading: ActionMenuEntry = {
    kind: "label",
    id: "heading",
    label: "Chart snapshot",
  };
  const downloadItem: ActionMenuEntry = {
    kind: "action",
    id: "download",
    label: "Download image",
    icon: rowIcon(Download),
    shortcut: shortcutText(SCREENSHOT_SHORTCUTS.download, apple),
    onSelect: () => run("download"),
  };
  const copyItem: ActionMenuEntry = {
    kind: "action",
    id: "copy",
    label: "Copy image",
    icon: rowIcon(Copy),
    shortcut: shortcutText(SCREENSHOT_SHORTCUTS.copy, apple),
    onSelect: () => run("copy"),
  };
  const openItem: ActionMenuEntry = {
    kind: "action",
    id: "open",
    label: "Open in new tab",
    icon: rowIcon(ExternalLink),
    onSelect: () => run("open"),
  };
  return {
    items: canCopy
      ? [heading, downloadItem, copyItem, openItem]
      : [heading, downloadItem, openItem],
    available: chart !== null,
  };
}
