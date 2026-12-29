import { useEffect, useMemo, useRef, useState } from "react";
import type { KLineData } from "klinecharts";
import { useQueryClient } from "@tanstack/react-query";

import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { applyPlanTrade } from "../data/aggregateBars";
import {
  intervalPlan,
  timeframesKey,
  timeframesOfKey,
  type IntervalPlan,
} from "../data/customIntervals";
import { fetchIntervalKLines, type KLineQueryParams } from "../data/klineQuery";
import type { RealtimeKLineData } from "../helpers/realtimeCandle";
import type { WebsocketTradeEvent } from "../types/client/websocket";
import {
  compareAnchor,
  compareWindowKey,
  compareWindows,
  mergeCompareBars,
  type CompareSpan,
} from "./compareBars";

export type CompareBarsStatus = "loading" | "ready" | "failed";

export type CompareBars = {
  /** Loaded and realtime bars in ascending time. */
  bars: readonly KLineData[];
  /** `failed`: a request failed and nothing was loaded. */
  status: CompareBarsStatus;
};

type Options = {
  /** Bars key of the compare symbol (`market_data_symbol_key ?? symbol_key`); `null` loads nothing. */
  dataKey: string | null;
  /** Chart timeframe in seconds. */
  timeframe: number;
  /**
   * Timeframes the compare symbol has bars for (`supported_timeframes`); an interval it lacks
   * is built from the largest one dividing it, on the main series' buckets. Omitted or empty =
   * the symbol has the chart timeframe.
   */
  supportedTimeframes?: readonly number[];
  /** Loaded main bars; the compare bars cover them. `null` until the chart has bars. */
  span: CompareSpan | null;
  /** End of the chart's data (backtest charts); the first page ends there, else now. */
  timeEndLoader: number | undefined;
  /** Builds the newest bars from trades (`subscribeTrade`). */
  realtime: boolean;
};

/** Bars of one symbol and timeframe; another key starts empty. */
type PageState = {
  session: string;
  pages: ReadonlyMap<string, readonly KLineData[]>;
  failed: boolean;
};

type LiveState = {
  session: string;
  bars: readonly KLineData[];
};

const NO_PAGES: ReadonlyMap<string, readonly KLineData[]> = new Map();
const NO_BARS: readonly KLineData[] = [];
const NO_TIMEFRAMES: readonly number[] = [];

/** The plan's request timeframe, for the session key; `none` when nothing builds the interval. */
function planKey(plan: IntervalPlan | null): string {
  if (plan === null) {
    return "none";
  }
  switch (plan.kind) {
    case "native":
      return `native:${plan.timeframe}`;
    case "aggregate":
      return `aggregate:${plan.timeframe}:${plan.source}`;
  }
}

/**
 * Bars of a compare symbol over the chart's loaded bars. The requests are the main loader's
 * pages (`compareWindows`) through the same query keys (`fetchIntervalKLines`), each fetched
 * once per symbol, timeframe and data end; older pages follow when the chart loads older bars.
 * An interval the symbol lacks is built from its lower bars (`aggregateBars`). Realtime trades
 * build the newest bars as the main loader does.
 */
export function useCompareBars({
  dataKey,
  timeframe,
  supportedTimeframes = NO_TIMEFRAMES,
  span,
  timeEndLoader,
  realtime,
}: Options): CompareBars {
  const queryClient = useQueryClient();
  const adapter = useKLineChartDataAdapter();
  const { loadBars, subscribeTrade } = adapter;
  const supportedKey = timeframesKey(supportedTimeframes);
  const plan = useMemo(
    () => intervalPlan(timeframe, timeframesOfKey(supportedKey)),
    [timeframe, supportedKey]
  );
  const session = `${dataKey ?? ""}|${planKey(plan)}|${timeEndLoader ?? ""}`;
  const [pageState, setPageState] = useState<PageState>({
    session,
    pages: NO_PAGES,
    failed: false,
  });
  const [live, setLive] = useState<LiveState>({ session, bars: NO_BARS });
  const sessionRef = useRef<string | null>(session);
  const anchorRef = useRef<{
    session: string;
    params: KLineQueryParams;
    requested: Set<string>;
  } | null>(null);
  const lastBarRef = useRef<KLineData | undefined>(undefined);

  const pages = pageState.session === session ? pageState.pages : NO_PAGES;
  const failed = pageState.session === session && pageState.failed;
  const liveBars = live.session === session ? live.bars : NO_BARS;
  const pageBars = useMemo(() => mergeCompareBars(pages.values()), [pages]);
  const bars = useMemo(
    () =>
      liveBars.length === 0 ? pageBars : mergeCompareBars([pageBars, liveBars]),
    [pageBars, liveBars]
  );

  useEffect(() => {
    sessionRef.current = session;
    return () => {
      sessionRef.current = null;
    };
  }, [session]);

  useEffect(() => {
    lastBarRef.current = pageBars[pageBars.length - 1];
  }, [pageBars]);

  const spanFirst = span?.first;
  const spanLast = span?.last;
  useEffect(() => {
    if (
      dataKey === null ||
      plan === null ||
      spanFirst === undefined ||
      spanLast === undefined
    ) {
      return;
    }

    let anchor = anchorRef.current;
    if (anchor === null || anchor.session !== session) {
      const params = compareAnchor(plan, timeEndLoader, Date.now());
      if (params === undefined) {
        return;
      }
      anchor = { session, params, requested: new Set() };
      anchorRef.current = anchor;
    }

    const { requested } = anchor;
    const windows = compareWindows(plan, anchor.params, {
      first: spanFirst,
      last: spanLast,
    });
    windows.forEach((params) => {
      const key = compareWindowKey(params);
      if (requested.has(key)) {
        return;
      }
      requested.add(key);
      fetchIntervalKLines(queryClient, loadBars, dataKey, plan, params).then(
        (loaded) => {
          if (sessionRef.current !== session) {
            return;
          }
          setPageState((previous) => {
            const current = previous.session === session ? previous : null;
            const next = new Map(current?.pages ?? NO_PAGES);
            next.set(key, loaded);
            return { session, pages: next, failed: current?.failed ?? false };
          });
        },
        () => {
          if (sessionRef.current !== session) {
            return;
          }
          setPageState((previous) =>
            previous.session === session
              ? { ...previous, failed: true }
              : { session, pages: NO_PAGES, failed: true }
          );
        }
      );
    });
  }, [
    dataKey,
    loadBars,
    plan,
    queryClient,
    session,
    spanFirst,
    spanLast,
    timeEndLoader,
  ]);

  useEffect(() => {
    if (
      !realtime ||
      dataKey === null ||
      plan === null ||
      subscribeTrade === undefined
    ) {
      return;
    }

    let current: RealtimeKLineData | null = null;
    const closed: KLineData[] = [];
    let frame: number | undefined;

    const flush = () => {
      frame = undefined;
      const latest = current;
      setLive({
        session,
        bars: latest === null ? [...closed] : [...closed, { ...latest }],
      });
    };

    const updateTrade = (trade: WebsocketTradeEvent) => {
      const update = applyPlanTrade({
        plan,
        currentCandle: current,
        trade,
        symbolKey: dataKey,
        lastBar: lastBarRef.current,
      });
      if (update.ignored) {
        return;
      }
      if (update.flushedCandle) {
        closed.push(update.flushedCandle);
      }
      current = update.currentCandle;
      if (frame === undefined) {
        frame = requestAnimationFrame(flush);
      }
    };

    const unsubscribe = subscribeTrade(dataKey, updateTrade);
    return () => {
      unsubscribe();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [dataKey, plan, realtime, session, subscribeTrade]);

  const status: CompareBarsStatus =
    bars.length > 0
      ? "ready"
      : failed
        ? "failed"
        : pages.size > 0
          ? "ready"
          : "loading";
  return { bars, status };
}
