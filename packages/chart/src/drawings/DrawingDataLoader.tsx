import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { KLineData } from "klinecharts";

import { useChart } from "../context/chart";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import {
  klinesQueryKey,
  toKLineData,
  type KLineQueryParams,
} from "../data/klineQuery";
import { loadLowerTimeframeBars } from "../data/lowerTimeframeBars";
import { lastRealBar } from "../forecast/forecastData";
import { setVolumeProfileBars } from "../overlays/volumeTools";
import {
  useDrawingSession,
  type DrawingSession,
} from "./drawingSessionContext";
import { lowerTimeframeFor, volumeProfileRange } from "./geometry/volumeTools";
import type { DrawingTool } from "./types";

/** Wait after the drawings or the view stop changing before loading (unverified). */
const PLAN_DEBOUNCE_MS = 250;

/** One profile's lower-timeframe load. */
type ProfileLoad = {
  /** Timeframe and range the load is for: a new one replaces it. */
  key: string;
  cancelled: boolean;
};

type Props = {
  /** Exact symbol key the chart's bars load for (the market-data key when there is one). */
  symbolKey: string;
  /** Chart timeframe, seconds. */
  timeframe: number;
  /** Timeframes the symbol has bars for (`supported_timeframes`); omitted: every one. */
  supportedTimeframes?: readonly number[];
  /** Replay or backtest end, ms: no bar at or after it is used. */
  timeEndLoader?: number;
};

function isVolumeProfile(
  tool: DrawingTool
): tool is "fixedRangeVolumeProfile" | "anchoredVolumeProfile" {
  return tool === "fixedRangeVolumeProfile" || tool === "anchoredVolumeProfile";
}

function parseTimeframes(key: string): number[] {
  return key === "" ? [] : key.split(",").map(Number);
}

/**
 * Feeds the drawings that read data beyond the chart's bars: the Fixed range and
 * Anchored volume profiles get their lower-timeframe bars (`lowerTimeframeFor`, paged through
 * the bars query cache with the request budget, `loadLowerTimeframeBars`), which their
 * overlays read. (A bars pattern takes its snapshot of the source bars as it is placed:
 * `DrawingSessionProvider`'s `completeDrawing`.) Renders nothing.
 */
export function DrawingDataLoader({
  symbolKey,
  timeframe,
  supportedTimeframes,
  timeEndLoader,
}: Props) {
  const chart = useChart();
  const session = useDrawingSession();
  const queryClient = useQueryClient();
  const adapter = useKLineChartDataAdapter();
  const sessionRef = useRef<DrawingSession | null>(session);
  const replanRef = useRef<(() => void) | null>(null);
  const supportedKey = (supportedTimeframes ?? []).join(",");

  // Volume profiles: the plan reads the latest session, and runs again whenever the
  // drawings change.
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const summaries = session?.drawingSummaries;
  useEffect(() => {
    replanRef.current?.();
  }, [summaries]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    const supported = parseTimeframes(supportedKey);
    const barMs = timeframe * 1_000;
    const loads = new Map<string, ProfileLoad>();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fetchPage = (params: KLineQueryParams): Promise<KLineData[]> =>
      queryClient
        .fetchQuery({
          queryKey: klinesQueryKey(symbolKey, params),
          queryFn: () => adapter.loadBars({ symbolKey, ...params }),
          // A closed window never changes; the newest one gains bars.
          staleTime:
            (params.timeEnd ?? 0) < Date.now()
              ? Number.POSITIVE_INFINITY
              : params.timeframe * 1_000,
        })
        .then((bars) => bars.map(toKLineData));

    const redraw = (id: string) => {
      // A saved drawing's overlay draws again on any override (klinecharts compares a clone).
      chart.overrideOverlay({ id });
    };

    const clear = (id: string) => {
      const load = loads.get(id);
      if (load !== undefined) {
        load.cancelled = true;
        loads.delete(id);
      }
      setVolumeProfileBars(chart, id, null);
    };

    const plan = () => {
      const current = sessionRef.current;
      const last = lastRealBar(chart.getDataList());
      if (disposed || current === null || last === undefined) {
        return;
      }
      const dataEnd =
        timeEndLoader === undefined
          ? last.timestamp + barMs
          : Math.min(last.timestamp + barMs, timeEndLoader);
      const wanted = new Set<string>();
      for (const summary of current.drawingSummaries) {
        if (!isVolumeProfile(summary.tool)) {
          continue;
        }
        const drawing = current.drawing(summary.id);
        const range =
          drawing === null
            ? null
            : volumeProfileRange(summary.tool, drawing.points, barMs, dataEnd);
        if (range === null) {
          continue;
        }
        wanted.add(summary.id);
        const lower = lowerTimeframeFor({
          ...range,
          chartTimeframe: timeframe,
          supported,
        });
        // An anchored profile's range grows with the live bars: the bars formed after the
        // load come from the chart (`profileBars`), so only its start keys the load.
        const key =
          summary.tool === "anchoredVolumeProfile"
            ? `${lower}|${range.from}`
            : `${lower}|${range.from}|${range.to}`;
        if (loads.get(summary.id)?.key === key) {
          continue;
        }
        clear(summary.id);
        if (lower === timeframe) {
          // The chart's own bars are the profile's bars.
          redraw(summary.id);
          continue;
        }
        const load: ProfileLoad = { key, cancelled: false };
        loads.set(summary.id, load);
        const id = summary.id;
        void loadLowerTimeframeBars({
          fetchPage,
          timeframes: [lower],
          from: range.from,
          to: range.to,
          isCancelled: () => disposed || load.cancelled,
        }).then((result) => {
          if (disposed || load.cancelled) {
            return;
          }
          const newest = result.segments[0];
          const oldest = result.segments[result.segments.length - 1];
          setVolumeProfileBars(
            chart,
            id,
            newest === undefined || oldest === undefined
              ? null
              : {
                  timeframe: lower,
                  from: oldest.from,
                  to: newest.to,
                  bars: result.bars,
                }
          );
          redraw(id);
        });
      }
      [...loads.keys()]
        .filter((id) => !wanted.has(id))
        .forEach((id) => clear(id));
    };

    const schedule = () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        plan();
      }, PLAN_DEBOUNCE_MS);
    };

    replanRef.current = schedule;
    // The chart's first bars (and a scroll to older ones) arrive with a view change.
    chart.subscribeAction("onVisibleRangeChange", schedule);
    schedule();

    return () => {
      disposed = true;
      replanRef.current = null;
      chart.unsubscribeAction("onVisibleRangeChange", schedule);
      if (timer !== null) {
        clearTimeout(timer);
      }
      [...loads.keys()].forEach((id) => clear(id));
    };
  }, [
    chart,
    queryClient,
    adapter,
    symbolKey,
    timeframe,
    timeEndLoader,
    supportedKey,
  ]);

  return null;
}
