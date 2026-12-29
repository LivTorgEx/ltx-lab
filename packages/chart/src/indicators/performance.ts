import { registerIndicator, type KLineData } from "klinecharts";
import {
  PERFORMANCE_PERIODS,
  higherTimeframeBars,
  performanceChanges,
  type DailyClose,
  type PerformanceChange,
} from "@ltx-lab/ta";

import { calcFlag, calcParam, themeToneColor } from "./indicatorSeries";
import { drawIndicatorTable, type IndicatorTableCell } from "./indicatorTable";

/**
 * The other symbols of TradingView's "Symbol list", set by the app on
 * `extendData`: each symbol's daily bars.
 */
export type PerformanceData = {
  symbols: readonly { symbol: string; bars: readonly KLineData[] }[];
};

type PerformanceRow = {
  symbol: string | undefined;
  changes: PerformanceChange[];
};

type PerformanceValue = { rows: readonly PerformanceRow[] | undefined };

const HORIZONTAL = ["left", "center", "right"] as const;
const VERTICAL = ["top", "middle", "bottom"] as const;

function dailyCloses(bars: readonly KLineData[]): DailyClose[] {
  return higherTimeframeBars(bars, { kind: "calendar", period: "day" }).map(
    (bar) => ({ time: bar.timestamp, close: bar.close })
  );
}

// Inputs: Include chart symbol, Color intensity cutoff %, Table position
// (left / center / right and top / middle / bottom as 0–2 each), Table
// width %, Table height %. The chart symbol's daily closes are built from
// the chart bars; the other symbols arrive in `extendData`. The changes are
// measured to the chart's last bar time over TradingView's default
// timeframe list.
registerIndicator<PerformanceValue, number, PerformanceData | undefined>({
  name: "Performance",
  shortName: "Performance",
  calcParams: [1, 10, 1, 1, 100, 95],
  extendData: undefined,
  figures: [],
  calc: (dataList, indicator) => {
    const last = dataList[dataList.length - 1];
    if (last === undefined) {
      return [];
    }
    const reference = last.timestamp;
    const rows: PerformanceRow[] = [];
    if (calcFlag(indicator.calcParams, 0, true)) {
      rows.push({
        // The chart symbol: its name is read from the chart when drawn.
        symbol: undefined,
        changes: performanceChanges(
          dailyCloses(dataList),
          PERFORMANCE_PERIODS,
          reference
        ),
      });
    }
    for (const other of indicator.extendData?.symbols ?? []) {
      rows.push({
        symbol: other.symbol,
        changes: performanceChanges(
          dailyCloses(other.bars),
          PERFORMANCE_PERIODS,
          reference
        ),
      });
    }
    return dataList.map(
      (_, index): PerformanceValue => ({
        rows: index === dataList.length - 1 ? rows : undefined,
      })
    );
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding } = params;
    const rows = indicator.result[indicator.result.length - 1]?.rows;
    if (rows === undefined) {
      return false;
    }
    const calcParams = indicator.calcParams;
    const cutoff = Math.max(1e-9, calcParam(calcParams, 1, 10));
    const foreground = chart.getStyles().yAxis.tickText.color;
    const neutral = themeToneColor(chart, "noChange");
    const up = themeToneColor(chart, "up");
    const down = themeToneColor(chart, "down");
    const header = (text: string): IndicatorTableCell => ({
      text,
      background: neutral,
      alpha: 0.2,
      color: foreground,
    });
    const tableRows: IndicatorTableCell[][] = [
      [
        { text: "", background: "transparent", color: foreground },
        ...PERFORMANCE_PERIODS.map(header),
      ],
      ...rows.map((row) => [
        header(row.symbol ?? chart.getSymbol()?.ticker ?? ""),
        ...row.changes.map((change): IndicatorTableCell => {
          if (change.change === undefined || !Number.isFinite(change.change)) {
            return {
              text: "No data",
              background: neutral,
              alpha: 0.1,
              color: foreground,
            };
          }
          const base = change.change >= 0 ? up : down;
          // From 90 % transparent at 0 to 70 % at the cutoff.
          const strength = Math.min(1, Math.abs(change.change) / cutoff);
          return {
            text: `${change.change.toFixed(2)}%`,
            background: base,
            color: base,
            alpha: 0.1 + 0.2 * strength,
          };
        }),
      ]),
    ];
    drawIndicatorTable(ctx, chart, bounding, tableRows, {
      horizontal:
        HORIZONTAL[Math.floor(calcParam(calcParams, 2, 1))] ?? "center",
      vertical: VERTICAL[Math.floor(calcParam(calcParams, 3, 1))] ?? "middle",
      width: calcParam(calcParams, 4, 100),
      height: calcParam(calcParams, 5, 95),
      gap: 3,
    });
    return false;
  },
});
