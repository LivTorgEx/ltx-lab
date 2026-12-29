import { useChartHotkey } from "../hooks/ui/useChartHotkey";
import type { Chart, Nullable } from "klinecharts";

import { shortcutCombo } from "../constants/shortcuts";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import {
  ARROW_SCROLL_BARS,
  FURTHER_SCROLL_BARS,
  ZOOM_IN_SCALE,
  ZOOM_OUT_SCALE,
  resetChartView,
  resetTimeScale,
  scrollBars,
  scrollToFirstBar,
  scrollToNewestBar,
  zoomTimeScale,
} from "./timeScaleActions";

type Options = {
  chart: Nullable<Chart>;
  /** Keyboard shortcuts of this chart are on (the active chart). */
  enabled: boolean;
  /** `canvas.marginRightBars`: the right margin the resets restore. */
  marginRightBars: number;
  /** Alt+G: opens Go to. */
  onGoTo: () => void;
  /** Resets the price scale with Reset chart view (Alt+R). */
  onResetPriceScale?: () => void;
};

/** The roles of controls that use the arrow keys themselves. */
const ARROW_KEY_WIDGETS =
  '[role="toolbar"], [role="menu"], [role="menubar"], [role="listbox"], [role="tablist"], [role="grid"], [role="slider"], [role="radiogroup"], [role="dialog"], [role="alertdialog"]';

function isArrowKeyWidget(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(ARROW_KEY_WIDGETS) !== null
  );
}

/**
 * The chart's navigation keys (TradingView's shortcut list): Left / Right move one bar,
 * Ctrl+Left / Ctrl+Right further, Alt+Shift+Left / Alt+Shift+Right to the first or last bar,
 * Ctrl+Up / Ctrl+Down zoom, Alt+G Go to, Alt+R Reset chart view, Ctrl+Alt+Q Reset time scale.
 * Left / Right are left to a selected drawing (it moves); they scroll during a bar replay too
 * (the replay steps with Shift+Right, `replayKeyCommand`). Every arrow key is left to the
 * controls that use them (toolbars, menus, dialogs).
 */
export function useNavigationHotkeys({
  chart,
  enabled,
  marginRightBars,
  onGoTo,
  onResetPriceScale,
}: Options): void {
  const drawings = useDrawingSession();
  const on = enabled && chart !== null;
  // A selected drawing moves with the plain arrows.
  const plainArrows = on && (drawings === null || drawings.selected === null);

  const run =
    (action: (target: Chart) => void, arrows: boolean) =>
    (event: KeyboardEvent) => {
      if (chart === null || (arrows && isArrowKeyWidget(event.target))) {
        return;
      }
      event.preventDefault();
      action(chart);
    };

  useChartHotkey(
    shortcutCombo("move_bar_left"),
    run((target) => scrollBars(target, ARROW_SCROLL_BARS), true),
    { enabled: plainArrows }
  );
  useChartHotkey(
    shortcutCombo("move_bar_right"),
    run((target) => scrollBars(target, -ARROW_SCROLL_BARS), true),
    { enabled: plainArrows }
  );
  useChartHotkey(
    shortcutCombo("move_further_left"),
    run((target) => scrollBars(target, FURTHER_SCROLL_BARS), true),
    { enabled: on }
  );
  useChartHotkey(
    shortcutCombo("move_further_right"),
    run((target) => scrollBars(target, -FURTHER_SCROLL_BARS), true),
    { enabled: on }
  );
  useChartHotkey(shortcutCombo("first_bar"), run(scrollToFirstBar, true), {
    enabled: on,
  });
  useChartHotkey(shortcutCombo("last_bar"), run(scrollToNewestBar, true), {
    enabled: on,
  });
  useChartHotkey(
    shortcutCombo("zoom_in"),
    run((target) => zoomTimeScale(target, ZOOM_IN_SCALE), true),
    { enabled: on }
  );
  useChartHotkey(
    shortcutCombo("zoom_out"),
    run((target) => zoomTimeScale(target, ZOOM_OUT_SCALE), true),
    { enabled: on }
  );
  useChartHotkey(
    shortcutCombo("go_to_date"),
    run(() => onGoTo(), false),
    { enabled: on }
  );
  useChartHotkey(
    shortcutCombo("reset_view"),
    run(
      (target) => resetChartView(target, marginRightBars, onResetPriceScale),
      false
    ),
    { enabled: on }
  );
  useChartHotkey(
    shortcutCombo("reset_time_scale"),
    run((target) => resetTimeScale(target, marginRightBars), false),
    { enabled: on }
  );
}
