import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Chart } from "klinecharts";
import { Button, Icon, Toolbar, Tooltip } from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { useCrosshairBar } from "../legend/useCrosshairBar";
import { usePaneBounds } from "../legend/usePaneBounds";
import type { ChartButtonsVisibility } from "../types/client/chart";
import { NAVIGATION_BUTTONS_GAP } from "./navigationArea";
import {
  BUTTON_SCROLL_BARS,
  ZOOM_IN_SCALE,
  ZOOM_OUT_SCALE,
  navigationButtonsShown,
  resetChartView,
  scrollBars,
  zoomAtCenter,
} from "./timeScaleActions";
import { useNavigationButtonsLift } from "./useNavigationButtonsLift";

type Props = {
  /** Settings → Canvas → Buttons → Navigation. */
  visibility: ChartButtonsVisibility;
  /** `canvas.marginRightBars`: the right margin Reset chart view restores. */
  marginRightBars: number;
  /** Resets the price scale with Reset chart view. */
  onResetPriceScale?: () => void;
};

type NavigationButton = {
  label: string;
  icon: typeof ZoomIn;
  run: (chart: Chart) => void;
};

/**
 * The navigation buttons at the bottom centre of the price pane: Zoom out, Zoom in, Scroll
 * left, Scroll right and Reset chart view. They show on mouse over the pane, always or never,
 * as the Canvas settings say. They never cover a trading line (an order, position or alert
 * line with its label and buttons), nor the pane's legend and pane buttons: over a line they
 * move up just above it, and with no room above it or under the legend (a collapsed pane) they
 * are invisible (`useNavigationButtonsLift`).
 */
export function NavigationButtons({
  visibility,
  marginRightBars,
  onResetPriceScale,
}: Props) {
  const chart = useChart();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const panes = usePaneBounds(chart, root);
  const crosshair = useCrosshairBar(chart, root);
  const [pointerOnButtons, setPointerOnButtons] = useState(false);
  const [buttonsBox, setButtonsBox] = useState<HTMLDivElement | null>(null);
  const pane = panes.find(({ paneId }) => paneId === CANDLE_PANE_ID);
  const lift = useNavigationButtonsLift(chart, pane, buttonsBox);
  const shown = navigationButtonsShown(
    visibility,
    crosshair.paneId,
    pointerOnButtons
  );

  const buttons: readonly NavigationButton[] = [
    {
      label: "Zoom out",
      icon: ZoomOut,
      run: (target) => zoomAtCenter(target, ZOOM_OUT_SCALE),
    },
    {
      label: "Zoom in",
      icon: ZoomIn,
      run: (target) => zoomAtCenter(target, ZOOM_IN_SCALE),
    },
    {
      label: "Scroll left",
      icon: ChevronLeft,
      run: (target) => scrollBars(target, BUTTON_SCROLL_BARS),
    },
    {
      label: "Scroll right",
      icon: ChevronRight,
      run: (target) => scrollBars(target, -BUTTON_SCROLL_BARS),
    },
    {
      label: "Reset chart view",
      icon: RotateCcw,
      run: (target) =>
        resetChartView(target, marginRightBars, onResetPriceScale),
    },
  ];

  return (
    <div ref={setRoot} className="pointer-events-none absolute inset-0">
      {chart !== null && pane !== undefined && shown ? (
        // `z-10` as the pane buttons: the library's canvas layers carry `z-index` 1 and 2, so
        // without it they cover the buttons and take their clicks.
        <div
          className="pointer-events-none absolute z-10 flex items-end justify-center"
          style={{
            top: pane.top,
            left: pane.left,
            width: pane.width,
            height: pane.height,
            paddingBottom: NAVIGATION_BUTTONS_GAP + (lift ?? 0),
          }}
        >
          {/* Invisible, not unmounted, without room: it keeps its size to be placed again. */}
          <div
            ref={setButtonsBox}
            className="pointer-events-auto"
            style={lift === null ? { visibility: "hidden" } : undefined}
            onPointerEnter={() => setPointerOnButtons(true)}
            onPointerLeave={() => setPointerOnButtons(false)}
          >
            <Toolbar
              ariaLabel="Navigation"
              appearance="floating"
              density="compact"
            >
              {buttons.map(({ label, icon, run }) => (
                <Tooltip key={label} content={label}>
                  <Button
                    type="button"
                    variant="icon-ghost"
                    size="xs"
                    aria-label={label}
                    onClick={() => run(chart)}
                  >
                    <Icon icon={icon} size="sm" tone="current" />
                  </Button>
                </Tooltip>
              ))}
            </Toolbar>
          </div>
        </div>
      ) : null}
    </div>
  );
}
