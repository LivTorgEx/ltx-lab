import { registerIndicator } from "klinecharts";
import { AllTimeHighLow, type AllTimeHighLowOutput } from "@ltx-lab/ta";

// The highest high and lowest low of the chart's bars.
registerIndicator<AllTimeHighLowOutput, number>({
  name: "All-time high/low",
  shortName: "All-time high/low",
  series: "price",
  calcParams: [],
  figures: [
    { key: "high", title: "All-time high: ", type: "line" },
    { key: "low", title: "All-time low: ", type: "line" },
  ],
  calc: (dataList) => {
    const extremes = new AllTimeHighLow();
    return dataList.map((bar) => extremes.next(bar));
  },
});
