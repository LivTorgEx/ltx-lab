import { registerIndicator } from "klinecharts";
import { RelativeVigorIndex, type RelativeVigorIndexOutput } from "@ltx-lab/ta";

import { calcParam, shiftSeries } from "./indicatorSeries";

// Inputs: Length, Offset.
registerIndicator<RelativeVigorIndexOutput, number>({
  name: "Relative vigor index",
  shortName: "RVGI",
  precision: 4,
  calcParams: [10, 0],
  figures: [
    { key: "rvgi", title: "RVGI: ", type: "line" },
    { key: "signal", title: "Signal: ", type: "line" },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const rvgi = new RelativeVigorIndex(calcParam(params, 0, 10));
    return shiftSeries(
      dataList.map((bar) => rvgi.next(bar)),
      calcParam(params, 1, 0),
      { rvgi: undefined, signal: undefined }
    );
  },
});
