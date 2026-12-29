import type {
  Chart,
  DataLoader,
  DataLoaderGetBarsParams,
  DataLoaderSubscribeBarParams,
  KLineData,
} from "klinecharts";
import { useContext, useEffect, useRef } from "react";
import { useChart } from "../context/chart";
import { ForecastSourceContext } from "../context/forecastSource";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { WebsocketTradeEvent } from "../types/client/websocket";
import type { KLineChartDataAdapter } from "../types/client/dataAdapter";
import type { ChartType, ChartTypeStyles } from "../types/client/chart";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import type { RealtimeKLineData } from "../helpers/realtimeCandle";
import {
  createLoadGenerationGuard,
  fetchIntervalKLines,
  getIntervalParams,
} from "../data/klineQuery";
import { applyPlanTrade, planBarEnd } from "../data/aggregateBars";
import {
  intervalPlan,
  intervalPlanFrom,
  planSourceTimeframe,
  type IntervalPlan,
} from "../data/customIntervals";
import {
  heikinAshiPage,
  heikinAshiUpdate,
  rawBar,
} from "../display/heikinAshi";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import {
  drawnCandlesAhead,
  forecastCandlePage,
  forecastCandleSpan,
  forecastNextPageEnd,
  forecastReachEnd,
  forecastWindowEnd,
  sameForecastBars,
  sameForecastSource,
  type ForecastCandleSpan,
  type ForecastSource,
} from "../forecast/forecastCandles";
import {
  forecastDataList,
  realBarCount,
  restoredBars,
  withHeldBar,
} from "../forecast/forecastData";
import {
  registerForecastAhead,
  type ForecastAhead,
} from "../forecast/forecastAhead";
import { dataIndexPixel } from "../forecast/forecastPathOverlay";
import { registerForecastReach } from "../forecast/forecastReach";
import { firstIndexFrom, mainPaneWidth } from "../navigation/timeScaleActions";
import {
  DERIVED_OLDER_PAGES,
  buildDerivedSeries,
  derivedApplyPlan,
  derivedPrependPlan,
  derivedSeriesKey,
  derivedSeriesSpec,
  derivedSize,
  type DerivedSeriesSpec,
} from "../chartTypes/derivedSeries";
// Registers the main-series painters of Kagi and Point & figure, whose elements this loader
// builds.
import "../chartTypes/derivedGeometry";

type Props = {
  symbolKey: string;
  marketDataSymbolKey?: string;
  timeframe: number;
  timeEndLoader?: number;
  symbol?: string;
  enableRealTime?: boolean;
  /**
   * Draws Heikin Ashi bars (default off). Each bar keeps its real prices in
   * the raw fields; switching reloads the data.
   */
  heikinAshi?: boolean;
  /**
   * The chart type. Renko, Line break, Kagi and Point & figure draw the elements built from
   * the source bars (`chartTypes/derivedSeries.ts`). Default candles.
   */
  chartType?: ChartType;
  /** Settings → Symbol values the price-based types build with (box size, reversal, …). */
  chartStyles?: ChartTypeStyles;
  /** The symbol's `price_tick_size`: box size rounding. */
  priceTickSize?: number | null;
  /**
   * Timeframes the symbol has bars for (`supported_timeframes`). An interval it lacks is built
   * from the largest one dividing it (`data/aggregateBars.ts`). Omitted = every timeframe.
   */
  supportedTimeframes?: readonly number[];
};

const NO_TIMEFRAMES: readonly number[] = [];

/**
 * The timeframe whose bars build `seconds` bars: `seconds` itself when the source has it (or
 * nothing builds it: the request is then made as before), else the largest dividing one.
 */
function sourceTimeframeOf(
  seconds: number,
  supportedTimeframes: readonly number[]
): number {
  const plan = intervalPlan(seconds, supportedTimeframes);
  return plan === null ? seconds : planSourceTimeframe(plan);
}

/**
 * What the chart and its data source are. The source is the adapter's bar loader and trade
 * feed only, so the loader is set again when one of them changes, not when the consumer builds a
 * new adapter object around the same two (`KLineDataLoader`).
 */
type LoaderContext = {
  chart: Chart;
  queryClient: QueryClient;
  loadBars: KLineChartDataAdapter["loadBars"];
  subscribeTrade: KLineChartDataAdapter["subscribeTrade"];
  dataSymbolKey: string;
  timeEndLoader: number | undefined;
  realtime: boolean;
};

/** A data loader and how it ends. */
type LoaderHandle = {
  loader: DataLoader;
  dispose: () => void;
  /**
   * The forecast candles the data should hold (`null`: none). Only the time-based loader has
   * it: price-based chart types never show a forecast.
   */
  setForecast?: (source: ForecastSource | null) => void;
  /**
   * Adds the forecast candles up to `time`, a pane after it and one page more to the data, with
   * the view kept, before a view jumps there (`reachForecast`). Only the time-based loader has
   * it.
   */
  reach?: (time: number) => void;
  /**
   * The forecast candles the data does not hold yet (`forecastAhead`); `null` while the data
   * holds every one or none. Only the time-based loader has it.
   */
  ahead?: () => ForecastAhead | null;
};

/** The forecast candles in the data of the time-based loader. */
type AppliedForecast = {
  /** The source they are built from. */
  source: ForecastSource;
  /** Their span on the bar grid, whose anchor is the newest real bar's open at entry. */
  span: ForecastCandleSpan;
  /** The grid time the data holds them up to (exclusive): the pages loaded so far. */
  until: number;
};

/** Whether forecast candles after the loaded ones are left: klinecharts may ask for them. */
function morePages(forecast: AppliedForecast): boolean {
  return forecast.until < forecast.span.end;
}

/**
 * The time-based loader: klinecharts pages the chart interval's bars (built from lower bars
 * when the source lacks it) and merges live trades into the newest bar.
 *
 * Forecast candles (`setForecast`) are part of the data: the real bars, then the candles from
 * H (the bar that holds the forecast's first minute), page by page as the view reaches them, as
 * real bars are. They enter with the view's candles and one page more; klinecharts' own request
 * for newer bars, once the data's end comes into view, gets the next page from memory, up to
 * the forecast end. A jump into the forecast (`reach`) adds the pages up to its time first.
 * Loaded pages stay until the forecast leaves or the loader resets. The candles enter, change
 * and leave by a re-initialisation from memory that keeps the view: the last bar before H stays
 * on its pixel, so nothing jumps. While they are in the data, the real bars from H on (and every
 * live update) are held here, by klinecharts' own rules for one bar, and the chart gets no live
 * update, so no real bar mixes into the forecast. When the forecast leaves, the held bars come
 * back as if they had never been held. An external reset (period, symbol precision, loader)
 * loads the bars again and puts the forecast back on them. The candles not loaded yet are built
 * from memory on request (`ahead`), as their pages would bring them, for the readers that count
 * every candle of their own range.
 */
function pagedDataLoader(
  context: LoaderContext,
  plan: IntervalPlan,
  heikinAshi: boolean
): LoaderHandle {
  const {
    chart,
    queryClient,
    loadBars,
    subscribeTrade,
    dataSymbolKey,
    timeEndLoader,
  } = context;
  const loads = createLoadGenerationGuard();
  let currentCandle: RealtimeKLineData | null = null;
  let unsubscribeTrade: (() => void) | undefined;
  let animationFrameId: number | undefined;
  let barCallback: ((data: KLineData) => void) | undefined;
  // The forecast the data should hold, and whether the loader's own bars arrived.
  let wanted: ForecastSource | null = null;
  let ready = false;
  // The forecast candles in the data; `null` without them.
  let applied: AppliedForecast | null = null;
  // The candles ahead of the data (`ahead`) per `applied` they belong to: one object for each
  // state of the data's forecast candles. Weak, so it goes with that state: when the forecast
  // leaves, changes or gets a page, nothing here keeps the old source.
  const aheadOf = new WeakMap<AppliedForecast, ForecastAhead>();
  // The real bars from H on and every live bar since, at real prices.
  let held: KLineData[] = [];
  let pendingInit: KLineData[] | null = null;
  let internalReset = false;
  // Whether klinecharts may ask for older and newer pages, as the last loads answered.
  const more = { forward: false, backward: false };

  // The realtime candle holds real prices; the chart gets it as a Heikin
  // Ashi bar when that is on.
  const chartBar = (candle: KLineData): KLineData =>
    heikinAshi ? heikinAshiUpdate(chart.getDataList(), candle) : candle;

  // The newest real bar at real prices: with forecast candles in the data, the newest held
  // bar, else the last bar before them.
  const realLastBar = (): KLineData | undefined => {
    const list = chart.getDataList();
    const heldLast = applied === null ? undefined : held[held.length - 1];
    const last =
      heldLast ??
      list[applied === null ? list.length - 1 : realBarCount(list) - 1];
    return last === undefined ? undefined : rawBar(last);
  };

  // One live bar to the chart, or to the held bars while forecast candles are in the data.
  const deliver = (bar: KLineData) => {
    if (applied !== null) {
      held = withHeldBar(held, bar);
      return;
    }
    barCallback?.(chartBar(bar));
  };

  const flushUpdate = () => {
    if (currentCandle && barCallback) {
      deliver({ ...currentCandle });
    }
    animationFrameId = undefined;
  };

  const updateTrade = (trade: WebsocketTradeEvent) => {
    const lastBar = realLastBar();
    const {
      currentCandle: nextCandle,
      flushedCandle,
      ignored,
    } = applyPlanTrade({
      plan,
      currentCandle,
      trade,
      symbolKey: dataSymbolKey,
      // The merge continues from the real prices of the last real bar.
      lastBar,
    });

    if (ignored) {
      return;
    }

    if (flushedCandle && barCallback) {
      // Current candle closed — force-push it immediately so it is never
      // lost while the tab is hidden and RAF is paused.
      if (animationFrameId !== undefined) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = undefined;
      }
      deliver(flushedCandle);
    }

    currentCandle = nextCandle;

    if (animationFrameId === undefined) {
      animationFrameId = requestAnimationFrame(flushUpdate);
    }
  };

  // Re-initialises the chart data from memory (`list`) and keeps the view: the bar at
  // `anchorIndex`, the same bar in the old and the new list, goes back to its pixel. The trade
  // feed stays subscribed.
  const reinit = (list: KLineData[], anchorIndex: number) => {
    const before = dataIndexPixel(chart, anchorIndex);
    pendingInit = list;
    internalReset = true;
    chart.resetData();
    internalReset = false;
    pendingInit = null;
    const after = before === null ? null : dataIndexPixel(chart, anchorIndex);
    if (before !== null && after !== null && before !== after) {
      chart.scrollByDistance(before - after);
    }
  };

  // A page of forecast candles as the chart draws it after the data: Heikin Ashi continues
  // the chain from the data's last bar.
  const drawnPage = (page: KLineData[]): KLineData[] =>
    heikinAshi ? heikinAshiPage("backward", page, chart.getDataList()) : page;

  // The candles of `current` that open in [from, to] and that the data does not hold yet, as
  // their pages would bring them: Heikin Ashi continues its chain from the data's last bar.
  const candlesAhead = (
    current: AppliedForecast,
    from: number,
    to: number
  ): KLineData[] => {
    const data = chart.getDataList();
    return drawnCandlesAhead(
      current.source,
      current.span,
      current.until,
      from,
      to,
      heikinAshi ? { previous: data[data.length - 1] } : null
    );
  };

  // Puts the data in line with `wanted`. The real list is the data's own without forecast
  // candles, else their real part with the held bars back; the candles then replace its bars
  // from H on: those up to the view's right edge and one page more, and at least the pages the
  // data held before. The grid anchor stays from the first entry, so H only moves with the
  // origin.
  const applyWanted = () => {
    if (!ready || (wanted === null && applied === null)) {
      return;
    }
    const data = chart.getDataList();
    const real =
      applied === null
        ? { list: data, kept: data.length }
        : restoredBars(data.slice(0, realBarCount(data)), held, heikinAshi);
    const anchor =
      applied?.span.anchor ?? real.list[real.list.length - 1]?.timestamp;
    const span =
      wanted === null || anchor === undefined
        ? null
        : forecastCandleSpan(wanted, anchor);
    const split = span === null ? 0 : firstIndexFrom(real.list, span.from);
    const until =
      span === null
        ? 0
        : forecastWindowEnd(
            span,
            chart.getVisibleRange().realTo - split,
            applied?.until ?? null
          );
    const candles =
      wanted === null || span === null
        ? []
        : forecastCandlePage(wanted, span, span.from, until);
    if (wanted === null || span === null || candles.length === 0) {
      if (applied !== null) {
        held = [];
        applied = null;
        reinit(real.list, real.kept - 1);
      }
      return;
    }
    const prefix = real.list.slice(0, split);
    const shown = forecastDataList(prefix, candles, heikinAshi);
    const next: AppliedForecast = { source: wanted, span, until };
    if (
      applied !== null &&
      applied.span.from === span.from &&
      applied.until === until &&
      morePages(applied) === morePages(next) &&
      sameForecastBars(data.slice(realBarCount(data)), shown)
    ) {
      // The same candles: the data stays, and later pages come from the new source.
      applied = next;
      return;
    }
    held = real.list.slice(split).map(rawBar);
    applied = next;
    reinit([...prefix, ...shown], Math.min(split, real.kept) - 1);
  };

  const loader: DataLoader = {
    getBars: ({ callback, type, timestamp }: DataLoaderGetBarsParams) => {
      // A newer `init` load (reset) or the end of this loader drops the
      // result of this load.
      const generation = loads.begin(type);
      if (type === "init" && pendingInit !== null) {
        // A re-initialisation from memory: no request.
        const list = pendingInit;
        pendingInit = null;
        callback(list, {
          forward: more.forward,
          backward: applied === null ? more.backward : morePages(applied),
        });
        return;
      }
      if (type === "init") {
        // The bars load again (an external reset): the forecast goes back on them once they
        // arrive. Live bars stay held until then.
        ready = false;
      }
      if (type === "backward" && applied !== null) {
        // The data ends with the forecast candles: the next page of them, from memory. A
        // re-initialisation shows the data's end until it puts the view back, so it gets none:
        // the pages do not grow with each change of the forecast.
        const current = applied;
        const next = forecastNextPageEnd(current.span, current.until);
        if (internalReset || next <= current.until) {
          callback([], { backward: morePages(current) });
          return;
        }
        const page = forecastCandlePage(
          current.source,
          current.span,
          current.until,
          next
        );
        // Before the callback: klinecharts asks for the page after it at once while the data's
        // end is still in view.
        applied = { ...current, until: next };
        callback(drawnPage(page), { backward: morePages(applied) });
        return;
      }
      const queryParams = getIntervalParams(
        plan,
        { type, timestamp },
        timeEndLoader,
        Date.now()
      );

      if (!queryParams) {
        callback([], false);
        return;
      }

      if (!dataSymbolKey) {
        console.error(`[KLineDataLoader] symbolKey is empty, skipping getBars`);
        callback([], false);
        return;
      }

      if (
        timeEndLoader &&
        type !== "init" &&
        (!timestamp || timestamp > timeEndLoader)
      ) {
        callback([], false);
        return;
      }

      fetchIntervalKLines(
        queryClient,
        loadBars,
        dataSymbolKey,
        plan,
        queryParams
      ).then((data) => {
        if (!loads.isCurrent(generation)) {
          return;
        }
        const hasMore = data.length !== 0;
        switch (type) {
          case "init":
            // The new bars hold the real bars the forecast held.
            applied = null;
            held = [];
            more.forward = hasMore;
            more.backward = hasMore;
            break;
          case "forward":
            more.forward = hasMore;
            break;
          case "backward":
            more.backward = hasMore;
            break;
          case "update":
            break;
        }
        callback(
          heikinAshi ? heikinAshiPage(type, data, chart.getDataList()) : data,
          hasMore
        );
        if (type === "init") {
          ready = true;
          applyWanted();
        }
      });
    },
    subscribeBar: context.realtime
      ? ({ callback }: DataLoaderSubscribeBarParams) => {
          barCallback = callback;
          if (unsubscribeTrade === undefined) {
            unsubscribeTrade = subscribeTrade?.(dataSymbolKey, updateTrade);
          }
        }
      : undefined,
    unsubscribeBar: context.realtime
      ? () => {
          // A re-initialisation from memory keeps the trade feed.
          if (internalReset) {
            return;
          }
          unsubscribeTrade?.();
          unsubscribeTrade = undefined;
        }
      : undefined,
  };

  return {
    loader,
    dispose: () => {
      loads.dispose();
      if (animationFrameId !== undefined) {
        cancelAnimationFrame(animationFrameId);
      }
      unsubscribeTrade?.();
      unsubscribeTrade = undefined;
      currentCandle = null;
      barCallback = undefined;
      pendingInit = null;
      held = [];
      applied = null;
      wanted = null;
      ready = false;
    },
    setForecast: (source) => {
      const next =
        source !== null &&
        source.symbolKey === dataSymbolKey &&
        source.timeframe === plan.timeframe
          ? source
          : null;
      if (sameForecastSource(next, wanted)) {
        return;
      }
      wanted = next;
      applyWanted();
    },
    reach: (time) => {
      const current = applied;
      if (!ready || current === null) {
        return;
      }
      const width = mainPaneWidth(chart);
      const target = forecastReachEnd(
        current.span,
        time,
        width === null ? 0 : width / chart.getBarSpace().bar
      );
      if (target <= current.until) {
        return;
      }
      const data = chart.getDataList();
      const page = drawnPage(
        forecastCandlePage(current.source, current.span, current.until, target)
      );
      applied = { ...current, until: target };
      // Appended: the data's last bar keeps its pixel, so the view stays.
      reinit([...data, ...page], data.length - 1);
    },
    ahead: () => {
      const current = applied;
      if (!ready || current === null || !morePages(current)) {
        return null;
      }
      const kept = aheadOf.get(current);
      if (kept !== undefined) {
        return kept;
      }
      const { minutes } = current.source;
      const endClose = minutes[minutes.length - 1]?.close;
      if (endClose === undefined) {
        return null;
      }
      const ahead: ForecastAhead = {
        start: current.until,
        endClose,
        candles: (from, to) => candlesAhead(current, from, to),
      };
      aheadOf.set(current, ahead);
      return ahead;
    },
  };
}

/**
 * The loader of a list kept in memory: the price-based types. The source bars
 * of `plan` stay in memory and the chart gets the list built from them. Live trades update the source; once per frame the list is rebuilt and applied with
 * its apply plan (append, replace the last element, or re-initialise from memory and keep
 * the view). Older pages rebuild the list from the new first bar.
 */
function memoryDataLoader(
  context: LoaderContext,
  plan: IntervalPlan,
  spec: DerivedSeriesSpec
): LoaderHandle {
  const {
    chart,
    queryClient,
    loadBars,
    subscribeTrade,
    dataSymbolKey,
    timeEndLoader,
  } = context;
  const loads = createLoadGenerationGuard();
  let sourceBars: KLineData[] = [];
  let applied: KLineData[] = [];
  let size: number | null = null;
  let olderPages = 0;
  let olderDone = false;
  let pendingInit: KLineData[] | null = null;
  let restoreTo: number | null = null;
  let internalReset = false;
  let currentCandle: RealtimeKLineData | null = null;
  let unsubscribeTrade: (() => void) | undefined;
  let animationFrameId: number | undefined;
  let barCallback: ((data: KLineData) => void) | undefined;

  // Bars from this index on are still forming.
  const closedCount = (): number => {
    const last = sourceBars[sourceBars.length - 1];
    if (last === undefined) {
      return 0;
    }
    return planBarEnd(plan, last.timestamp) > Date.now()
      ? sourceBars.length - 1
      : sourceBars.length;
  };

  const canLoadOlder = (): boolean =>
    !olderDone && olderPages < DERIVED_OLDER_PAGES;

  const build = (): KLineData[] => {
    // The size stays fixed once the list has elements, so live updates add elements.
    if (size === null || applied.length === 0) {
      size = derivedSize(spec, sourceBars, closedCount());
    }
    return size === null
      ? []
      : buildDerivedSeries(spec, size, sourceBars, closedCount());
  };

  // Re-initialises the chart data from memory; a view scrolled back keeps its right edge.
  const reinit = (elements: KLineData[]) => {
    const dataList = chart.getDataList();
    const { to } = chart.getVisibleRange();
    restoreTo =
      to < dataList.length ? (dataList[to - 1]?.timestamp ?? null) : null;
    pendingInit = elements;
    internalReset = true;
    chart.resetData();
    internalReset = false;
  };

  const apply = () => {
    animationFrameId = undefined;
    const next = build();
    const applyPlan = derivedApplyPlan(applied, next);
    switch (applyPlan.kind) {
      case "unchanged":
        return;
      case "append":
      case "replace_last": {
        const push = barCallback;
        if (push === undefined) {
          return;
        }
        applied = next;
        applyPlan.elements.forEach((element) => push(element));
        return;
      }
      case "reinit":
        reinit(next);
        return;
    }
  };

  const updateTrade = (trade: WebsocketTradeEvent) => {
    const update = applyPlanTrade({
      plan,
      currentCandle,
      trade,
      symbolKey: dataSymbolKey,
      lastBar: sourceBars[sourceBars.length - 1],
    });
    if (update.ignored || update.currentCandle === null) {
      return;
    }
    currentCandle = update.currentCandle;
    const candle = { ...currentCandle };
    const last = sourceBars[sourceBars.length - 1];
    sourceBars =
      last !== undefined && last.timestamp === candle.timestamp
        ? [...sourceBars.slice(0, -1), candle]
        : [...sourceBars, candle];
    if (animationFrameId === undefined) {
      animationFrameId = requestAnimationFrame(apply);
    }
  };

  const loadInit = (
    callback: DataLoaderGetBarsParams["callback"],
    generation: number
  ) => {
    sourceBars = [];
    applied = [];
    size = null;
    olderPages = 0;
    olderDone = false;
    currentCandle = null;
    const params = getIntervalParams(
      plan,
      { type: "init", timestamp: null },
      timeEndLoader,
      Date.now()
    );
    if (params === undefined || !dataSymbolKey) {
      callback([], false);
      return;
    }
    fetchIntervalKLines(
      queryClient,
      loadBars,
      dataSymbolKey,
      plan,
      params
    ).then((page) => {
      if (!loads.isCurrent(generation)) {
        return;
      }
      sourceBars = [...page];
      olderDone = page.length === 0;
      applied = build();
      callback(applied, { forward: canLoadOlder(), backward: false });
    });
  };

  const loadOlder = (
    callback: DataLoaderGetBarsParams["callback"],
    generation: number
  ) => {
    const first = sourceBars[0];
    const params =
      first !== undefined && canLoadOlder()
        ? getIntervalParams(
            plan,
            { type: "forward", timestamp: first.timestamp },
            timeEndLoader,
            Date.now()
          )
        : undefined;
    if (first === undefined || params === undefined) {
      callback([], false);
      return;
    }
    olderPages += 1;
    fetchIntervalKLines(
      queryClient,
      loadBars,
      dataSymbolKey,
      plan,
      params
    ).then((page) => {
      if (!loads.isCurrent(generation)) {
        return;
      }
      const older = page.filter((bar) => bar.timestamp < first.timestamp);
      if (older.length === 0) {
        olderDone = true;
        callback([], { forward: false });
        return;
      }
      sourceBars = [...older, ...sourceBars];
      // The list starts again from the new first bar.
      size = derivedSize(spec, sourceBars, closedCount());
      const next = build();
      const prependPlan = derivedPrependPlan(applied, next);
      if (prependPlan.kind === "prepend") {
        applied = next;
        callback(prependPlan.elements, { forward: canLoadOlder() });
        return;
      }
      callback([], { forward: canLoadOlder() });
      reinit(next);
    });
  };

  const loader: DataLoader = {
    getBars: ({ callback, type }: DataLoaderGetBarsParams) => {
      const generation = loads.begin(type);
      if (type === "init" && pendingInit !== null) {
        // A re-initialisation from memory: no request.
        applied = pendingInit;
        pendingInit = null;
        callback(applied, { forward: canLoadOlder(), backward: false });
        if (restoreTo !== null) {
          chart.scrollToTimestamp(restoreTo);
          restoreTo = null;
        }
        return;
      }
      switch (type) {
        case "init":
          loadInit(callback, generation);
          return;
        case "forward":
          loadOlder(callback, generation);
          return;
        case "backward":
        case "update":
          // The list ends at the newest source bar; live trades extend it.
          callback([], false);
          return;
      }
    },
    subscribeBar: context.realtime
      ? ({ callback }: DataLoaderSubscribeBarParams) => {
          barCallback = callback;
          if (unsubscribeTrade === undefined) {
            unsubscribeTrade = subscribeTrade?.(dataSymbolKey, updateTrade);
          }
        }
      : undefined,
    unsubscribeBar: context.realtime
      ? () => {
          // A re-initialisation from memory keeps the trade feed.
          if (internalReset) {
            return;
          }
          unsubscribeTrade?.();
          unsubscribeTrade = undefined;
        }
      : undefined,
  };

  return {
    loader,
    dispose: () => {
      loads.dispose();
      if (animationFrameId !== undefined) {
        cancelAnimationFrame(animationFrameId);
      }
      unsubscribeTrade?.();
      unsubscribeTrade = undefined;
      currentCandle = null;
      barCallback = undefined;
      pendingInit = null;
    },
  };
}

export function KLineDataLoader({
  symbolKey,
  marketDataSymbolKey,
  timeframe,
  timeEndLoader,
  symbol,
  enableRealTime = true,
  heikinAshi = false,
  chartType = "candles",
  chartStyles = DEFAULT_CHART_TYPE_STYLES,
  priceTickSize = null,
  supportedTimeframes = NO_TIMEFRAMES,
}: Props) {
  const chart = useChart();
  const queryClient = useQueryClient();
  // The Simulation's forecast candles (`ForecastSourceContext`); `null` for none. Changing it
  // never reloads the bars: the time-based loader puts the candles into the data, changes them
  // or takes them out with the view kept (`LoaderHandle.setForecast`).
  const forecastSource = useContext(ForecastSourceContext);
  // Only the bar loader and the trade feed: every `setDataLoader` makes klinecharts fit each
  // price axis again (a range the user set is lost) and reload the bars (the view goes back to
  // the newest bar). A new adapter object around the same two functions, such as the trade
  // page's alert adapter built again for a new markets list, keeps the loader.
  const { loadBars, subscribeTrade } = useKLineChartDataAdapter();
  const dataSymbolKey = marketDataSymbolKey ?? symbolKey;
  // The loader reloads when the bars it requests change, not when the supported list arrives.
  const sourceTimeframe = sourceTimeframeOf(timeframe, supportedTimeframes);
  // The derived list reloads when what it is built with changes (`derivedSeriesKey`), not
  // on a colour change; the effect reads the spec of that key from the ref.
  const derived = derivedSeriesSpec(chartType, chartStyles, priceTickSize);
  const derivedKey = derivedSeriesKey(derived);
  const derivedRef = useRef(derived);
  // The forecast is not a dependency of the loader: a new one changes the data of the same
  // loader (`setForecast`), and a new loader starts with the current one.
  const forecastRef = useRef(forecastSource);
  const handleRef = useRef<LoaderHandle | null>(null);

  useEffect(() => {
    derivedRef.current = derived;
    forecastRef.current = forecastSource;
  });

  // Setup data loader following klinecharts official API
  useEffect(() => {
    if (!chart) {
      return;
    }

    const spec = derivedRef.current;
    const plan = intervalPlanFrom(timeframe, sourceTimeframe);
    const context: LoaderContext = {
      chart,
      queryClient,
      loadBars,
      subscribeTrade,
      // Provider realtime events use the complete symbol_key, for example
      // "EXCHANGE#BASE-QUOTE#SWAP". Keep it intact for filtering.
      dataSymbolKey,
      timeEndLoader,
      realtime: Boolean(enableRealTime && dataSymbolKey && subscribeTrade),
    };
    const handle =
      spec === null
        ? pagedDataLoader(context, plan, heikinAshi)
        : memoryDataLoader(context, plan, spec);

    chart.setDataLoader(handle.loader);
    handle.setForecast?.(forecastRef.current);
    handleRef.current = handle;
    const unregisterReach =
      handle.reach === undefined
        ? null
        : registerForecastReach(chart, handle.reach);
    const unregisterAhead =
      handle.ahead === undefined
        ? null
        : registerForecastAhead(chart, handle.ahead);

    // Cleanup function when component unmounts or dependencies change
    return () => {
      unregisterReach?.();
      unregisterAhead?.();
      handleRef.current = null;
      handle.dispose();
      // Reset data loader to stop real-time updates
      chart.setDataLoader({
        getBars: (params) => {
          params.callback([], false);
        },
      });
    };
  }, [
    chart,
    queryClient,
    loadBars,
    subscribeTrade,
    timeframe,
    symbolKey,
    dataSymbolKey,
    marketDataSymbolKey,
    timeEndLoader,
    symbol,
    enableRealTime,
    heikinAshi,
    derivedKey,
    sourceTimeframe,
  ]);

  useEffect(() => {
    handleRef.current?.setForecast?.(forecastSource);
  }, [forecastSource]);

  return null;
}
