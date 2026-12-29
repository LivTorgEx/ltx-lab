import { registerIndicator } from "klinecharts";
import { MovingAverageRibbon } from "@ltx-lab/ta";

import {
  barSource,
  barVolume,
  calcMovingAverageType,
  calcParam,
  calcSource,
} from "./indicatorSeries";

type MovingAverageRibbonValue = {
  ma1?: number;
  ma2?: number;
  ma3?: number;
  ma4?: number;
};

const LINES = [0, 1, 2, 3] as const;
const DEFAULT_LENGTHS = [20, 50, 100, 200] as const;

// Inputs per MA #1 to #4: type, source, length (SMA of the close, 20 / 50 /
// 100 / 200 by default).
registerIndicator<MovingAverageRibbonValue, number>({
  name: "Moving average ribbon",
  shortName: "MA ribbon",
  series: "price",
  calcParams: [0, 3, 20, 0, 3, 50, 0, 3, 100, 0, 3, 200],
  figures: [
    { key: "ma1", title: "MA #1: ", type: "line" },
    { key: "ma2", title: "MA #2: ", type: "line" },
    { key: "ma3", title: "MA #3: ", type: "line" },
    { key: "ma4", title: "MA #4: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const lines = LINES.map((line) => ({
      type: calcMovingAverageType(params, line * 3, "SMA"),
      source: calcSource(params, line * 3 + 1, "close"),
      length: calcParam(params, line * 3 + 2, DEFAULT_LENGTHS[line]),
    }));
    const ribbon = new MovingAverageRibbon(lines);
    return dataList.map((bar): MovingAverageRibbonValue => {
      const [ma1, ma2, ma3, ma4] = ribbon.next(
        lines.map((line) => barSource(bar, line.source)),
        barVolume(bar)
      );
      return { ma1, ma2, ma3, ma4 };
    });
  },
});
