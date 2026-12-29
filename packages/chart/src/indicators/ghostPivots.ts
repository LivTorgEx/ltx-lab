import { registerIndicator, type IndicatorFigure } from "klinecharts";
import { ghostPivots, type GhostPivotsRow } from "@ltx-lab/ta";

import {
  calcFlag,
  chartTimeframe,
  lineColorStyle,
  themeLineColor,
} from "./indicatorSeries";

type GhostPivotsValue = GhostPivotsRow & { close: number };

const MARKS: readonly { key: keyof GhostPivotsRow; char: string }[] = [
  { key: "fourHour", char: "8" },
  { key: "day", char: "d" },
  { key: "week", char: "w" },
  { key: "month", char: "m" },
];

// Inputs: Show Next 4 HR Pivot, Show Next Day (8 HR) Pivot, Show Next Week
// Pivot, Show Next Month Pivot. As in TradingView's script, the "8" mark
// follows the Day input (the 4 HR input has no effect) and the close is
// plotted as a line. Each pivot is a character at its price.
registerIndicator<GhostPivotsValue, number>({
  name: "Rob Booker — Ziv ghost pivots",
  shortName: "RB Ghost pivots",
  series: "price",
  calcParams: [1, 1, 1, 1],
  figures: [
    { key: "close", title: "Close Price: ", type: "line" },
    ...MARKS.map(
      ({ key, char }, index): IndicatorFigure<GhostPivotsValue> => ({
        key,
        title: `${char}: `,
        type: "none",
        styles: ({ defaultStyles }) => lineColorStyle(defaultStyles, index + 1),
      })
    ),
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const day = calcFlag(params, 1, true);
    const week = calcFlag(params, 2, true);
    const month = calcFlag(params, 3, true);
    const rows = ghostPivots(dataList, chartTimeframe(dataList));
    return dataList.map((bar, index): GhostPivotsValue => {
      const row = rows[index];
      return {
        close: bar.close,
        fourHour: day ? row?.fourHour : undefined,
        day: day ? row?.day : undefined,
        week: week ? row?.week : undefined,
        month: month ? row?.month : undefined,
      };
    });
  },
  draw: (params) => {
    const { ctx, chart, indicator, xAxis, yAxis } = params;
    const { from, to } = chart.getVisibleRange();
    const styles = chart.getStyles().crosshair.horizontal.text;
    ctx.save();
    ctx.font = `${styles.weight} ${styles.size}px ${styles.family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    MARKS.forEach(({ key, char }, markIndex) => {
      ctx.fillStyle = themeLineColor(chart, markIndex + 1);
      for (let index = from; index < to; index += 1) {
        const value = indicator.result[index]?.[key];
        if (value !== undefined) {
          ctx.fillText(
            char,
            xAxis.convertToPixel(index),
            yAxis.convertToPixel(value)
          );
        }
      }
    });
    ctx.restore();
    return false;
  },
});
