import {
  registerIndicator,
  type IndicatorFigureStyle,
  type IndicatorFigureStylesCallbackParams,
} from "klinecharts";

import { calcParam } from "./indicatorSeries";

/** One bar of MACD; a bar before its lengths are filled has no value. */
export type MacdValue = {
  dif?: number;
  dea?: number;
  macd?: number;
};

/**
 * The engine's MACD values of `closes`: DIF = EMA(fast) − EMA(slow), DEA = EMA(signal) of DIF,
 * MACD = 2 × (DIF − DEA). Each EMA (factor 2 / (length + 1)) starts with the average of its
 * first `length` values.
 */
export function macdValues(
  closes: readonly number[],
  fast: number,
  slow: number,
  signal: number
): MacdValue[] {
  const longest = Math.max(fast, slow);
  let closeSum = 0;
  let emaFast = 0;
  let emaSlow = 0;
  let difSum = 0;
  let dea = 0;
  return closes.map((close, index) => {
    closeSum += close;
    if (index >= fast - 1) {
      emaFast =
        index > fast - 1
          ? (2 * close + (fast - 1) * emaFast) / (fast + 1)
          : closeSum / fast;
    }
    if (index >= slow - 1) {
      emaSlow =
        index > slow - 1
          ? (2 * close + (slow - 1) * emaSlow) / (slow + 1)
          : closeSum / slow;
    }
    if (index < longest - 1) {
      return {};
    }
    const dif = emaFast - emaSlow;
    difSum += dif;
    if (index < longest + signal - 2) {
      return { dif };
    }
    dea =
      index > longest + signal - 2
        ? (2 * dif + (signal - 1) * dea) / (signal + 1)
        : difSum / signal;
    return { dif, dea, macd: (dif - dea) * 2 };
  });
}

/**
 * The engine's MACD column: the up colour above 0, the down colour below, the no-change colour
 * at 0 (the indicator's own Style colours first, then the theme's); hollow when it rose against
 * the previous bar, filled otherwise.
 */
function macdColumnStyle({
  data,
  indicator,
  defaultStyles,
}: IndicatorFigureStylesCallbackParams<MacdValue>): IndicatorFigureStyle {
  const previous = data.prev?.macd ?? Number.MIN_SAFE_INTEGER;
  const current = data.current?.macd ?? Number.MIN_SAFE_INTEGER;
  const own = indicator.styles?.bars?.[0];
  const theme = defaultStyles?.bars[0];
  const color =
    current > 0
      ? (own?.upColor ?? theme?.upColor)
      : current < 0
        ? (own?.downColor ?? theme?.downColor)
        : (own?.noChangeColor ?? theme?.noChangeColor);
  return {
    style: previous < current ? "stroke" : "fill",
    ...(color === undefined ? {} : { color, borderColor: color }),
  };
}

// The engine's MACD under its own name (stored MACDs keep their inputs, figures and Style
// values), as a price series: its values are price differences, so klinecharts gives it the
// symbol's price precision (legend values, scale, last-value and crosshair labels) as it does
// for MA, EMA and BOLL. The engine registers it as a normal series with 4 decimals. Its pane
// comes from the Indicators dialog entry ("new"), not from the series.
registerIndicator<MacdValue, number>({
  name: "MACD",
  shortName: "MACD",
  series: "price",
  calcParams: [12, 26, 9],
  figures: [
    { key: "dif", title: "DIF: ", type: "line" },
    { key: "dea", title: "DEA: ", type: "line" },
    {
      key: "macd",
      title: "MACD: ",
      type: "bar",
      baseValue: 0,
      styles: macdColumnStyle,
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    return macdValues(
      dataList.map((bar) => bar.close),
      calcParam(params, 0, 12),
      calcParam(params, 1, 26),
      calcParam(params, 2, 9)
    );
  },
});
