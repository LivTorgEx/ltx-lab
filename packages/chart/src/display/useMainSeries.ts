import { useEffect } from "react";
import type { Chart } from "klinecharts";

import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import {
  MAIN_SERIES_INDICATOR_ID,
  MAIN_SERIES_INDICATOR_NAME,
  mainSeriesCalc,
  mainSeriesDraw,
  type MainSeriesSpec,
} from "../indicators/mainSeries";

/**
 * Keeps the chart's main-series indicator on the candle pane and draws `spec` with it: the
 * chart types klinecharts has no style for, and the price sources its line and area cannot
 * follow (`chartTypeDrawing`), and the in-pane high and low marks. The indicator is created
 * once per chart, so it keeps its place under the indicators added after it; a spec change only
 * replaces its calc and draw.
 */
export function useMainSeries(chart: Chart | null, spec: MainSeriesSpec): void {
  const { chartType, styles, theme, visible, highLowMarks } = spec;

  useEffect(() => {
    if (chart === null) {
      return;
    }
    chart.createIndicator(
      {
        name: MAIN_SERIES_INDICATOR_NAME,
        id: MAIN_SERIES_INDICATOR_ID,
        paneId: CANDLE_PANE_ID,
      },
      true
    );
    return () => {
      chart.removeIndicator({ id: MAIN_SERIES_INDICATOR_ID });
    };
  }, [chart]);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const current: MainSeriesSpec = {
      chartType,
      styles,
      theme,
      visible,
      highLowMarks,
    };
    chart.overrideIndicator({
      name: MAIN_SERIES_INDICATOR_NAME,
      id: MAIN_SERIES_INDICATOR_ID,
      calc: mainSeriesCalc(current),
      draw: mainSeriesDraw(current),
    });
  }, [chart, chartType, styles, theme, visible, highLowMarks]);
}
