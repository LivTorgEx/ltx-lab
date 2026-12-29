import { registerIndicator } from "klinecharts";
import { BollingerBandsPercentB } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type BollingerBandsPercentBValue = { bbr?: number };

// Inputs: Length, Source, StdDev.
registerIndicator<BollingerBandsPercentBValue, number>({
  name: "Bollinger Bands %b",
  shortName: "BB %b",
  precision: 2,
  calcParams: [20, 3, 2],
  figures: [{ key: "bbr", title: "Bollinger Bands %b: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const bollingerBandsPercentB = new BollingerBandsPercentB(
      calcParam(params, 0, 20),
      calcParam(params, 2, 2)
    );
    return dataList.map(
      (bar): BollingerBandsPercentBValue => ({
        bbr: bollingerBandsPercentB.next(barSource(bar, source)),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [1, 0.5, 0]);
    return false;
  },
});
