// Settings → Canvas on the chart: the style fragment for the style composer
// (`display/composeChartStyles.ts`: grid, crosshair, pane separators) and the layout parts
// that are not styles (price pane margins, right margin).

import type { AxisGap, LineStyle, YAxis, YAxisOverride } from "klinecharts";

import { resolveChartColor } from "../display/chartColor";
import type { ChartTheme } from "../display/chartTheme";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import type {
  ChartLineStyle,
  ChartSettingsCanvas,
} from "../types/client/chart";

/** A crosshair line's dash: klinecharts draws solid or dashed lines with a dash pattern. */
export type CanvasCrosshairLine = Pick<LineStyle, "style" | "dashedValue">;

/** The Canvas tab's part of the chart styles (a fragment of klinecharts `Styles`). */
export type CanvasStyleFragment = {
  grid: { horizontal: { show: boolean }; vertical: { show: boolean } };
  crosshair: {
    horizontal: { line: CanvasCrosshairLine };
    vertical: { line: CanvasCrosshairLine };
  };
  separator: { color: string };
};

/**
 * The crosshair line of each Canvas line style. Dashed is today's crosshair (klinecharts'
 * own 4 px dash, 2 px gap); dotted is one-pixel dots and gaps, TradingView's dotted pattern
 * at width 1 (unverified; `drawings/drawingStyles.ts`).
 */
const CROSSHAIR_LINES: Readonly<Record<ChartLineStyle, CanvasCrosshairLine>> = {
  solid: { style: "solid", dashedValue: [] },
  dashed: { style: "dashed", dashedValue: [4, 2] },
  dotted: { style: "dashed", dashedValue: [1, 1] },
};

/**
 * The chart styles of Settings → Canvas in `theme` colours: the grid directions shown, the
 * crosshair line style and the pane separator colour. Every field is set, so the composer's
 * next apply never keeps a value of the previous settings.
 */
export function canvasStyles(
  canvas: ChartSettingsCanvas,
  theme: ChartTheme
): CanvasStyleFragment {
  const line = CROSSHAIR_LINES[canvas.crosshairStyle];
  return {
    grid: {
      horizontal: { show: canvas.gridHorizontal },
      vertical: { show: canvas.gridVertical },
    },
    crosshair: {
      horizontal: { line: { ...line, dashedValue: [...line.dashedValue] } },
      vertical: { line: { ...line, dashedValue: [...line.dashedValue] } },
    },
    separator: { color: resolveChartColor(canvas.paneSeparatorColor, theme) },
  };
}

/**
 * Largest gap ratio: klinecharts reads a gap of 1 and above as pixels, so a margin of 100 %
 * stays a ratio just under the data range.
 */
const MAX_GAP_RATIO = 0.99;

/**
 * The price axis gap of the Canvas margins: the top and bottom margins (percent) as
 * klinecharts' gap ratios of the data range. The defaults (20 %, 10 %) are klinecharts' own
 * gap, today's chart.
 */
export function canvasAxisGap(
  canvas: Pick<ChartSettingsCanvas, "marginTop" | "marginBottom">
): Required<AxisGap> {
  const ratio = (percent: number) =>
    Math.min(MAX_GAP_RATIO, Math.max(0, percent / 100));
  return { top: ratio(canvas.marginTop), bottom: ratio(canvas.marginBottom) };
}

/** The space right of the last bar, in pixels: the right margin's bars at `barSpace`. */
export function canvasRightOffset(
  canvas: Pick<ChartSettingsCanvas, "marginRightBars">,
  barSpace: number
): number {
  return Math.max(0, canvas.marginRightBars) * barSpace;
}

/** What the Canvas margins use of a chart (a klinecharts `Chart` is one). */
export type CanvasLayoutChart = {
  getYAxes: (filter: { paneId: string }) => Pick<YAxis, "id" | "gap">[];
  overrideYAxis: (axis: YAxisOverride) => void;
  getBarSpace: () => { bar: number };
  setOffsetRightDistance: (distance: number) => void;
};

/**
 * Applies the top and bottom margins to the price pane's own scale (the series' scale; the
 * scales of compares and of Volume keep theirs). The scale is overridden only when its gap
 * differs, because an override drops a range the user dragged. Returns whether it changed.
 */
export function applyCanvasMargins(
  chart: CanvasLayoutChart,
  canvas: Pick<ChartSettingsCanvas, "marginTop" | "marginBottom">
): boolean {
  const axis = chart.getYAxes({ paneId: CANDLE_PANE_ID })[0];
  if (axis === undefined) {
    return false;
  }
  const gap = canvasAxisGap(canvas);
  if (axis.gap.top === gap.top && axis.gap.bottom === gap.bottom) {
    return false;
  }
  chart.overrideYAxis({ paneId: CANDLE_PANE_ID, id: axis.id, gap });
  return true;
}

/** Applies the right margin: `marginRightBars` bars of the current bar space. */
export function applyCanvasRightMargin(
  chart: CanvasLayoutChart,
  canvas: Pick<ChartSettingsCanvas, "marginRightBars">
): void {
  chart.setOffsetRightDistance(
    canvasRightOffset(canvas, chart.getBarSpace().bar)
  );
}
