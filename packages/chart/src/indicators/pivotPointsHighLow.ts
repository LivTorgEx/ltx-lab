import { registerIndicator } from "klinecharts";
import { PivotPointsHighLow, type PivotPointsHighLowOutput } from "@ltx-lab/ta";

import { calcParam, drawPriceLabel } from "./indicatorSeries";

// Inputs: Pivot high left / right length, Pivot low left / right length.
// Each pivot is labelled with its price on the pivot bar.
registerIndicator<PivotPointsHighLowOutput, number>({
  name: "Pivot points high low",
  shortName: "Pivots HL",
  series: "price",
  calcParams: [10, 10, 10, 10],
  figures: [],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const pivots = new PivotPointsHighLow(
      calcParam(params, 0, 10),
      calcParam(params, 1, 10),
      calcParam(params, 2, 10),
      calcParam(params, 3, 10)
    );
    return dataList.map((bar) => pivots.next(bar));
  },
  draw: (params) => {
    const { chart, indicator } = params;
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    const { from, to } = chart.getVisibleRange();
    const right = Math.max(
      calcParam(indicator.calcParams, 1, 10),
      calcParam(indicator.calcParams, 3, 10)
    );
    for (let index = from; index < to + right; index += 1) {
      const row = indicator.result[index];
      if (row?.high !== undefined) {
        const at = index - row.high.barsBack;
        drawPriceLabel(
          params,
          at,
          row.high.value,
          row.high.value.toFixed(precision),
          "above"
        );
      }
      if (row?.low !== undefined) {
        const at = index - row.low.barsBack;
        drawPriceLabel(
          params,
          at,
          row.low.value,
          row.low.value.toFixed(precision),
          "below"
        );
      }
    }
    return false;
  },
});
