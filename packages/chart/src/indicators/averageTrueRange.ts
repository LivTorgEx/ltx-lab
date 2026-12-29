import { registerIndicator } from "klinecharts";
import { AverageTrueRange } from "@ltx-lab/ta";

type AverageTrueRangeValue = {
  atr: number;
};

// A price series (price units, in its own pane): klinecharts gives it the symbol's price
// precision (legend, axis ticks, last-value and crosshair labels).
registerIndicator<AverageTrueRangeValue, number>({
  name: "ATR",
  calcParams: [10],
  series: "price",
  figures: [{ key: "atr", title: "Atr: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextAtr = new AverageTrueRange(period);

    return kLineDataList.map((kLineData) => ({
      atr: nextAtr.next(kLineData),
    }));
  },
});
