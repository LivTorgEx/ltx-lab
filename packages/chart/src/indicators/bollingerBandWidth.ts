import { registerIndicator } from "klinecharts";
import { BollingerBandWidth, type BollingerBandWidthOutput } from "@ltx-lab/ta";

import { barSource, calcParam, calcSource } from "./indicatorSeries";

// Inputs: Length, Source, StdDev, Highest expansion length, Lowest contraction length.
registerIndicator<BollingerBandWidthOutput, number>({
  name: "Bollinger BandWidth",
  shortName: "BBW",
  precision: 2,
  calcParams: [20, 3, 2, 125, 125],
  figures: [
    { key: "bbw", title: "Bollinger BandWidth: ", type: "line" },
    { key: "highestExpansion", title: "Highest expansion: ", type: "line" },
    { key: "lowestContraction", title: "Lowest contraction: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const bollingerBandWidth = new BollingerBandWidth(
      calcParam(params, 0, 20),
      calcParam(params, 2, 2),
      calcParam(params, 3, 125),
      calcParam(params, 4, 125)
    );
    return dataList.map((bar) =>
      bollingerBandWidth.next(barSource(bar, source))
    );
  },
});
