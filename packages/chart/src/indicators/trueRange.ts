import { KLineData, registerIndicator } from "klinecharts";
import { TrueRange } from "@ltx-lab/ta";

// A price series (price units, in its own pane): klinecharts gives it the symbol's price
// precision (legend, axis ticks, last-value and crosshair labels). Its pane comes from the
// Indicators dialog entry ("new"), not from the series.
registerIndicator({
  name: "TR",
  series: "price",
  figures: [{ key: "tr", title: "Tr: ", type: "line" }],
  calc: (kLineDataList: KLineData[]) => {
    const nextAtr = new TrueRange();

    return kLineDataList.map((kLineData) => ({
      tr: nextAtr.next(kLineData),
    }));
  },
});
