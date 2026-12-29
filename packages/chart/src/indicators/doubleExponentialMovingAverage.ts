import { registerIndicator } from "klinecharts";
import { DoubleExponentialMovingAverage } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

type DoubleExponentialMovingAverageValue = { dema?: number };

// Inputs: Length, Source.
registerIndicator<DoubleExponentialMovingAverageValue, number>({
  name: "Double exponential moving average",
  shortName: "DEMA",
  series: "price",
  calcParams: [9, 3],
  figures: [{ key: "dema", title: "DEMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const dema = new DoubleExponentialMovingAverage(calcParam(params, 0, 9));
    return dataList.map(
      (bar): DoubleExponentialMovingAverageValue => ({
        dema: dema.next(barSource(bar, source)),
      })
    );
  },
});
