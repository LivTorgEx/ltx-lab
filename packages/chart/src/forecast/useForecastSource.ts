import { useQueryClient } from "@tanstack/react-query";
import type { KLineData } from "klinecharts";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import {
  cachedBarsFetch,
  loadLowerTimeframeBars,
} from "../data/lowerTimeframeBars";
import type { ChartType } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";
import { ONE_MINUTE_MS } from "./forecastAnchors";
import { forecastMinuteBar, type ForecastSource } from "./forecastCandles";
import { forecastPeriodMs, forecastTimeBased } from "./forecastDisplayBars";
import type { ChartForecastProps } from "./types";

/** The notice when the real minutes before the forecast start cannot be loaded. */
export const FORECAST_MINUTES_FAILED =
  "The bars before the forecast start did not load; the forecast candles are not shown.";

/** The real 1m bars of [B − P, B) for one data key, interval and forecast start B. */
type MinutesRequest = {
  symbolKey: string;
  timeframe: number;
  start: number;
};

/** No real minutes: the source on 1m. */
const NO_MINUTES: readonly KLineData[] = [];

/** A finished load of the real minutes: `null` bars when it failed. */
type MinutesLoad = MinutesRequest & { minutes: readonly KLineData[] | null };

function sameRequest(a: MinutesRequest, b: MinutesRequest): boolean {
  return (
    a.symbolKey === b.symbolKey &&
    a.timeframe === b.timeframe &&
    a.start === b.start
  );
}

type Options = {
  /** `KLineChart`'s `forecast`; `null` while the chart has none. */
  forecast: ChartForecastProps | null;
  /** The chart interval, seconds. */
  timeframe: number;
  chartType: ChartType;
  /** The market-data key the chart's bars load for. */
  dataSymbolKey: string | undefined;
  onNotice: ((notice: KLineChartNotice) => void) | undefined;
};

/**
 * What the chart builds its forecast candles from (`ForecastSource`), or `null` when it shows
 * none: no forecast, no drawn path, no forecast bars, a price-based chart type, an interval the
 * 1m bars cannot be placed on (`forecastPeriodMs`), or, on intervals above 1m, while the real
 * 1m bars of [B − P, B) load or after they failed (a `failed` notice). Those minutes come
 * through the bars query cache, so a later period change or entry is served from it. A
 * forecast belongs to the data key the chart showed when it was first passed: on another key
 * (the chart's market changed while the consumer still passes it) there is none.
 */
export function useForecastSource({
  forecast,
  timeframe,
  chartType,
  dataSymbolKey,
  onNotice,
}: Options): ForecastSource | null {
  const queryClient = useQueryClient();
  const { loadBars } = useKLineChartDataAdapter();

  // The data key the forecast was first passed on, kept from render to render.
  const passed = forecast !== null;
  const [owner, setOwner] = useState<string | null>(null);
  const ownerWanted = passed ? (owner ?? dataSymbolKey ?? null) : null;
  if (ownerWanted !== owner) {
    setOwner(ownerWanted);
  }

  const origin = forecast?.origin ?? null;
  const bars = forecast?.bars ?? null;
  // The forecast's candles, built once for its bars: an interval change keeps the same list.
  const forecastMinutes = useMemo(
    () => (bars === null ? null : bars.map(forecastMinuteBar)),
    [bars]
  );
  const pathDrawn = (forecast?.spec.anchors.length ?? 0) > 0;
  const periodMs = forecastPeriodMs(timeframe);
  const symbolKey =
    dataSymbolKey !== undefined && ownerWanted === dataSymbolKey
      ? dataSymbolKey
      : null;
  const wanted =
    symbolKey !== null &&
    origin !== null &&
    bars !== null &&
    bars.length > 0 &&
    pathDrawn &&
    forecastTimeBased(chartType) &&
    periodMs !== null;
  const start = origin === null ? null : origin.time + ONE_MINUTE_MS;
  // The real minutes of the chart bar holding B, on intervals above 1m.
  const minutesKey =
    wanted && periodMs !== null && periodMs > ONE_MINUTE_MS && start !== null
      ? start
      : null;
  const [load, setLoad] = useState<MinutesLoad | null>(null);

  const notice = useEffectEvent((message: KLineChartNotice) => {
    onNotice?.(message);
  });

  useEffect(() => {
    if (minutesKey === null || symbolKey === null || periodMs === null) {
      return;
    }
    const request: MinutesRequest = {
      symbolKey,
      timeframe,
      start: minutesKey,
    };
    let cancelled = false;
    const failed = () => {
      if (cancelled) {
        return;
      }
      setLoad({ ...request, minutes: null });
      notice({ kind: "failed", message: FORECAST_MINUTES_FAILED, error: null });
    };
    loadLowerTimeframeBars({
      fetchPage: cachedBarsFetch(queryClient, loadBars, symbolKey),
      timeframes: [ONE_MINUTE_MS / 1_000],
      from: minutesKey - periodMs,
      to: minutesKey,
      isCancelled: () => cancelled,
    }).then((result) => {
      if (cancelled) {
        return;
      }
      if (result.failed) {
        failed();
        return;
      }
      setLoad({ ...request, minutes: result.bars });
    }, failed);
    return () => {
      cancelled = true;
    };
  }, [minutesKey, symbolKey, timeframe, periodMs, queryClient, loadBars]);

  return useMemo(() => {
    if (
      !wanted ||
      symbolKey === null ||
      origin === null ||
      forecastMinutes === null
    ) {
      return null;
    }
    if (minutesKey === null) {
      return {
        symbolKey,
        timeframe,
        origin,
        real: NO_MINUTES,
        minutes: forecastMinutes,
      };
    }
    const request = { symbolKey, timeframe, start: minutesKey };
    if (load === null || !sameRequest(load, request) || load.minutes === null) {
      return null;
    }
    return {
      symbolKey,
      timeframe,
      origin,
      real: load.minutes,
      minutes: forecastMinutes,
    };
  }, [wanted, symbolKey, timeframe, origin, forecastMinutes, minutesKey, load]);
}
