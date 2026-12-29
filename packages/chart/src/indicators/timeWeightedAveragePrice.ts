import { registerIndicator } from "klinecharts";
import { TimeWeightedAveragePrice } from "@ltx-lab/ta";

import {
  barSource,
  calcCalendarPeriod,
  calcParam,
  calcSource,
  shiftSeries,
} from "./indicatorSeries";

type TimeWeightedAveragePriceValue = { twap?: number };

// Inputs: Anchor period (index of CALENDAR_PERIODS: 1D, 1W, 1M, 3M, 12M),
// Source, Offset.
registerIndicator<TimeWeightedAveragePriceValue, number>({
  name: "Time-weighted average price",
  shortName: "TWAP",
  series: "price",
  calcParams: [0, 6, 0],
  figures: [{ key: "twap", title: "TWAP: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "ohlc4");
    const twap = new TimeWeightedAveragePrice(
      calcCalendarPeriod(params, 0, "day")
    );
    const values = dataList.map((bar) =>
      twap.next(bar.timestamp, barSource(bar, source))
    );
    return shiftSeries(values, calcParam(params, 2, 0), undefined).map(
      (value): TimeWeightedAveragePriceValue => ({ twap: value })
    );
  },
});
