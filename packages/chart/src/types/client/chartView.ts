/**
 * What a chart shows: its timeframe, whether a bar replay runs and whether its chart type is
 * time-based. `KLineChart onViewChange` reports it on mount and on every change.
 */
export type ChartViewState = {
  /** Seconds: the timeframe the chart shows. */
  timeframe: number;
  /** A bar replay is being started or runs. */
  replay: boolean;
  /** False on price-based chart types. */
  chartTypeTimeBased: boolean;
};
