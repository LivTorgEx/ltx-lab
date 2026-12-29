import { registerIndicator } from "klinecharts";
import { HullMovingAverage } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

type HullMovingAverageValue = { hma?: number };

// Inputs: Length, Source.
registerIndicator<HullMovingAverageValue, number>({
  name: "Hull moving average",
  shortName: "HMA",
  series: "price",
  calcParams: [9, 3],
  figures: [{ key: "hma", title: "HMA: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const hma = new HullMovingAverage(calcParam(params, 0, 9));
    return dataList.map(
      (bar): HullMovingAverageValue => ({
        hma: hma.next(barSource(bar, source)),
      })
    );
  },
});
