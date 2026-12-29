import { registerIndicator } from "klinecharts";
import {
  RsiDivergence,
  type RsiDivergenceOutput,
  type RsiDivergencePivot,
} from "@ltx-lab/ta";

import {
  barSource,
  calcFlag,
  calcParam,
  calcSource,
  drawLevels,
  drawPriceLabel,
  fillBetween,
  themeLineColor,
  themeToneColor,
} from "./indicatorSeries";

// Inputs: RSI period, RSI source, Pivot lookback right, Pivot lookback
// left, Max of lookback range, Min of lookback range, Plot bullish, Plot
// hidden bullish, Plot bearish, Plot hidden bearish. A divergence is a line
// from the previous RSI pivot to the new one with a "Bull", "H Bull",
// "Bear" or "H Bear" label; bullish in the theme's up colour, bearish in its
// down colour, hidden ones at 20 % opacity.
registerIndicator<RsiDivergenceOutput, number>({
  name: "RSI divergence indicator",
  shortName: "RSI divergence",
  precision: 2,
  calcParams: [14, 3, 5, 5, 60, 5, 1, 0, 1, 0],
  figures: [{ key: "rsi", title: "RSI: ", type: "line" }],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const source = calcSource(params, 1, "close");
    const divergence = new RsiDivergence({
      rsiLength: Math.max(1, Math.floor(calcParam(params, 0, 14))),
      lookbackRight: Math.max(1, Math.floor(calcParam(params, 2, 5))),
      lookbackLeft: Math.max(1, Math.floor(calcParam(params, 3, 5))),
      rangeUpper: calcParam(params, 4, 60),
      rangeLower: calcParam(params, 5, 5),
    });
    return dataList.map((bar) =>
      divergence.next(barSource(bar, source), bar.high, bar.low)
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, xAxis, yAxis } = params;
    const calcParams = indicator.calcParams;
    const { from, to } = chart.getVisibleRange();
    fillBetween(
      params,
      () => 70,
      () => 30,
      from,
      to,
      () => themeLineColor(chart, 0)
    );
    drawLevels(params, [70, 50, 30]);
    const up = themeToneColor(chart, "up");
    const down = themeToneColor(chart, "down");
    const labelText = chart.getStyles().crosshair.horizontal.text.color;
    const kinds = [
      {
        side: "low",
        hidden: false,
        shown: calcFlag(calcParams, 6, true),
        color: up,
        text: "Bull",
      },
      {
        side: "low",
        hidden: true,
        shown: calcFlag(calcParams, 7, false),
        color: up,
        text: "H Bull",
      },
      {
        side: "high",
        hidden: false,
        shown: calcFlag(calcParams, 8, true),
        color: down,
        text: "Bear",
      },
      {
        side: "high",
        hidden: true,
        shown: calcFlag(calcParams, 9, false),
        color: down,
        text: "H Bear",
      },
    ] as const;
    for (let index = from; index < indicator.result.length; index += 1) {
      const row = indicator.result[index];
      for (const kind of kinds) {
        const pivot: RsiDivergencePivot | undefined =
          kind.side === "low" ? row?.low : row?.high;
        const found = kind.hidden ? pivot?.hidden : pivot?.regular;
        if (
          kind.shown &&
          pivot !== undefined &&
          found === true &&
          pivot.previous !== undefined
        ) {
          const at = index - pivot.barsBack;
          ctx.save();
          ctx.strokeStyle = kind.color;
          ctx.globalAlpha = kind.hidden ? 0.2 : 1;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(
            xAxis.convertToPixel(index - pivot.previous.barsBack),
            yAxis.convertToPixel(pivot.previous.value)
          );
          ctx.lineTo(
            xAxis.convertToPixel(at),
            yAxis.convertToPixel(pivot.value)
          );
          ctx.stroke();
          ctx.restore();
          drawPriceLabel(
            params,
            at,
            pivot.value,
            kind.text,
            kind.side === "low" ? "below" : "above",
            { background: kind.color, text: labelText }
          );
        }
      }
    }
    return false;
  },
});
