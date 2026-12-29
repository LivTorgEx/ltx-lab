import { registerIndicator } from "klinecharts";
import { BbTrend } from "@ltx-lab/ta";

import { barToneStyle, calcParam, drawLevels } from "./indicatorSeries";

type BbTrendValue = { bbTrend?: number };

// Inputs: Short BB length, Long BB length, StdDev. Columns: up above 0, down
// below; the strong shade (filled) while the value moves away from zero,
// the weak shade (hollow) otherwise.
registerIndicator<BbTrendValue, number>({
  name: "BBTrend",
  shortName: "BBTrend",
  calcParams: [20, 50, 2],
  figures: [
    {
      key: "bbTrend",
      title: "BBTrend: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) => {
        const current = data.current?.bbTrend;
        const previous = data.prev?.bbTrend;
        if (current === undefined) {
          return {};
        }
        // Without a previous value (or at 0) the column is weak up.
        const down = current < 0 && previous !== undefined;
        const strong =
          previous !== undefined &&
          ((current > 0 && current >= previous) ||
            (current < 0 && current <= previous));
        return {
          ...barToneStyle(defaultStyles, down ? "down" : "up"),
          style: strong ? "fill" : "stroke",
        };
      },
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const bbTrend = new BbTrend(
      calcParam(params, 0, 20),
      calcParam(params, 1, 50),
      calcParam(params, 2, 2)
    );
    return dataList.map(
      (bar): BbTrendValue => ({ bbTrend: bbTrend.next(bar.close) })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
