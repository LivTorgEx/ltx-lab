import { registerIndicator } from "klinecharts";
import {
  MovingAverageCrossover,
  type MovingAverageCrossoverOutput,
} from "@ltx-lab/ta";

import { calcParam, drawCrossMarks, themeLineColor } from "./indicatorSeries";

// Inputs: Short MA length, Long MA length (SMAs of the close).
registerIndicator<MovingAverageCrossoverOutput, number>({
  name: "Moving average crossover",
  shortName: "Moving average crossover",
  series: "price",
  calcParams: [9, 21],
  figures: [
    { key: "short", title: "Short MA: ", type: "line" },
    { key: "long", title: "Long MA: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const crossover = new MovingAverageCrossover(
      calcParam(params, 0, 9),
      calcParam(params, 1, 21)
    );
    return dataList.map((bar) => crossover.next(bar.close));
  },
  draw: (params) => {
    const color = themeLineColor(params.chart, 2);
    drawCrossMarks(
      params,
      (row) => row.cross,
      () => color
    );
    return false;
  },
});
