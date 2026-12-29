import { registerIndicator } from "klinecharts";
import { RelativeMovingAverage } from "@ltx-lab/ta";

type RelativeMovingAverageValue = {
  rma: number;
};

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<RelativeMovingAverageValue, number>({
  name: "RMA",
  calcParams: [14],
  series: "price",
  figures: [{ key: "rma", title: "RMA: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextRMA = new RelativeMovingAverage(period);

    return kLineDataList.map((kLineData) => ({
      rma: nextRMA.next(kLineData.close),
    }));
  },
});
