import { registerIndicator } from "klinecharts";
import { seasonality, type SeasonalityProjection } from "@ltx-lab/ta";

import { SEASONALITY_PROJECTION_INDICATOR } from "./indicatorCompanions";
import { calcParam, drawPixelBox, drawPlainText } from "./indicatorSeries";
import { percentText, seasonalityColor } from "./seasonalityColors";

type SeasonalityProjectionValue = {
  projections: readonly SeasonalityProjection[] | undefined;
};

// The price-pane part of TradingView's Seasonality (its `force_overlay`
// boxes): on each month's first bar, a dashed box from the previous close
// to the price the month's historical average change projects, until the
// month's end, labelled with that average. Inputs: Starting year, Color
// intensity cutoff % (the same values as the Seasonality pane; the chart adds,
// edits and removes it with Seasonality, `indicatorCompanions.ts`).
registerIndicator<SeasonalityProjectionValue, number>({
  name: SEASONALITY_PROJECTION_INDICATOR,
  shortName: "Seasonality",
  series: "price",
  calcParams: [2015, 10],
  figures: [],
  calc: (dataList, indicator) => {
    const { projections } = seasonality(
      dataList,
      Math.floor(calcParam(indicator.calcParams, 0, 2015))
    );
    return dataList.map(
      (_, index): SeasonalityProjectionValue => ({
        projections: index === dataList.length - 1 ? projections : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding, xAxis, yAxis } = params;
    const projections =
      indicator.result[indicator.result.length - 1]?.projections ?? [];
    const cutoff = calcParam(indicator.calcParams, 1, 10);
    const text = chart.getStyles().yAxis.tickText.color;
    for (const projection of projections) {
      const average = projection.stats.average;
      if (projection.expected !== undefined && average !== undefined) {
        const left = xAxis.convertToPixel(projection.index);
        const right = xAxis.convertTimestampToPixel(projection.end);
        if (right >= 0 && left <= bounding.width) {
          const top = yAxis.convertToPixel(projection.expected);
          const bottom = yAxis.convertToPixel(projection.base);
          const border = seasonalityColor(chart, average);
          drawPixelBox(
            ctx,
            { left, right, top, bottom },
            seasonalityColor(chart, average, cutoff),
            { color: border.color, style: "dashed" }
          );
          ctx.save();
          ctx.globalAlpha = 0.4;
          drawPlainText(
            ctx,
            chart,
            (left + right) / 2,
            (top + bottom) / 2,
            percentText(average),
            text,
            "center",
            "middle"
          );
          ctx.restore();
        }
      }
    }
    return false;
  },
});
