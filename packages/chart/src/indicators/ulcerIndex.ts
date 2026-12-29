import { registerIndicator } from "klinecharts";
import { UlcerIndex } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type UlcerIndexValue = { ui?: number };

// Inputs: Source, Length.
registerIndicator<UlcerIndexValue, number>({
  name: "Ulcer index",
  shortName: "Ulcer index",
  calcParams: [3, 14],
  figures: [{ key: "ui", title: "Ulcer index: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const ulcerIndex = new UlcerIndex(calcParam(params, 1, 14));
    return dataList.map(
      (bar): UlcerIndexValue => ({
        ui: ulcerIndex.next(barSource(bar, source)),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [0]);
    return false;
  },
});
