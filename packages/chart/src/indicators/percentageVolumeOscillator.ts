import { registerIndicator } from "klinecharts";
import {
  PRICE_OSCILLATOR_MA_TYPES,
  PercentageVolumeOscillator,
  type PriceOscillatorOutput,
} from "@ltx-lab/ta";

import {
  barVolume,
  calcParam,
  drawLevels,
  histogramStyle,
} from "./indicatorSeries";

const maTypeAt = (index: number) =>
  PRICE_OSCILLATOR_MA_TYPES[Math.floor(index)] ?? "EMA";

// Inputs: Fast length, Slow length, Signal length, Oscillator MA type and
// Signal MA type (index of EMA / SMA).
registerIndicator<PriceOscillatorOutput, number>({
  name: "Percentage volume oscillator",
  shortName: "PVO",
  precision: 2,
  calcParams: [12, 26, 9, 0, 0],
  figures: [
    {
      key: "histogram",
      title: "Histogram: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) =>
        histogramStyle(
          defaultStyles,
          data.prev?.histogram,
          data.current?.histogram
        ),
    },
    { key: "ppo", title: "PVO: ", type: "line" },
    { key: "signal", title: "Signal line: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const pvo = new PercentageVolumeOscillator(
      calcParam(params, 0, 12),
      calcParam(params, 1, 26),
      calcParam(params, 2, 9),
      maTypeAt(calcParam(params, 3, 0)),
      maTypeAt(calcParam(params, 4, 0))
    );
    return dataList.map((bar) => pvo.next(barVolume(bar)));
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
