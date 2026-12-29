import { registerIndicator } from "klinecharts";
import { WeightedMovingAverage } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  shiftSeries,
} from "./indicatorSeries";

type WeightedMovingAverageValue = { wma?: number };

// Inputs: Length, Source, Offset.
registerIndicator<WeightedMovingAverageValue, number>({
  name: "Weighted moving average",
  shortName: "WMA",
  series: "price",
  calcParams: [9, 3, 0],
  figures: [{ key: "wma", title: "WMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const wma = new WeightedMovingAverage(calcParam(params, 0, 9));
    const values = dataList.map((bar) => wma.next(barSource(bar, source)));
    return shiftSeries(values, calcParam(params, 2, 0), undefined).map(
      (wmaValue): WeightedMovingAverageValue => ({ wma: wmaValue })
    );
  },
});
