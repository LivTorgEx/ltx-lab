import { registerIndicator } from "klinecharts";
import { MoneyFlowIndex } from "@ltx-lab/ta";

type MoneyFlowIndexValue = {
  mfi: number;
};

registerIndicator<MoneyFlowIndexValue, number>({
  name: "MFI",
  shortName: "MFI",
  calcParams: [14],
  minValue: 0,
  maxValue: 100,
  precision: 2,
  figures: [{ key: "mfi", title: "MFI: ", type: "line" }],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextMFI = new MoneyFlowIndex(period);

    return kLineDataList.map((kLineData) => ({
      mfi: nextMFI.next(kLineData),
    }));
  },
});
