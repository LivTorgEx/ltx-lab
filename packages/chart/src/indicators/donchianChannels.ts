import { registerIndicator } from "klinecharts";
import { DonchianChannels, type DonchianChannelsOutput } from "@ltx-lab/ta";

import {
  calcParam,
  fillBetween,
  shiftSeries,
  themeLineColor,
  visibleIndexes,
} from "./indicatorSeries";

const EMPTY: DonchianChannelsOutput = {
  upper: undefined,
  lower: undefined,
  basis: undefined,
};

// Inputs: Length, Offset. The channel is filled between upper and lower.
registerIndicator<DonchianChannelsOutput, number>({
  name: "Donchian channels",
  shortName: "DC",
  series: "price",
  calcParams: [20, 0],
  figures: [
    { key: "basis", title: "Basis: ", type: "line" },
    { key: "upper", title: "Upper: ", type: "line" },
    { key: "lower", title: "Lower: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const channels = new DonchianChannels(calcParam(params, 0, 20));
    return shiftSeries(
      dataList.map((bar) => channels.next(bar)),
      calcParam(params, 1, 0),
      EMPTY
    );
  },
  draw: (params) => {
    const { from, to } = visibleIndexes(params.chart, 1);
    const result = params.indicator.result;
    const color = themeLineColor(params.chart, 1);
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
