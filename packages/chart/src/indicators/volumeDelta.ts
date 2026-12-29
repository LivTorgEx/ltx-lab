import { registerIndicator } from "klinecharts";

import {
  VOLUME_DELTA_FIGURES,
  drawVolumeDeltaCandles,
  volumeDeltaRows,
  volumeDeltaTimeframe,
  type VolumeDeltaData,
  type VolumeDeltaValue,
} from "./volumeDeltaCandles";

// Inputs: Use custom timeframe, Timeframe (seconds). Each bar's volume
// delta from the lower-timeframe bars the app sets on `extendData`; without
// them no candle is drawn.
registerIndicator<VolumeDeltaValue, number, VolumeDeltaData | undefined>({
  name: "Volume delta",
  shortName: "Volume delta",
  precision: 2,
  calcParams: [0, 60],
  extendData: undefined,
  figures: VOLUME_DELTA_FIGURES,
  calc: (dataList, indicator) =>
    volumeDeltaRows(
      dataList,
      indicator.extendData,
      volumeDeltaTimeframe(dataList, indicator.calcParams, 0),
      undefined
    ),
  draw: (params) => {
    drawVolumeDeltaCandles(params);
    return true;
  },
});
