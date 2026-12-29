import { registerIndicator } from "klinecharts";
import { SimpleMovingAverage } from "@ltx-lab/ta";

type SimpleMovingAverageOutput = {
  sma: number;
};

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<SimpleMovingAverageOutput, number>({
  name: "LTE_SMA",
  shortName: "SMA",
  series: "price",
  calcParams: [9],
  figures: [{ key: "sma", title: "SMA: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [periodK] = indicator.calcParams;
    const nextSMA = new SimpleMovingAverage(periodK);

    return kLineDataList.map(
      (kLineData): SimpleMovingAverageOutput => ({
        sma: nextSMA.next(kLineData.close),
      })
    );
  },
});
