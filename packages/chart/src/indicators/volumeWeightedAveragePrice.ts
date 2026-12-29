import { registerIndicator } from "klinecharts";
import { VWAP_ANCHORS, VolumeWeightedAveragePrice } from "@ltx-lab/ta";

import {
  barInterval,
  barSource,
  barVolume,
  calcFlag,
  calcParam,
  calcSource,
  fillBetween,
  shiftSeries,
  themeLineColor,
  visibleIndexes,
} from "./indicatorSeries";

type VwapValue = {
  vwap?: number;
  upper1?: number;
  lower1?: number;
  upper2?: number;
  lower2?: number;
  upper3?: number;
  lower3?: number;
};

const DAY_MS = 86_400_000;
const BANDS = [1, 2, 3] as const;

// Inputs: Hide VWAP on 1D or above (0 / 1), Anchor period (index of
// VWAP_ANCHORS), Source, Offset, Bands calculation mode (0 standard
// deviation, 1 percentage), then per band #1 to #3: shown (0 / 1) and
// multiplier. Each shown band pair is filled.
registerIndicator<VwapValue, number>({
  name: "Volume-weighted average price",
  shortName: "VWAP",
  series: "price",
  calcParams: [0, 0, 5, 0, 0, 1, 1, 0, 2, 0, 3],
  figures: [
    { key: "vwap", title: "VWAP: ", type: "line" },
    { key: "upper1", title: "Upper band #1: ", type: "line" },
    { key: "lower1", title: "Lower band #1: ", type: "line" },
    { key: "upper2", title: "Upper band #2: ", type: "line" },
    { key: "lower2", title: "Lower band #2: ", type: "line" },
    { key: "upper3", title: "Upper band #3: ", type: "line" },
    { key: "lower3", title: "Lower band #3: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    if (calcFlag(params, 0, false) && barInterval(dataList) >= DAY_MS) {
      return dataList.map((): VwapValue => ({}));
    }
    const source = calcSource(params, 2, "hlc3");
    const shown = BANDS.map((band) =>
      calcFlag(params, 3 + band * 2, band === 1)
    );
    const vwap = new VolumeWeightedAveragePrice({
      anchor: VWAP_ANCHORS[Math.floor(calcParam(params, 1, 0))] ?? "Session",
      bandsMode:
        calcParam(params, 4, 0) === 1 ? "percentage" : "standardDeviation",
      multipliers: BANDS.map((band) => calcParam(params, 4 + band * 2, band)),
    });
    const rows = dataList.map((bar): VwapValue => {
      const row = vwap.next(
        bar.timestamp,
        barSource(bar, source),
        barVolume(bar)
      );
      if (row === undefined) {
        return {};
      }
      const [band1, band2, band3] = row.bands;
      return {
        vwap: row.vwap,
        upper1: shown[0] ? band1?.upper : undefined,
        lower1: shown[0] ? band1?.lower : undefined,
        upper2: shown[1] ? band2?.upper : undefined,
        lower2: shown[1] ? band2?.lower : undefined,
        upper3: shown[2] ? band3?.upper : undefined,
        lower3: shown[2] ? band3?.lower : undefined,
      };
    });
    return shiftSeries(rows, calcParam(params, 3, 0), {});
  },
  draw: (params) => {
    const { from, to } = visibleIndexes(params.chart, 1);
    const result = params.indicator.result;
    const pairs = [
      { upper: "upper1", lower: "lower1", line: 1 },
      { upper: "upper2", lower: "lower2", line: 3 },
      { upper: "upper3", lower: "lower3", line: 5 },
    ] as const;
    for (const pair of pairs) {
      const color = themeLineColor(params.chart, pair.line);
      fillBetween(
        params,
        (index) => result[index]?.[pair.upper],
        (index) => result[index]?.[pair.lower],
        from,
        to,
        () => color
      );
    }
    return false;
  },
});
