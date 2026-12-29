import { registerIndicator } from "klinecharts";
import { WoodiesCci, type WoodiesCciOutput } from "@ltx-lab/ta";

import { barToneStyle, calcParam, drawLevels } from "./indicatorSeries";

type WoodiesCciValue = WoodiesCciOutput & { histogram?: number };

// Inputs: CCI turbo length, CCI 14 length. The histogram is the CCI 14,
// coloured by the five-bar trend side.
registerIndicator<WoodiesCciValue, number>({
  name: "Woodies CCI",
  shortName: "Woodies CCI",
  calcParams: [6, 14],
  figures: [
    {
      key: "histogram",
      title: "CCI turbo histogram: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) =>
        barToneStyle(defaultStyles, data.current?.trend ?? "noChange"),
    },
    { key: "turbo", title: "CCI turbo: ", type: "line" },
    { key: "cci", title: "CCI 14: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const woodies = new WoodiesCci(
      calcParam(params, 0, 6),
      calcParam(params, 1, 14)
    );
    return dataList.map((bar): WoodiesCciValue => {
      const row = woodies.next(bar.close);
      return { ...row, histogram: row.cci };
    });
  },
  draw: (params) => {
    drawLevels(params, [100, 0, -100]);
    return false;
  },
});
