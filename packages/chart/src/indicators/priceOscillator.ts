import { registerIndicator } from "klinecharts";
import {
  PRICE_OSCILLATOR_MA_TYPES,
  PriceOscillator,
  type PriceOscillatorOutput,
} from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
  histogramStyle,
} from "./indicatorSeries";

const maTypeAt = (index: number) =>
  PRICE_OSCILLATOR_MA_TYPES[Math.floor(index)] ?? "EMA";

// Inputs: Source, Fast length, Slow length, Signal length, Oscillator MA type
// and Signal MA type (index of EMA / SMA).
registerIndicator<PriceOscillatorOutput, number>({
  name: "Price oscillator",
  shortName: "PPO",
  calcParams: [3, 12, 26, 9, 0, 0],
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
    { key: "ppo", title: "PPO: ", type: "line" },
    { key: "signal", title: "Signal line: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const ppo = new PriceOscillator(
      calcParam(params, 1, 12),
      calcParam(params, 2, 26),
      calcParam(params, 3, 9),
      maTypeAt(calcParam(params, 4, 0)),
      maTypeAt(calcParam(params, 5, 0))
    );
    return dataList.map((bar) => ppo.next(barSource(bar, source)));
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
