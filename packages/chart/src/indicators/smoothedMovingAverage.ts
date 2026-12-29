import { registerIndicator } from "klinecharts";
import { SmoothedMovingAverage } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

type SmoothedMovingAverageValue = { smma?: number };

// Inputs: Length, Source.
registerIndicator<SmoothedMovingAverageValue, number>({
  name: "Smoothed moving average",
  shortName: "Smoothed MA",
  series: "price",
  calcParams: [7, 3],
  figures: [{ key: "smma", title: "SMMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const smma = new SmoothedMovingAverage(calcParam(params, 0, 7));
    return dataList.map(
      (bar): SmoothedMovingAverageValue => ({
        smma: smma.next(barSource(bar, source)),
      })
    );
  },
});
