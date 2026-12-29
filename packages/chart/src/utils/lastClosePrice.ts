import type { Chart, Nullable } from "klinecharts";

import { lastRealBar } from "../forecast/forecastData";

/**
 * The real close of the chart's last real bar (a Heikin Ashi bar keeps it in `rawClose`;
 * forecast candles are left out); `null` before the bars load.
 */
export function lastClosePrice(
  chart: Nullable<Pick<Chart, "getDataList">>
): number | null {
  const last = lastRealBar(chart?.getDataList() ?? []);
  return last === undefined ? null : (last.rawClose ?? last.close);
}
