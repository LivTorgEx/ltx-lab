import { registerIndicator } from "klinecharts";
import { EmaCross, type EmaCrossOutput } from "@ltx-lab/ta";

// A price series: klinecharts gives it the symbol's price precision (legend, last-value and
// crosshair labels, and the price axis width).
registerIndicator<EmaCrossOutput, number>({
  name: "EMACross",
  shortName: "EMACross",
  calcParams: [9, 26],
  series: "price",
  figures: [
    { key: "emaFast", title: "Fast: ", type: "line" },
    { key: "emaSlow", title: "Slow: ", type: "line" },
  ],
  calc: (kLineDataList, indicator) => {
    const [periodFast, periodSlow] = indicator.calcParams;
    const emaCross = new EmaCross(periodFast, periodSlow);

    return kLineDataList.map(emaCross.next);
  },
});
