import { registerIndicator } from "klinecharts";
import { LeastSquaresMovingAverage } from "@ltx-lab/ta";

type LeastSquaresMovingAverageValue = {
  lsma?: number;
};

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<LeastSquaresMovingAverageValue, number>({
  name: "LSMA",
  series: "price",
  calcParams: [50],
  figures: [{ key: "lsma", title: "LSMA: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextLSMA = new LeastSquaresMovingAverage(period);

    return kLineDataList.map(
      (kLineData): LeastSquaresMovingAverageValue => ({
        lsma: nextLSMA.next(kLineData),
      })
    );
  },
});
