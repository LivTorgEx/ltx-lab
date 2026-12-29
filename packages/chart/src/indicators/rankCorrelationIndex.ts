import { registerIndicator } from "klinecharts";
import {
  IndicatorSmoothing,
  RankCorrelationIndex,
  smoothingTypeAt,
} from "@ltx-lab/ta";

import {
  barSource,
  barVolume,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type RankCorrelationIndexValue = {
  rci?: number;
  ma?: number;
  upper?: number;
  lower?: number;
};

// Inputs: Source, RCI length; Smoothing: Type (index of SMOOTHING_TYPES,
// SMA by default), Length, BB StdDev.
registerIndicator<RankCorrelationIndexValue, number>({
  name: "Rank correlation index",
  shortName: "RCI",
  precision: 2,
  calcParams: [3, 10, 1, 14, 2],
  figures: [
    { key: "rci", title: "RCI: ", type: "line" },
    { key: "ma", title: "RCI-based MA: ", type: "line" },
    { key: "upper", title: "Upper Bollinger Band: ", type: "line" },
    { key: "lower", title: "Lower Bollinger Band: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const rci = new RankCorrelationIndex(calcParam(params, 1, 10));
    const smoothing = new IndicatorSmoothing(
      smoothingTypeAt(calcParam(params, 2, 1), "SMA"),
      calcParam(params, 3, 14),
      calcParam(params, 4, 2)
    );
    return dataList.map((bar): RankCorrelationIndexValue => {
      const value = rci.next(barSource(bar, source));
      return { rci: value, ...smoothing.next(value, barVolume(bar)) };
    });
  },
  draw: (params) => {
    drawLevels(params, [80, 0, -80]);
    return false;
  },
});
