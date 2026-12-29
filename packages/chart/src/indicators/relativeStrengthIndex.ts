import { registerIndicator } from "klinecharts";
import { RelativeStrengthIndex } from "@ltx-lab/ta";

type RelativeStrengthIndexValue = {
  rsi: number;
};

registerIndicator<RelativeStrengthIndexValue, number>({
  name: "LTE_RSI",
  shortName: "RSI",
  calcParams: [14],
  minValue: 0,
  maxValue: 100,
  precision: 2,
  figures: [{ key: "rsi", title: "RSI: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextRSI = new RelativeStrengthIndex(period);

    return kLineDataList.map((kLineData) => ({
      rsi: nextRSI.next(kLineData),
    }));
  },
});
