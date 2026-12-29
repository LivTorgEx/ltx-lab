import { registerIndicator } from "klinecharts";
import { ChandeKrollStop, type ChandeKrollStopOutput } from "@ltx-lab/ta";

import { calcParam } from "./indicatorSeries";

// Inputs: ATR length (p), ATR coefficient (x), Stop length (q).
registerIndicator<ChandeKrollStopOutput, number>({
  name: "Chande Kroll stop",
  shortName: "Chande Kroll stop",
  series: "price",
  calcParams: [10, 1, 9],
  figures: [
    { key: "stopLong", title: "Stop long: ", type: "line" },
    { key: "stopShort", title: "Stop short: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const stop = new ChandeKrollStop(
      calcParam(params, 0, 10),
      calcParam(params, 1, 1),
      calcParam(params, 2, 9)
    );
    return dataList.map((bar) => stop.next(bar));
  },
});
