import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useChart } from "../context/chart";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import {
  intervalPlan,
  timeframesKey,
  timeframesOfKey,
  type IntervalPlan,
} from "../data/customIntervals";
import { fetchKLines, toKLineData } from "../data/klineQuery";
import type { KLineChartDataAdapter } from "../types/client/dataAdapter";
import { createReplayFeed, type ReplayBarLoad } from "./replayDataLoader";
import { useReplayFeedSlot, useReplaySession } from "./replayContext";

type Props = {
  symbolKey: string;
  marketDataSymbolKey?: string;
  /** Draw Heikin Ashi bars, as the live loader does. */
  heikinAshi?: boolean;
  /**
   * Bars of a bounded replay source (backtest replay: the bars the run used). Omitted: the
   * data adapter's bars through the chart's bars query keys (market replay).
   */
  loadBars?: KLineChartDataAdapter["loadBars"];
};

/**
 * The chart's data loader while a replay runs, mounted in place of `KLineDataLoader` (never
 * both): the chart gets the bars up to the replay cursor, and steps reveal the next bars.
 * Each reset of the replay (start, timeframe, update interval) loads the chart again.
 */
export function KLineReplayDataLoader({
  symbolKey,
  marketDataSymbolKey,
  heikinAshi = false,
  loadBars,
}: Props) {
  const chart = useChart();
  const queryClient = useQueryClient();
  const adapter = useKLineChartDataAdapter();
  const session = useReplaySession();
  const slot = useReplayFeedSlot();
  const dataSymbolKey = marketDataSymbolKey ?? symbolKey;
  const target =
    session?.state.status === "active" ? session.state.target : null;
  const range = session?.range ?? null;
  const supportedKey = timeframesKey(session?.supportedTimeframes ?? []);
  const chartTimeframe = target?.timeframe ?? null;

  // A bounded source serves the run's own bars; a market source builds an interval it lacks
  // from the largest supported one that divides it (`data/aggregateBars.ts`).
  const plan = useMemo<IntervalPlan | null>(() => {
    if (chartTimeframe === null) {
      return null;
    }
    const native: IntervalPlan = { kind: "native", timeframe: chartTimeframe };
    return loadBars === undefined
      ? (intervalPlan(chartTimeframe, timeframesOfKey(supportedKey)) ?? native)
      : native;
  }, [chartTimeframe, loadBars, supportedKey]);

  useEffect(() => {
    if (chart === null || slot === null || target === null || plan === null) {
      return;
    }
    const load: ReplayBarLoad =
      loadBars === undefined
        ? (params) =>
            fetchKLines(queryClient, adapter.loadBars, dataSymbolKey, params)
        : (params) =>
            loadBars({ symbolKey: dataSymbolKey, ...params }).then((bars) =>
              bars.map(toKLineData)
            );
    const feed = createReplayFeed({
      target,
      load,
      plan,
      range,
      now: Date.now,
      heikinAshi,
      getDataList: () => chart.getDataList(),
      onLoaded: slot.loaded,
      onAdvanced: slot.advanced,
      onEnded: slot.ended,
    });
    const detach = slot.attach(feed);
    chart.setDataLoader(feed.dataLoader);

    return () => {
      detach();
      feed.dispose();
      chart.setDataLoader({
        getBars: ({ callback }) => {
          callback([], false);
        },
      });
    };
  }, [
    chart,
    slot,
    target,
    plan,
    range,
    queryClient,
    adapter.loadBars,
    loadBars,
    dataSymbolKey,
    heikinAshi,
  ]);

  return null;
}
