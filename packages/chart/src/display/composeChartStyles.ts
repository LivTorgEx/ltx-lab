// The chart's one style object. klinecharts' `setStyles(themeMode)` merges the
// whole preset into the chart's styles, so separate `setStyles` calls of the chart's parts
// overwrite each other; the chart applies the preset and then this object in one effect.

import { utils, type DeepPartial, type Styles } from "klinecharts";

import { derivedChartTypeStyles } from "../chartTypes/derivedGeometry";
import { LEGEND_STYLES, MAIN_SERIES_HIDDEN_STYLES } from "../constants/style";
import { cursorStyles } from "../overlays/pointerEffect";
import type { CanvasStyleFragment } from "../settings/canvasStyles";
import type {
  ChartDrawingCursor,
  ChartSettingsScale,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { ChartTheme } from "./chartTheme";
import { isTimeBasedChartType } from "./chartType";
import { countdownShown } from "./countdown";
import { priceMarkStyles } from "./priceScaleLabels";

/** What the chart's styles are built from. */
export type ChartStyleInput = {
  chartType: ChartType;
  /** Settings → Symbol per chart type. */
  chartStyles: ChartTypeStyles;
  /** The legend's eye of the symbol row. */
  mainSeriesVisible: boolean;
  /** Settings → Scales and lines and the price-axis menu. */
  scale: ChartSettingsScale;
  /** The chart interval, seconds: the countdown to the bar's close needs one. */
  timeframe: number;
  /** Settings → Canvas (`settings/useCanvasStyles.ts`). */
  canvas: CanvasStyleFragment;
  /** The Cursors group of the left toolbar. */
  cursor: ChartDrawingCursor;
  theme: ChartTheme;
  /** The Simulation's forecast candles are in the chart data (`useForecastSource`). */
  forecastShown: boolean;
};

/**
 * The chart's styles over the theme preset: the legend (no canvas tooltips), the chart type's
 * candle colours (the hollow rule and the projection colours as per-bar callbacks), the price
 * marks and the countdown, Settings → Canvas and the cursor's crosshair lines. With the
 * legend's eye off, the main series and its price marks are not drawn. Each part is a pure
 * fragment, later parts win.
 */
export function composeChartStyles(
  input: ChartStyleInput
): DeepPartial<Styles> {
  const {
    chartType,
    chartStyles,
    mainSeriesVisible,
    scale,
    timeframe,
    canvas,
    cursor,
    theme,
    forecastShown,
  } = input;
  const fragments: readonly DeepPartial<Styles>[] = [
    LEGEND_STYLES,
    derivedChartTypeStyles(chartType, chartStyles, theme, mainSeriesVisible),
    priceMarkStyles({
      labels: scale.labels,
      lines: scale.lines,
      axisVisible: scale.visible,
      countdownAvailable:
        countdownShown(timeframe) && isTimeBasedChartType(chartType),
      forecast: forecastShown,
      theme,
    }),
    canvas,
    cursorStyles(cursor),
    ...(mainSeriesVisible ? [] : [MAIN_SERIES_HIDDEN_STYLES]),
  ];
  const composed: DeepPartial<Styles> = {};
  fragments.forEach((fragment) => utils.merge(composed, fragment));
  return composed;
}
