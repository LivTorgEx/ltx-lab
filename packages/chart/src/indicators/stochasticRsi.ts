import { registerIndicator } from "klinecharts";
import { StochasticRsi, type StochasticRsiOutput } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

// Inputs: K, D, RSI length, Stochastic length, RSI source.
registerIndicator<StochasticRsiOutput, number>({
  name: "Stochastic RSI",
  shortName: "Stoch RSI",
  calcParams: [3, 3, 14, 14, 3],
  figures: [
    { key: "k", title: "K: ", type: "line" },
    { key: "d", title: "D: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 4, "close");
    const stochasticRsi = new StochasticRsi(
      calcParam(params, 0, 3),
      calcParam(params, 1, 3),
      calcParam(params, 2, 14),
      calcParam(params, 3, 14)
    );
    return dataList.map((bar) => stochasticRsi.next(barSource(bar, source)));
  },
  draw: (params) => {
    drawLevels(params, [80, 50, 20]);
    return false;
  },
});
