import { registerIndicator } from "klinecharts";
import { VolumeWeightedMovingAverage } from "@ltx-lab/ta";

import {
  barSource,
  barVolume,
  calcParam,
  calcSource,
  shiftSeries,
} from "./indicatorSeries";

type VolumeWeightedMovingAverageValue = { vwma?: number };

// Inputs: Length, Source, Offset.
registerIndicator<VolumeWeightedMovingAverageValue, number>({
  name: "Volume-weighted moving average",
  shortName: "VWMA",
  series: "price",
  calcParams: [20, 3, 0],
  figures: [{ key: "vwma", title: "VWMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const vwma = new VolumeWeightedMovingAverage(calcParam(params, 0, 20));
    const values = dataList.map((bar) =>
      vwma.next(barSource(bar, source), barVolume(bar))
    );
    return shiftSeries(values, calcParam(params, 2, 0), undefined).map(
      (vwmaValue): VolumeWeightedMovingAverageValue => ({ vwma: vwmaValue })
    );
  },
});
