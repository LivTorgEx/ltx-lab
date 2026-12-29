import { registerIndicator } from "klinecharts";
import {
  RollingPeriodHighLow,
  type RollingPeriodHighLowOutput,
} from "@ltx-lab/ta";

import { calcCalendarPeriod, calcParam } from "./indicatorSeries";

// Inputs: Length, Timeframe (index of CALENDAR_PERIODS, 1W by default).
registerIndicator<RollingPeriodHighLowOutput, number>({
  name: "Rolling-period high/low",
  shortName: "Rolling-period high/low",
  series: "price",
  calcParams: [52, 1],
  figures: [
    { key: "high", title: "Rolling high: ", type: "line" },
    { key: "low", title: "Rolling low: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const rolling = new RollingPeriodHighLow(
      calcParam(params, 0, 52),
      calcCalendarPeriod(params, 1, "week")
    );
    return dataList.map((bar) => rolling.next(bar));
  },
});
