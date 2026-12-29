import { registerIndicator } from "klinecharts";
import { ConnorsRsi } from "@ltx-lab/ta";

import { calcParam, drawLevels } from "./indicatorSeries";

type ConnorsRsiValue = { crsi?: number };

// Inputs: RSI length, UpDown length, ROC length.
registerIndicator<ConnorsRsiValue, number>({
  name: "Connors RSI",
  shortName: "CRSI",
  calcParams: [3, 2, 100],
  figures: [{ key: "crsi", title: "CRSI: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const connorsRsi = new ConnorsRsi(
      calcParam(params, 0, 3),
      calcParam(params, 1, 2),
      calcParam(params, 2, 100)
    );
    return dataList.map(
      (bar): ConnorsRsiValue => ({ crsi: connorsRsi.next(bar.close) })
    );
  },
  draw: (params) => {
    drawLevels(params, [70, 50, 30]);
    return false;
  },
});
