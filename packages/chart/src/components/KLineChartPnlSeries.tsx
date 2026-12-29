import { useEffect } from "react";
import { registerIndicator, type Chart } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { keepExpandedPaneAfterEffects } from "../indicators/indicatorOperations";
import { themeLineColor, themeToneColor } from "../indicators/indicatorSeries";
import {
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
  PNL_SERIES_INDICATORS,
  pnlSeriesCalcParams,
  pnlSeriesColors,
  pnlSeriesLineStyles,
  pnlSeriesTemplate,
  type PnlSeries,
  type PnlSeriesColors,
  type PnlSeriesFeed,
  type PnlSeriesKind,
  type PnlSeriesSettings,
} from "../indicators/pnlSeries";

type Props = {
  /** The indicator id. */
  id: string;
  /** Which indicator: "Backtest PnL" (`run`) or a "Bot PnL" line (`report`). */
  kind: PnlSeriesKind;
  /** The pane it is drawn in, created under the candles while it has an indicator. */
  paneId: string;
  /** The legend name; omitted: the indicator name. */
  shortName?: string;
  series: PnlSeries;
  /**
   * The lines it draws (its settings, the same for both kinds). Keep the same object while
   * they do not change (`pnlSeriesSettingsOf` returns one object per set of lines).
   */
  settings: PnlSeriesSettings;
  /**
   * The colour of the PnL and its band; omitted: the first indicator line colour. The long
   * PnL always takes the up colour and the short PnL the down colour.
   */
  color?: string;
};

registerIndicator(pnlSeriesTemplate(BACKTEST_PNL_INDICATOR));
registerIndicator(pnlSeriesTemplate(BOT_PNL_INDICATOR));

/**
 * The chart theme's colours: the PnL and its band in the first indicator line colour, the
 * long PnL in the up colour, the short PnL in the down colour.
 */
function themeColors(chart: Chart): PnlSeriesColors {
  return {
    main: themeLineColor(chart, 0),
    long: themeToneColor(chart, "up"),
    short: themeToneColor(chart, "down"),
  };
}

/**
 * One PnL series indicator in `paneId` under the candles (one implementation for "Backtest
 * PnL" and every "Bot PnL" line): the lines `settings` draw of `series` at each bar close of
 * the chart's period. It is never saved to the chart settings; its legend row hides it and
 * removes it (`ChartLegend` `onRemoveSeries`). A new `paneId` moves it to that pane.
 */
export function KLineChartPnlSeries({
  id,
  kind,
  paneId,
  shortName,
  series,
  settings,
  color,
}: Props) {
  const chart = useChart();
  const { timeframe } = useChartSettings();
  const name = PNL_SERIES_INDICATORS[kind];

  useEffect(() => {
    if (!chart) {
      return;
    }
    chart.createIndicator({ name, id, paneId }, true);
    return () => {
      chart.removeIndicator({ id });
      keepExpandedPaneAfterEffects(chart);
    };
  }, [chart, name, id, paneId]);

  // `paneId` is a dependency: a move creates the indicator again.
  useEffect(() => {
    if (!chart) {
      return;
    }
    const data = { series, periodMs: timeframe * 1000 };
    const extendData: PnlSeriesFeed = { data: () => data };
    chart.overrideIndicator({ id, name, extendData });
  }, [chart, name, id, paneId, series, timeframe]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    const colors = pnlSeriesColors(themeColors(chart), color);
    chart.overrideIndicator({
      id,
      name,
      shortName: shortName ?? name,
      calcParams: pnlSeriesCalcParams(settings),
      styles: pnlSeriesLineStyles(settings, colors),
    });
  }, [chart, name, id, paneId, shortName, settings, color]);

  return null;
}
