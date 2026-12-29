import { registerIndicator, type IndicatorFigure } from "klinecharts";
import {
  seasonality,
  seasonalityMonthStats,
  type SeasonalityYear,
} from "@ltx-lab/ta";

import { SEASONALITY_INDICATOR } from "./indicatorCompanions";
import { calcFlag, calcParam, themeToneColor } from "./indicatorSeries";
import { drawIndicatorTable, type IndicatorTableCell } from "./indicatorTable";
import { percentText, seasonalityColor } from "./seasonalityColors";

type SeasonalityValue = {
  expected?: number;
  average?: number;
  stdev?: number;
  count?: number;
  years?: readonly SeasonalityYear[];
};

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const HORIZONTAL = ["left", "center", "right"] as const;

const FIGURES: IndicatorFigure<SeasonalityValue>[] = [
  {
    key: "expected",
    title: "Expected price for current month: ",
    type: "none",
  },
  {
    key: "average",
    title: "Historical average for current month: ",
    type: "none",
  },
  {
    key: "stdev",
    title: "Historical standard deviation for current month: ",
    type: "none",
  },
  {
    key: "count",
    title: "No. of months used in the current average: ",
    type: "none",
  },
];

// Inputs: Starting year, Color intensity cutoff %, Table position (Left /
// Center / Right as 0–2), Table width %, Table height %, Show averages,
// Show standard deviation, Show percent positive. The heatmap of monthly
// changes (from the chart bars' monthly closes, UTC) is drawn in this pane;
// the monthly projection boxes TradingView draws on the price pane are the
// "Seasonality projection" registration on the candle pane (the chart adds it
// with this indicator, `indicatorCompanions.ts`).
registerIndicator<SeasonalityValue, number>({
  name: SEASONALITY_INDICATOR,
  shortName: "Seasonality",
  precision: 2,
  calcParams: [2015, 10, 1, 100, 95, 1, 1, 1],
  figures: FIGURES,
  calc: (dataList, indicator) => {
    const result = seasonality(
      dataList,
      Math.floor(calcParam(indicator.calcParams, 0, 2015))
    );
    const rows: SeasonalityValue[] = [];
    let projection = 0;
    dataList.forEach((_, index) => {
      while ((result.projections[projection + 1]?.index ?? Infinity) <= index) {
        projection += 1;
      }
      const current = result.projections[projection];
      rows.push(
        current === undefined || current.index > index
          ? {}
          : {
              expected: current.expected,
              average: current.stats.average,
              stdev: current.stats.stdev,
              count: current.stats.count,
            }
      );
    });
    const last = rows[rows.length - 1];
    if (last !== undefined) {
      last.years = result.years;
    }
    return rows;
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding } = params;
    const years = indicator.result[indicator.result.length - 1]?.years;
    if (years === undefined) {
      return true;
    }
    const calcParams = indicator.calcParams;
    const cutoff = calcParam(calcParams, 1, 10);
    const showAverages = calcFlag(calcParams, 5, true);
    const showStdev = calcFlag(calcParams, 6, true);
    const showPositive = calcFlag(calcParams, 7, true);
    const foreground = chart.getStyles().yAxis.tickText.color;
    const neutral = themeToneColor(chart, "noChange");
    const informer = (text: string): IndicatorTableCell => ({
      text,
      background: neutral,
      alpha: 0.2,
      color: foreground,
    });
    const changeCell = (
      value: number | undefined,
      text: (value: number) => string,
      colorValue: (value: number) => number,
      colorCutoff: number
    ): IndicatorTableCell => {
      if (value === undefined) {
        return { text: "", background: "transparent", color: foreground };
      }
      const { color, alpha } = seasonalityColor(
        chart,
        colorValue(value),
        colorCutoff
      );
      return { text: text(value), background: color, alpha, color: foreground };
    };
    const stats = MONTH_NAMES.map((_, month) =>
      seasonalityMonthStats(years, month)
    );
    const rows: IndicatorTableCell[][] = [
      ["Year", ...MONTH_NAMES].map(informer),
      ...years.map((row) => [
        informer(String(row.year)),
        ...row.months.map((value) =>
          changeCell(value, percentText, (change) => change, cutoff)
        ),
      ]),
    ];
    if (showAverages || showStdev || showPositive) {
      rows.push([{ ...informer(""), span: 13 }]);
      if (showAverages) {
        rows.push([
          informer("Avgs:"),
          ...stats.map((month) =>
            changeCell(month.average, percentText, (change) => change, cutoff)
          ),
        ]);
      }
      if (showStdev) {
        rows.push([
          informer("StDev:"),
          ...stats.map((month) =>
            informer(
              month.stdev === undefined
                ? ""
                : String(Number(month.stdev.toFixed(2)))
            )
          ),
        ]);
      }
      if (showPositive) {
        rows.push([
          informer("Pos%:"),
          ...stats.map((month) =>
            changeCell(
              month.positive,
              (share) => `${Math.round(share)}%`,
              (share) => share - 50,
              50
            )
          ),
        ]);
      }
    }
    drawIndicatorTable(ctx, chart, bounding, rows, {
      horizontal:
        HORIZONTAL[Math.floor(calcParam(calcParams, 2, 1))] ?? "center",
      vertical: "bottom",
      width: calcParam(calcParams, 3, 100),
      height: calcParam(calcParams, 4, 95),
      gap: 1,
    });
    // The status-line values are not drawn as plots in the pane.
    return true;
  },
});
