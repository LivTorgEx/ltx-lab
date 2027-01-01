import { registerOverlay } from "klinecharts";

import type { KLineChartNotice } from "../types/client/notice";
import { FORECAST_PATH_TEMPLATE } from "./forecastPathOverlay";
import { FORECAST_START_TEMPLATE } from "./forecastStartOverlay";
import type { ChartForecastProps } from "./types";
import { useForecastTool } from "./useForecastTool";

registerOverlay(FORECAST_PATH_TEMPLATE);
registerOverlay(FORECAST_START_TEMPLATE);

type Props = {
  /** `KLineChart`'s `forecast`; `null` while the chart has none. */
  forecast: ChartForecastProps | null;
  /** `KLineChart`'s `onNotice`: forecast points that were not placed are reported through it. */
  onNotice: ((notice: KLineChartNotice) => void) | undefined;
};

/**
 * The Simulation's forecast on the chart (`useForecastTool`): the Forecast row's path, its
 * transient drawing and the start mark, and the armed state of the tool for the host
 * (`forecast.onArmedChange`: armed, then finished, cancelled or unusable). The forecast candles
 * are the chart's own data (`KLineDataLoader`). Mounted inside the chart's
 * `DrawingSessionProvider`; it renders nothing itself.
 */
export function KLineChartForecast({ forecast, onNotice }: Props) {
  useForecastTool(forecast, onNotice);
  return null;
}
