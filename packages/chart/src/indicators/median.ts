import { registerIndicator } from "klinecharts";
import { Median, type MedianOutput } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

// Inputs: Median source, Median length, ATR length, ATR multiplier.
registerIndicator<MedianOutput, number>({
  name: "Median",
  shortName: "Median",
  series: "price",
  calcParams: [4, 3, 14, 2],
  figures: [
    { key: "median", title: "Median: ", type: "line" },
    { key: "upper", title: "Upper band: ", type: "line" },
    { key: "lower", title: "Lower band: ", type: "line" },
    { key: "medianEma", title: "Median EMA: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "hl2");
    const median = new Median(
      calcParam(params, 1, 3),
      calcParam(params, 2, 14),
      calcParam(params, 3, 2)
    );
    return dataList.map((bar) => median.next(barSource(bar, source), bar));
  },
});
