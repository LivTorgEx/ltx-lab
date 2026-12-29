import { registerIndicator } from "klinecharts";
import {
  IndicatorSmoothing,
  RelativeVolatilityIndex,
  smoothingTypeAt,
} from "@ltx-lab/ta";

import {
  barVolume,
  calcParam,
  drawLevels,
  shiftSeries,
} from "./indicatorSeries";

type RelativeVolatilityIndexValue = {
  rvi?: number;
  ma?: number;
  upper?: number;
  lower?: number;
};

const EMPTY: RelativeVolatilityIndexValue = {};

// Inputs: Length, Offset; Smoothing: Type (index of SMOOTHING_TYPES, SMA by
// default), Length, BB StdDev.
registerIndicator<RelativeVolatilityIndexValue, number>({
  name: "Relative volatility index",
  shortName: "Rel volatility idx",
  precision: 2,
  calcParams: [10, 0, 1, 14, 2],
  figures: [
    { key: "rvi", title: "RVI: ", type: "line" },
    { key: "ma", title: "RVI-based MA: ", type: "line" },
    { key: "upper", title: "Upper Bollinger Band: ", type: "line" },
    { key: "lower", title: "Lower Bollinger Band: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const rvi = new RelativeVolatilityIndex(calcParam(params, 0, 10));
    const smoothing = new IndicatorSmoothing(
      smoothingTypeAt(calcParam(params, 2, 1), "SMA"),
      calcParam(params, 3, 14),
      calcParam(params, 4, 2)
    );
    const rows = dataList.map((bar): RelativeVolatilityIndexValue => {
      const value = rvi.next(bar.close);
      return { rvi: value, ...smoothing.next(value, barVolume(bar)) };
    });
    // The Offset input moves the RVI plot only.
    const shifted = shiftSeries(rows, calcParam(params, 1, 0), EMPTY);
    return rows.map((row, index) => ({
      ...row,
      rvi: shifted[index]?.rvi,
    }));
  },
  draw: (params) => {
    drawLevels(params, [80, 50, 20]);
    return false;
  },
});
