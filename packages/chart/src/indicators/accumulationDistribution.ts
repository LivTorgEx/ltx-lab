import { registerIndicator } from "klinecharts";
import { AccumulationDistribution } from "@ltx-lab/ta";

type AccumulationDistributionValue = { ad?: number };

registerIndicator<AccumulationDistributionValue, number>({
  name: "Accumulation/distribution",
  shortName: "Accum/dist",
  series: "volume",
  calcParams: [],
  figures: [{ key: "ad", title: "Accumulation/distribution: ", type: "line" }],
  calc: (dataList) => {
    const accumulationDistribution = new AccumulationDistribution();
    return dataList.map(
      (bar): AccumulationDistributionValue => ({
        ad: accumulationDistribution.next(bar),
      })
    );
  },
});
