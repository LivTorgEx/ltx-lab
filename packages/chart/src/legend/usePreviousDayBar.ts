import { useEffect, useMemo, useState } from "react";
import type { KLineData } from "klinecharts";
import { useQueryClient } from "@tanstack/react-query";

import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import {
  intervalPlan,
  timeframesKey,
  timeframesOfKey,
  type IntervalPlan,
} from "../data/customIntervals";
import { fetchIntervalKLines } from "../data/klineQuery";
import { barDayOf } from "./legendValues";
import { loadPreviousDayBar } from "./previousDayBar";

type Options = {
  /** Last day change is on (`statusLine.lastDayChange`). */
  enabled: boolean;
  /** The key the chart's bars load for (the market-data key); `null` loads nothing. */
  dataKey: string | null;
  /** Chart timeframe in seconds. */
  timeframe: number;
  /** Timeframes the symbol has bars for (`supported_timeframes`); empty = every one. */
  supportedTimeframes: readonly number[];
  /** The time axis zone (`timeScale.timezone`, `""` = the runtime zone). */
  timeZone: string;
  /** The chart's bars (`chart.getDataList()`), ascending. */
  bars: readonly KLineData[];
};

/** The walk's result and the request it answers. */
type Found = { request: string; bar: KLineData | null };

/**
 * The last bar of the day before the chart's last bar's day, for the last day change, when the
 * chart's bars do not reach back to that day (every bar is on the last bar's day: on 1m the
 * first page is about 8 hours). The bars come from the chart's own older pages
 * (`loadPreviousDayBar`), with the interval plan the chart loads with (`KLineDataLoader`).
 * `null` while loading, when not needed (the bars hold the previous day, or Last day change is
 * off), and when the history has no earlier day.
 */
export function usePreviousDayBar({
  enabled,
  dataKey,
  timeframe,
  supportedTimeframes,
  timeZone,
  bars,
}: Options): KLineData | null {
  const queryClient = useQueryClient();
  const { loadBars } = useKLineChartDataAdapter();
  const supportedKey = timeframesKey(supportedTimeframes);
  const plan = useMemo<IntervalPlan>(
    () =>
      intervalPlan(timeframe, timeframesOfKey(supportedKey)) ?? {
        kind: "native",
        timeframe,
      },
    [timeframe, supportedKey]
  );
  const dayOf = useMemo(() => barDayOf(timeZone), [timeZone]);
  const first = bars[0];
  const last = bars[bars.length - 1];
  const day = last === undefined ? null : dayOf(last.timestamp);
  const before =
    enabled &&
    dataKey !== null &&
    first !== undefined &&
    day !== null &&
    dayOf(first.timestamp) === day
      ? first.timestamp
      : null;
  const request =
    before === null
      ? null
      : [dataKey, timeframe, supportedKey, timeZone, before, day].join("|");
  const [found, setFound] = useState<Found | null>(null);

  useEffect(() => {
    if (
      request === null ||
      before === null ||
      day === null ||
      dataKey === null
    ) {
      return;
    }
    let cancelled = false;
    loadPreviousDayBar({
      fetchPage: (params) =>
        fetchIntervalKLines(queryClient, loadBars, dataKey, plan, params),
      plan,
      before,
      day,
      dayOf,
      isCancelled: () => cancelled,
    }).then(
      (bar) => {
        if (!cancelled) {
          setFound({ request, bar });
        }
      },
      () => {
        if (!cancelled) {
          setFound({ request, bar: null });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [request, before, day, dataKey, dayOf, loadBars, plan, queryClient]);

  return found !== null && found.request === request ? found.bar : null;
}
