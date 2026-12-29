import { registerIndicator } from "klinecharts";

import { calcCalendarPeriod } from "./indicatorSeries";
import {
  VOLUME_DELTA_FIGURES,
  drawVolumeDeltaCandles,
  volumeDeltaRows,
  volumeDeltaTimeframe,
  type VolumeDeltaData,
  type VolumeDeltaValue,
} from "./volumeDeltaCandles";

// Inputs: Anchor period (1D / 1W / 1M / 3M / 12M as the index of
// CALENDAR_PERIODS), Use custom timeframe, Timeframe (seconds). The volume
// delta of each bar, from the lower-timeframe bars the app sets on
// `extendData`, accumulates until a new anchor period; without them no
// candle is drawn.
registerIndicator<VolumeDeltaValue, number, VolumeDeltaData | undefined>({
  name: "Cumulative volume delta",
  shortName: "CVD",
  precision: 2,
  calcParams: [0, 0, 60],
  extendData: undefined,
  figures: VOLUME_DELTA_FIGURES,
  calc: (dataList, indicator) =>
    volumeDeltaRows(
      dataList,
      indicator.extendData,
      volumeDeltaTimeframe(dataList, indicator.calcParams, 1),
      calcCalendarPeriod(indicator.calcParams, 0, "day")
    ),
  draw: (params) => {
    drawVolumeDeltaCandles(params);
    return true;
  },
});
