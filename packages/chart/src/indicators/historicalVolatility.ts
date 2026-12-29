import { registerIndicator } from "klinecharts";
import { HistoricalVolatility } from "@ltx-lab/ta";

import { barInterval, calcParam } from "./indicatorSeries";

type HistoricalVolatilityValue = { hv?: number };

// Inputs: Length. The annualisation reads the chart interval: per = 1 up to
// one day, 7 above.
registerIndicator<HistoricalVolatilityValue, number>({
  name: "Historical volatility",
  shortName: "HV",
  precision: 2,
  calcParams: [10],
  figures: [{ key: "hv", title: "HV: ", type: "line" }],
  calc: (dataList, indicator) => {
    const hv = new HistoricalVolatility(
      calcParam(indicator.calcParams, 0, 10),
      HistoricalVolatility.perOfInterval(barInterval(dataList))
    );
    return dataList.map(
      (bar): HistoricalVolatilityValue => ({ hv: hv.next(bar.close) })
    );
  },
});
