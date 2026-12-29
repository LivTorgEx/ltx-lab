import { useEffect, useMemo } from "react";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import {
  BOT_PNL_PANE_ID,
  botPnlIndicatorId,
  botPnlLegendName,
  botPnlOwnPaneId,
  botPnlSettingsOf,
} from "../indicators/pnlSeries";
import type { ChartBotPnl, ChartLoadedRange } from "../types/client/botPnl";
import { KLineChartPnlSeries } from "./KLineChartPnlSeries";

type Props = {
  botPnl: ChartBotPnl;
};

function sameRange(
  a: ChartLoadedRange | null,
  b: ChartLoadedRange | null
): boolean {
  return a === null || b === null
    ? a === b
    : a.from === b.from && a.to === b.to;
}

/**
 * The "Bot PnL" lines of the consumer's bots: one indicator per line drawing the lines of
 * "Backtest PnL", all in one pane under the candles unless the legend's Move to gives a line
 * its own pane; each line's PnL and band take the next chart indicator colour. It also reports
 * the time range of the loaded bars, for which the consumer loads the report rows.
 */
export function KLineChartBotPnl({ botPnl }: Props) {
  const chart = useChart();
  const { timeframe } = useChartSettings();
  const { lines, onLoadedRangeChange } = botPnl;
  const palette = useMemo(
    () => chart?.getStyles().indicator.lines.map(({ color }) => color) ?? [],
    [chart]
  );

  useEffect(() => {
    if (!chart) {
      return;
    }
    const periodMs = timeframe * 1000;
    let reported: ChartLoadedRange | null | undefined;
    // The visible range changes whenever bars are loaded, added or replaced.
    const report = () => {
      const bars = chart.getDataList();
      const first = bars[0];
      const last = bars[bars.length - 1];
      const range =
        first === undefined || last === undefined
          ? null
          : { from: first.timestamp, to: last.timestamp + periodMs };
      if (reported !== undefined && sameRange(reported, range)) {
        return;
      }
      reported = range;
      onLoadedRangeChange(range);
    };
    report();
    chart.subscribeAction("onVisibleRangeChange", report);
    return () => {
      chart.unsubscribeAction("onVisibleRangeChange", report);
    };
  }, [chart, timeframe, onLoadedRangeChange]);

  return (
    <>
      {lines.map((line, index) => (
        <KLineChartPnlSeries
          key={line.id}
          id={botPnlIndicatorId(line.id)}
          kind="report"
          paneId={
            line.pane === "own" ? botPnlOwnPaneId(line.id) : BOT_PNL_PANE_ID
          }
          shortName={botPnlLegendName(line.name)}
          series={line.series}
          settings={botPnlSettingsOf(line.settings)}
          color={
            palette.length === 0 ? undefined : palette[index % palette.length]
          }
        />
      ))}
    </>
  );
}
