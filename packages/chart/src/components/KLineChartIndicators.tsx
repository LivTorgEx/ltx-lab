import { useEffect } from "react";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { keepExpandedPaneAfterEffects } from "../indicators/indicatorOperations";
import type { BacktestRunIndicatorSchema } from "../types/backtest/backtestRunIndicator";
import { readOnlyTooltipDataSource } from "../utils/indicatorTooltip";

type Props = {
  indicators: readonly BacktestRunIndicatorSchema[];
};

/**
 * Creates data indicators with the chart's indicator templates while the
 * chart timeframe equals their timeframe. `KLineChart` creates only the
 * indicators saved in the chart settings; these are never saved and their
 * tooltip has no features.
 */
export function KLineChartIndicators({ indicators }: Props) {
  const chart = useChart();
  const { timeframe } = useChartSettings();

  useEffect(() => {
    if (!chart) {
      return;
    }

    const ids: string[] = [];
    indicators.forEach((item) => {
      if (item.timeframe !== timeframe) {
        return;
      }
      const paneId = item.paneOptions?.id;
      const created = chart.createIndicator(
        {
          ...item.indicator,
          id: item.id,
          ...(paneId === undefined ? {} : { paneId }),
          createTooltipDataSource: readOnlyTooltipDataSource,
        },
        item.isStack
      );
      if (created !== null) {
        ids.push(item.id);
      }
    });

    return () => {
      ids.forEach((id) => {
        chart.removeIndicator({ id });
      });
      keepExpandedPaneAfterEffects(chart);
    };
  }, [chart, indicators, timeframe]);

  return null;
}
