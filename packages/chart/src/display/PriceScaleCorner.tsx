import { useEffect, useState, type CSSProperties } from "react";
import { Settings } from "lucide-react";
import type { Chart, Nullable } from "klinecharts";
import {
  ActionMenu,
  Button,
  Icon,
  type ActionMenuEntry,
} from "@livtorgex/ui-kit";

import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSubscribeMarketDecision } from "../context/dataAdapterContext";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { useUndo } from "../undo/undoContext";
import { useApplePlatform } from "../components/useChartHotkeys";
import { isTimeBasedChartType } from "./chartType";
import { countdownUnavailableReason } from "./countdown";
import { effectivePriceScale, togglePriceScale } from "./priceScale";
import {
  changePriceScale,
  chartPriceScaleStore,
  paneScaleMenuItems,
  priceScaleMenuItems,
  type PriceScaleChange,
} from "./priceScaleMenuItems";
import { lockRatioOf } from "./priceScaleRange";
import { usePriceScaleAutoView } from "./usePriceScaleAuto";

/** What the price-axis menu needs from the chart's owner. */
export type PriceScaleMenuOptions = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /** A same-% compare is drawn: Percent is forced. */
  compareActive: boolean;
  /** Interval of the chart, seconds. */
  timeframe: number;
  /** Merge all scales into one; the row shows with two or more axes. */
  onMergeScales?: () => void;
  /** More settings…: Settings on Scales and lines. */
  onMoreSettings?: () => void;
};

/** The lock ratio the candle pane's price axis shows now; `null` before it has a range. */
function currentLockRatio(chart: Nullable<Chart>): number | null {
  const axis = chart?.getYAxes({ paneId: CANDLE_PANE_ID })[0];
  const height = chart?.getSize(CANDLE_PANE_ID, "main")?.height ?? 0;
  return chart === null || axis === undefined
    ? null
    : lockRatioOf(axis.getRange(), height, chart.getBarSpace().bar);
}

/**
 * The y axes of the candle pane that draw a scale (Merge all scales into one needs two): the
 * pane's width beside its drawing area over one axis width. A No scale axis draws none.
 */
function scaleAxisCount(chart: Nullable<Chart>): number {
  if (chart === null) {
    return 0;
  }
  const root = chart.getSize(CANDLE_PANE_ID, "root");
  const main = chart.getSize(CANDLE_PANE_ID, "main");
  const axis = chart.getSize(CANDLE_PANE_ID, "yAxis");
  if (root === null || main === null || axis === null || axis.width <= 0) {
    return chart.getYAxes({ paneId: CANDLE_PANE_ID }).length;
  }
  return Math.max(1, Math.round((root.width - main.width) / axis.width));
}

/** What the price-axis menu shows of the chart's view, read when the menu opens. */
export type PriceScaleMenuView = {
  /** The candle pane's current lock ratio; `null` before its axis has a range. */
  ratio: number | null;
  /** The candle pane's y axes that draw a scale. */
  axisCount: number;
};

/** The candle pane's lock ratio and scale axis count now. */
export function readPriceScaleMenuView(
  chart: Nullable<Chart>
): PriceScaleMenuView {
  return { ratio: currentLockRatio(chart), axisCount: scaleAxisCount(chart) };
}

/**
 * The price-axis menu of the candle pane (`priceScaleMenuItems`) with the chart's state and
 * actions: the stored settings, Auto, the order-book feed and undo, and `view`, the lock ratio
 * and axis count the caller read with `readPriceScaleMenuView` when its menu opened (they
 * change with every scroll, zoom and tick, so a closed menu does not follow them). The
 * corner's gear and the price axis' right-click menu show it.
 */
export function usePriceScaleMenuItems(
  options: PriceScaleMenuOptions,
  view: PriceScaleMenuView
): ActionMenuEntry[] {
  const { name, compareActive, timeframe, onMergeScales, onMoreSettings } =
    options;
  const chart = useChart();
  const settings = useChartSettings();
  const autoView = usePriceScaleAutoView();
  const { push } = useUndo();
  const apple = useApplePlatform();
  const bidAskAvailable = useSubscribeMarketDecision() !== undefined;

  return priceScaleMenuItems(
    {
      settings: { priceScale: settings.priceScale, scale: settings.scale },
      compareActive,
      auto: autoView?.auto.isAuto(CANDLE_PANE_ID) ?? true,
      ratio: view.ratio,
      axisCount: view.axisCount,
      timeframe,
      bidAskAvailable,
      countdownReason: countdownUnavailableReason(
        timeframe,
        isTimeBasedChartType(settings.chartType)
      ),
      shortcut: (id) => shortcutText(id, apple),
    },
    {
      change: (change: PriceScaleChange) => {
        const next: PriceScaleChange =
          change.kind === "lock_ratio" && change.lockRatio !== null
            ? { kind: "lock_ratio", lockRatio: currentLockRatio(chart) }
            : change;
        changePriceScale(chartPriceScaleStore(name), next, push);
      },
      setAuto: (on) => {
        const entry = autoView?.auto.setAuto(CANDLE_PANE_ID, on) ?? null;
        if (entry !== null) {
          push(entry);
        }
      },
      onMergeScales,
      onMoreSettings,
    }
  );
}

/**
 * The menu of a sub-pane's price axis (`paneScaleMenuItems`): Auto and Invert scale of that
 * pane with undo, Move scale (all axes, as the candle pane's) and More settings…. The price
 * axis' right-click menu shows it.
 */
export function usePaneScaleMenuItems(
  paneId: string,
  options: Pick<PriceScaleMenuOptions, "name" | "onMoreSettings">
): ActionMenuEntry[] {
  const { name, onMoreSettings } = options;
  const settings = useChartSettings();
  const autoView = usePriceScaleAutoView();
  const { push } = useUndo();
  const auto = autoView?.auto ?? null;

  return paneScaleMenuItems(
    {
      auto: auto?.isAuto(paneId) ?? true,
      inverted: auto?.isInverted(paneId) ?? false,
      position: settings.scale.position,
    },
    {
      setAuto: (on) => {
        const entry = auto?.setAuto(paneId, on) ?? null;
        if (entry !== null) {
          push(entry);
        }
      },
      setInverted: (on) => {
        const entry = auto?.setInverted(paneId, on) ?? null;
        if (entry !== null) {
          push(entry);
        }
      },
      change: (change) =>
        changePriceScale(chartPriceScaleStore(name), change, push),
      onMoreSettings,
    }
  );
}

/** Height of the time axis under the panes, px, when the chart cannot tell it. */
const TIME_AXIS_HEIGHT = 28;

/** The klinecharts pane of the time axis. */
const TIME_AXIS_PANE_ID = "x_axis_pane";

/**
 * Width of one corner button (the kit's `3xs` icon button), px: the gear, A and L fit side by
 * side in a 60 px price axis, the axis of a price with six characters.
 */
const CORNER_BUTTON_WIDTH = 20;

/** The size of the corner: the candle pane's price axis width, the time axis height. */
type CornerSize = { width: number; height: number };

/**
 * The corner's size, measured again only when the price axis or the time axis changes size
 * (klinecharts writes each widget's size into its style), so the corner does not render on a
 * scroll, a zoom or a tick that keeps the axes as they are.
 */
function useCornerSize(chart: Nullable<Chart>): CornerSize {
  const [size, setSize] = useState<CornerSize>({
    width: 0,
    height: TIME_AXIS_HEIGHT,
  });

  useEffect(() => {
    const pane = chart?.getDom(CANDLE_PANE_ID) ?? null;
    if (chart === null || pane === null) {
      return;
    }
    const measure = () => {
      const width = chart.getSize(CANDLE_PANE_ID, "yAxis")?.width ?? 0;
      const height =
        chart.getSize(TIME_AXIS_PANE_ID)?.height ?? TIME_AXIS_HEIGHT;
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height }
      );
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      [
        chart.getDom(CANDLE_PANE_ID, "yAxis"),
        chart.getDom(TIME_AXIS_PANE_ID),
      ].forEach((element) => {
        if (element !== null) {
          resize.observe(element);
        }
      });
      measure();
    };
    // A new axis name (a scale mode change) replaces the price axis' widget in the pane.
    const widgets = new MutationObserver(observe);
    widgets.observe(pane, { childList: true });
    observe();
    return () => {
      resize.disconnect();
      widgets.disconnect();
    };
  }, [chart]);

  return size;
}

/**
 * The corner under the price axis, right of the time axis (as in TradingView): the gear
 * opens the price-axis menu; "Toggle auto scale" (A) and "Toggle log scale" (L) show while the
 * corner is hovered or focused, where the price axis is wide enough for them beside the gear
 * (the menu has Auto and Logarithmic too). No % button. It places itself over the chart in the
 * chart's `floating` layer, inside the axes' corner: its buttons (`3xs`) fit the time axis row,
 * and it takes no width from the chart.
 */
export function PriceScaleCorner(options: PriceScaleMenuOptions) {
  const { name, compareActive } = options;
  const chart = useChart();
  const settings = useChartSettings();
  const autoView = usePriceScaleAutoView();
  const { push } = useUndo();
  const [view, setView] = useState(() => readPriceScaleMenuView(chart));
  const items = usePriceScaleMenuItems(options, view);
  const { width, height } = useCornerSize(chart);
  const side = settings.scale.position;
  const mode = effectivePriceScale(settings.priceScale, compareActive);
  const locked = mode === "linear" && settings.scale.lockRatio !== null;
  const auto = (autoView?.auto.isAuto(CANDLE_PANE_ID) ?? true) && !locked;
  // The gear opens the menu on a click (Enter, Space) or ArrowDown/ArrowUp: read the view then.
  const readView = () => setView(readPriceScaleMenuView(chart));
  // A, L and the gear stay inside the axes' corner: the toggles show only where they fit.
  const togglesFit = width >= 3 * CORNER_BUTTON_WIDTH;
  // The corner sits under the price axis, on its side: chart geometry, as its size.
  const placement: CSSProperties =
    side === "right" ? { right: 0 } : { left: 0 };

  const toggleAuto = () => {
    if (!auto && settings.scale.lockRatio !== null) {
      changePriceScale(
        chartPriceScaleStore(name),
        { kind: "lock_ratio", lockRatio: null },
        push
      );
    }
    const entry = autoView?.auto.setAuto(CANDLE_PANE_ID, !auto) ?? null;
    if (entry !== null) {
      push(entry);
    }
  };
  const toggleLog = () => {
    changePriceScale(
      chartPriceScaleStore(name),
      { kind: "mode", mode: togglePriceScale(settings.priceScale, "log") },
      push
    );
  };

  if (chart === null) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label="Price scale"
      className="group absolute bottom-0 flex items-center justify-end"
      style={{ ...placement, minWidth: width, height }}
    >
      {togglesFit ? (
        <div className="hidden items-center group-hover:flex group-focus-within:flex">
          <Button
            type="button"
            variant="icon-ghost"
            size="3xs"
            pressed={auto}
            aria-label="Toggle auto scale"
            title="Toggle auto scale"
            onClick={toggleAuto}
          >
            A
          </Button>
          <Button
            type="button"
            variant="icon-ghost"
            size="3xs"
            pressed={mode === "log"}
            disabled={compareActive}
            aria-label="Toggle log scale"
            title="Toggle log scale"
            onClick={toggleLog}
          >
            L
          </Button>
        </div>
      ) : null}
      <ActionMenu
        items={items}
        label="Price scale settings"
        align={side === "right" ? "end" : "start"}
        side="top"
        renderTrigger={() => (
          <Button
            type="button"
            variant="icon-ghost"
            size="3xs"
            aria-label="Price scale settings"
            title="Price scale settings"
            onClick={readView}
            onKeyDown={readView}
          >
            <Icon icon={Settings} size="sm" tone="current" />
          </Button>
        )}
      />
    </div>
  );
}
