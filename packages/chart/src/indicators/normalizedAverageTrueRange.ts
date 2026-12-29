import { registerIndicator } from "klinecharts";
import { NormalizedAverageTrueRange } from "@ltx-lab/ta";

type NormalizedAverageTrueRangeValue = {
  natr: number;
  drop: number;
  gain: number;
};

registerIndicator<NormalizedAverageTrueRangeValue, number>({
  name: "NATR",
  calcParams: [14],
  precision: 2,
  figures: [
    { key: "natr", title: "NATR: ", type: "line" },
    { key: "drop", title: "DROP: ", type: "line" },
    { key: "gain", title: "GAIN: ", type: "line" },
  ],
  calc: (kLineDataList, indicator) => {
    const [period] = indicator.calcParams;
    const nextAtr = new NormalizedAverageTrueRange(period);

    return kLineDataList.map((kLineData): NormalizedAverageTrueRangeValue => {
      const { natr, drop, gain } = nextAtr.next(kLineData);
      return { natr, drop, gain };
    });
  },
});
