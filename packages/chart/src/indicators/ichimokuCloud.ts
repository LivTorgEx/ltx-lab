import { registerIndicator } from "klinecharts";
import { IchimokuCloud, type IchimokuCloudOutput } from "@ltx-lab/ta";

import {
  calcParam,
  drawIndexedLine,
  fillBetween,
  lineColorStyle,
  shiftSeries,
  themeLineColor,
  themeToneColor,
  visibleIndexes,
} from "./indicatorSeries";

type IchimokuCloudValue = IchimokuCloudOutput & {
  /** The close drawn displacement − 1 bars left. */
  lagging?: number;
  /** Leading spans as drawn on this bar (computed displacement − 1 bars earlier). */
  shiftedA?: number;
  shiftedB?: number;
};

// Inputs: Conversion line length, Base line length, Leading span B length,
// Lagging span (displacement). The leading spans and their cloud run
// displacement − 1 bars past the last bar.
registerIndicator<IchimokuCloudValue, number>({
  name: "Ichimoku cloud",
  shortName: "Ichimoku",
  series: "price",
  calcParams: [9, 26, 52, 26],
  figures: [
    { key: "conversion", title: "Conversion line: ", type: "line" },
    { key: "base", title: "Base line: ", type: "line" },
    { key: "lagging", title: "Lagging span: ", type: "line" },
    {
      key: "shiftedA",
      title: "Leading span A: ",
      type: "none",
      styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, 3),
    },
    {
      key: "shiftedB",
      title: "Leading span B: ",
      type: "none",
      styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, 4),
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const offset = calcParam(params, 3, 26) - 1;
    const ichimoku = new IchimokuCloud(
      calcParam(params, 0, 9),
      calcParam(params, 1, 26),
      calcParam(params, 2, 52)
    );
    const rows = dataList.map((bar) => ichimoku.next(bar));
    const lagging = shiftSeries(
      dataList.map((bar) => bar.close),
      -offset,
      undefined
    );
    return rows.map(
      (row, index): IchimokuCloudValue => ({
        ...row,
        lagging: lagging[index],
        shiftedA: rows[index - offset]?.leadingA,
        shiftedB: rows[index - offset]?.leadingB,
      })
    );
  },
  draw: (params) => {
    const result = params.indicator.result;
    const offset = calcParam(params.indicator.calcParams, 3, 26) - 1;
    const { from, to } = visibleIndexes(params.chart, 1);
    const spanA = (index: number) => result[index - offset]?.leadingA;
    const spanB = (index: number) => result[index - offset]?.leadingB;
    const up = themeToneColor(params.chart, "up");
    const down = themeToneColor(params.chart, "down");
    fillBetween(params, spanA, spanB, from, to, (index) => {
      const a = spanA(index);
      const b = spanB(index);
      return a !== undefined && b !== undefined && a > b ? up : down;
    });
    drawIndexedLine(params, spanA, from, to, themeLineColor(params.chart, 3));
    drawIndexedLine(params, spanB, from, to, themeLineColor(params.chart, 4));
    return false;
  },
});
