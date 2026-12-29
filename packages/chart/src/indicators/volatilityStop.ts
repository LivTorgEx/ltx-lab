import { registerIndicator } from "klinecharts";
import { VolatilityStop, type VolatilityStopOutput } from "@ltx-lab/ta";

import {
  barSource,
  barToneStyle,
  calcParam,
  calcSource,
  drawCrossMarks,
  themeToneColor,
} from "./indicatorSeries";

// Inputs: Length, Source, Multiplier. Drawn as crosses, up-coloured in an
// uptrend and down-coloured in a downtrend.
registerIndicator<VolatilityStopOutput, number>({
  name: "Volatility stop",
  shortName: "VStop",
  series: "price",
  calcParams: [20, 3, 2],
  figures: [
    {
      key: "stop",
      title: "Volatility stop: ",
      type: "none",
      styles: ({ data, defaultStyles }) =>
        barToneStyle(
          defaultStyles,
          data.current?.uptrend === false ? "down" : "up"
        ),
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const stop = new VolatilityStop(
      calcParam(params, 0, 20),
      calcParam(params, 2, 2)
    );
    return dataList.map((bar) => stop.next(barSource(bar, source), bar));
  },
  draw: (params) => {
    const up = themeToneColor(params.chart, "up");
    const down = themeToneColor(params.chart, "down");
    drawCrossMarks(
      params,
      (row) => row.stop,
      (row) => (row.uptrend ? up : down)
    );
    return false;
  },
});
