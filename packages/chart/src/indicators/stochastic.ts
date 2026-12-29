import { registerIndicator } from "klinecharts";
import { Stochastic, type StochasticOutput } from "@ltx-lab/ta";

registerIndicator<StochasticOutput, number>({
  name: "Stochastic",
  shortName: "Stoch",
  precision: 5,
  calcParams: [14, 1, 3],
  figures: [
    { key: "k", title: "K: ", type: "line" },
    { key: "d", title: "D: ", type: "line" },
  ],
  calc: (kLineDataList, indicator) => {
    const [periodK, smothK, periodD] = indicator.calcParams;
    const nextStoch = new Stochastic(periodK, smothK, periodD);

    return kLineDataList.map(
      (kLineData): StochasticOutput => nextStoch.next(kLineData)
    );
  },
});
