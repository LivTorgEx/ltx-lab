import { registerIndicator } from "klinecharts";
import {
  KELTNER_BANDS_STYLES,
  KeltnerChannels,
  type KeltnerChannelsOutput,
} from "@ltx-lab/ta";

import {
  barSource,
  calcFlag,
  calcParam,
  calcSource,
  fillBetween,
  themeLineColor,
  visibleIndexes,
} from "./indicatorSeries";

// Inputs: Length, Multiplier, Source, Use exponential MA (0 / 1), Bands
// style (index of KELTNER_BANDS_STYLES), ATR length. The channel is filled
// between upper and lower.
registerIndicator<KeltnerChannelsOutput, number>({
  name: "Keltner channels",
  shortName: "KC",
  series: "price",
  calcParams: [20, 2, 3, 1, 0, 10],
  figures: [
    { key: "upper", title: "Upper: ", type: "line" },
    { key: "basis", title: "Basis: ", type: "line" },
    { key: "lower", title: "Lower: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 2, "close");
    const channels = new KeltnerChannels({
      length: calcParam(params, 0, 20),
      multiplier: calcParam(params, 1, 2),
      exponential: calcFlag(params, 3, true),
      bandsStyle:
        KELTNER_BANDS_STYLES[Math.floor(calcParam(params, 4, 0))] ??
        "Average True Range",
      atrLength: calcParam(params, 5, 10),
    });
    return dataList.map((bar) => channels.next(barSource(bar, source), bar));
  },
  draw: (params) => {
    const { from, to } = visibleIndexes(params.chart, 1);
    const result = params.indicator.result;
    const color = themeLineColor(params.chart, 0);
    fillBetween(
      params,
      (index) => result[index]?.upper,
      (index) => result[index]?.lower,
      from,
      to,
      () => color
    );
    return false;
  },
});
