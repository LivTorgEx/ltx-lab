import { registerIndicator } from "klinecharts";
import {
  StochasticMomentumIndex,
  type StochasticMomentumIndexValue,
} from "@ltx-lab/ta";

registerIndicator<StochasticMomentumIndexValue, number>({
  name: "SMI",
  maxValue: 100,
  minValue: -100,
  calcParams: [25, 3, 3],
  precision: 2,
  figures: [
    { key: "smi", title: "SMI: ", type: "line" },
    { key: "smiBasedEma", title: "SMI EMA: ", type: "line" },
  ],
  calc: (kLineDataList, indicator) => {
    const [periodK, periodD, periodEMA] = indicator.calcParams;
    const nextSMI = new StochasticMomentumIndex(periodK, periodD, periodEMA);

    return kLineDataList.map((kLineData) => nextSMI.next(kLineData));
  },
});
