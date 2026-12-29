import { registerIndicator } from "klinecharts";
import { WilliamsAlligator, type WilliamsAlligatorOutput } from "@ltx-lab/ta";

import {
  calcParam,
  drawIndexedLine,
  lineColorStyle,
  themeLineColor,
  visibleIndexes,
} from "./indicatorSeries";

type WilliamsAlligatorValue = WilliamsAlligatorOutput & {
  /** The lines as drawn on this bar (computed their offset bars earlier). */
  shiftedJaw?: number;
  shiftedTeeth?: number;
  shiftedLips?: number;
};

const LINES = ["jaw", "teeth", "lips"] as const;

// Inputs: Jaw / Teeth / Lips length, Jaw / Teeth / Lips offset. Each line
// runs its offset bars past the last bar.
registerIndicator<WilliamsAlligatorValue, number>({
  name: "Williams alligator",
  shortName: "Alligator",
  series: "price",
  calcParams: [13, 8, 5, 8, 5, 3],
  figures: [
    {
      key: "shiftedJaw",
      title: "Jaw: ",
      type: "none",
      styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, 0),
    },
    {
      key: "shiftedTeeth",
      title: "Teeth: ",
      type: "none",
      styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, 1),
    },
    {
      key: "shiftedLips",
      title: "Lips: ",
      type: "none",
      styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, 2),
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const alligator = new WilliamsAlligator(
      calcParam(params, 0, 13),
      calcParam(params, 1, 8),
      calcParam(params, 2, 5)
    );
    const jawOffset = Math.trunc(calcParam(params, 3, 8));
    const teethOffset = Math.trunc(calcParam(params, 4, 5));
    const lipsOffset = Math.trunc(calcParam(params, 5, 3));
    const rows = dataList.map((bar) =>
      alligator.next((bar.high + bar.low) / 2)
    );
    return rows.map(
      (row, index): WilliamsAlligatorValue => ({
        ...row,
        shiftedJaw: rows[index - jawOffset]?.jaw,
        shiftedTeeth: rows[index - teethOffset]?.teeth,
        shiftedLips: rows[index - lipsOffset]?.lips,
      })
    );
  },
  draw: (params) => {
    const result = params.indicator.result;
    const calcParams = params.indicator.calcParams;
    const offsets = [
      Math.trunc(calcParam(calcParams, 3, 8)),
      Math.trunc(calcParam(calcParams, 4, 5)),
      Math.trunc(calcParam(calcParams, 5, 3)),
    ];
    LINES.forEach((line, lineIndex) => {
      const offset = offsets[lineIndex] ?? 0;
      const { from, to } = visibleIndexes(params.chart, Math.abs(offset) + 1);
      drawIndexedLine(
        params,
        (index) => result[index - offset]?.[line],
        from,
        to,
        themeLineColor(params.chart, lineIndex)
      );
    });
    return false;
  },
});
