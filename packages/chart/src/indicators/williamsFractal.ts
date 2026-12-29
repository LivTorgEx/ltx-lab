import { registerIndicator } from "klinecharts";
import { WilliamsFractal, type WilliamsFractalOutput } from "@ltx-lab/ta";

import { calcParam, drawTriangle, themeToneColor } from "./indicatorSeries";

// Inputs: Periods. Up fractals get an up triangle above the bar, down
// fractals a down triangle below it, drawn `periods` bars back.
registerIndicator<WilliamsFractalOutput, number>({
  name: "Williams fractal",
  shortName: "Fractal",
  series: "price",
  calcParams: [2],
  figures: [],
  calc: (dataList, indicator) => {
    const fractal = new WilliamsFractal(calcParam(indicator.calcParams, 0, 2));
    return dataList.map((bar) => fractal.next(bar));
  },
  draw: (params) => {
    const { chart, indicator } = params;
    const periods = Math.floor(calcParam(indicator.calcParams, 0, 2));
    const bars = chart.getDataList();
    const { from, to } = chart.getVisibleRange();
    const up = themeToneColor(chart, "up");
    const down = themeToneColor(chart, "down");
    for (let index = from; index < to + periods; index += 1) {
      const row = indicator.result[index];
      const bar = bars[index - periods];
      if (row !== undefined && bar !== undefined) {
        if (row.up) {
          drawTriangle(params, index - periods, bar.high, "up", up);
        }
        if (row.down) {
          drawTriangle(params, index - periods, bar.low, "down", down);
        }
      }
    }
    return false;
  },
});
