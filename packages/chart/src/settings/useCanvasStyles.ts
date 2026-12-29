import { useEffect, useMemo } from "react";
import type { Nullable } from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import type { ChartSettingsCanvas } from "../types/client/chart";
import {
  applyCanvasMargins,
  applyCanvasRightMargin,
  canvasStyles,
  type CanvasLayoutChart,
  type CanvasStyleFragment,
} from "./canvasStyles";

/**
 * Settings → Canvas on `chart`. Returns the style fragment for the style composer (grid,
 * crosshair, pane separators; the composer applies it, this hook never calls `setStyles`) and
 * applies the margins:
 * - Top and bottom: checked after every render, once the frame's other chart effects ran,
 *   because a price scale change recreates the scale with klinecharts' default gap.
 * - Right: when the chart or the right margin changes (it moves the view, so not on
 *   other renders).
 */
export function useCanvasStyles(
  chart: Nullable<CanvasLayoutChart>,
  canvas: ChartSettingsCanvas,
  theme: ChartTheme
): CanvasStyleFragment {
  const { marginTop, marginBottom, marginRightBars } = canvas;

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      applyCanvasMargins(chart, { marginTop, marginBottom });
    });
    return () => cancelAnimationFrame(frame);
  });

  useEffect(() => {
    if (chart !== null) {
      applyCanvasRightMargin(chart, { marginRightBars });
    }
  }, [chart, marginRightBars]);

  return useMemo(() => canvasStyles(canvas, theme), [canvas, theme]);
}
