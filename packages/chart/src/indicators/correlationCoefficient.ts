import { registerIndicator, type KLineData } from "klinecharts";
import { CorrelationCoefficient } from "@ltx-lab/ta";

import {
  barSource,
  calcParam,
  calcSource,
  drawLevels,
} from "./indicatorSeries";

type CorrelationCoefficientValue = { correlation?: number };

/**
 * The compared symbol's bars, set by the app on `extendData` (TradingView's
 * "Symbol" input); its bars are matched to the chart's by open time.
 */
export type CorrelationCoefficientData = {
  symbol: string;
  bars: readonly KLineData[];
};

// Inputs: Source, Length; the symbol arrives in `extendData`. Without it no
// value is drawn.
registerIndicator<
  CorrelationCoefficientValue,
  number,
  CorrelationCoefficientData | undefined
>({
  name: "Correlation coefficient",
  shortName: "CC",
  precision: 2,
  calcParams: [3, 20],
  extendData: undefined,
  figures: [{ key: "correlation", title: "Correlation: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 0, "close");
    const correlation = new CorrelationCoefficient(calcParam(params, 1, 20));
    const others = new Map<number, number>();
    for (const bar of indicator.extendData?.bars ?? []) {
      others.set(bar.timestamp, barSource(bar, source));
    }
    return dataList.map(
      (bar): CorrelationCoefficientValue => ({
        correlation: correlation.next(
          barSource(bar, source),
          others.get(bar.timestamp)
        ),
      })
    );
  },
  draw: (params) => {
    drawLevels(params, [1, 0, -1]);
    return false;
  },
});
