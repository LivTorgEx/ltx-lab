import type {
  DataLoader,
  DataLoaderGetBarsParams,
  DataLoadMore,
  KLineData,
} from "klinecharts";

import { aggregateBars, bucketShift, bucketStart } from "../data/aggregateBars";
import {
  SOURCE_BARS_LIMIT,
  sourceBarsPerBucket,
  type IntervalPlan,
} from "../data/customIntervals";
import {
  KLINE_PAGE_SIZE,
  aggregatePageBuckets,
  createLoadGenerationGuard,
  type KLineQueryParams,
} from "../data/klineQuery";
import { heikinAshiPage, heikinAshiUpdate } from "../display/heikinAshi";
import { replayBarEnd } from "./replayIntervals";
import type { ReplayRange, ReplayTarget } from "./replayState";

/** Bars left after the cursor when the next page is fetched. */
export const REPLAY_PREFETCH_THRESHOLD = 50;

/**
 * Loads the source's bars of `params.timeframe` that open in `[timeStart, timeEnd)`, oldest
 * first; at most `limit`, the newest when the window holds more. Every window the feed asks
 * for holds at most `limit` bars, so a source that keeps the oldest bars works as well.
 */
export type ReplayBarLoad = (
  params: KLineQueryParams
) => Promise<readonly KLineData[]>;

export type ReplayFeedOptions = {
  /** The bars to reveal first: those up to `target.cursor`. */
  target: ReplayTarget;
  load: ReplayBarLoad;
  /**
   * How the chart bars of `target.timeframe` load: as the source has them (default), or built
   * from a lower supported timeframe (`data/aggregateBars.ts`) when it lacks the interval.
   * Update bars (`target.updateInterval`) are always the source's own.
   */
  plan?: IntervalPlan;
  /** A bounded source (backtest run): no bar outside it is loaded or revealed. */
  range: ReplayRange | null;
  /** Current time (ms): a market source has no bar that opens after it. */
  now: () => number;
  /** Draw Heikin Ashi bars; the chains continue from the chart's bars. */
  heikinAshi: boolean;
  /** The bars on the chart. */
  getDataList: () => readonly KLineData[];
  /** Bars per request; default `KLINE_PAGE_SIZE`. */
  pageSize?: number;
  /** Bars left after the cursor when the next page is fetched; default `REPLAY_PREFETCH_THRESHOLD`. */
  prefetchThreshold?: number;
  /**
   * The chart has the revealed bars and takes steps; `cursor` is the newest revealed step bar
   * (`null`: none, or the target's cursor stands).
   */
  onLoaded: (generation: number, cursor: number | null) => void;
  /** A step revealed the step bar that opens at `cursor`; `ended`: the source has no later one. */
  onAdvanced: (generation: number, cursor: number, ended: boolean) => void;
  /** The source has no step bar after the cursor. */
  onEnded: (generation: number) => void;
};

/**
 * - `stepped`: the next step bar was revealed.
 * - `waiting`: the next bars are still being fetched.
 * - `ended`: the source has no step bar after the cursor.
 * - `not_ready`: the chart has not loaded the revealed bars yet.
 */
export type ReplayStepResult = "stepped" | "waiting" | "ended" | "not_ready";

export type ReplayFeed = {
  /** Set on the chart with `setDataLoader`; every reset of the chart loads the revealed bars again. */
  dataLoader: DataLoader;
  /** Reveals exactly the next step bar. */
  step: () => ReplayStepResult;
  /**
   * Reveals every step bar that closes at or before `edge` (ms), now and as the next pages
   * arrive: the cursor of the chart that drives the layout's replay (Replay on all charts).
   */
  advanceTo: (edge: number) => void;
  /** Drops every load still in flight; nothing reaches the chart afterwards. */
  dispose: () => void;
};

/**
 * Request of the `pageSize` bars that open before `time` (exclusive), inside the range of a
 * bounded source; `null` when the range has no such bar.
 */
export function replayPageBefore(
  timeframe: number,
  time: number,
  pageSize: number,
  range: ReplayRange | null
): KLineQueryParams | null {
  const timeStart = Math.max(
    time - pageSize * timeframe * 1_000,
    range?.start ?? Number.NEGATIVE_INFINITY
  );
  if (timeStart >= time) {
    return null;
  }
  return { timeStart, timeEnd: time, timeframe, limit: pageSize };
}

/**
 * Request of at most `pageSize` bars that open after `time` (exclusive). `null` when no later
 * bar can exist: past the end of a bounded source, or after `now` for a market source.
 */
export function replayPageAfter(
  timeframe: number,
  time: number,
  pageSize: number,
  range: ReplayRange | null,
  now: number
): KLineQueryParams | null {
  const timeStart = time + 1;
  const timeEnd = time + pageSize * timeframe * 1_000;
  if (range === null) {
    return timeStart > now
      ? null
      : { timeStart, timeEnd, timeframe, limit: pageSize };
  }
  if (timeStart >= range.end) {
    return null;
  }
  return {
    timeStart,
    timeEnd: Math.min(timeEnd, range.end),
    timeframe,
    limit: pageSize,
  };
}

/** Buckets per page of an interval built from lower bars, and the source bars they hold. */
function aggregatePage(
  plan: Extract<IntervalPlan, { kind: "aggregate" }>,
  pageSize: number
): { buckets: number; limit: number } {
  const buckets = Math.min(pageSize, aggregatePageBuckets(plan));
  return {
    buckets,
    limit: buckets * sourceBarsPerBucket(plan.timeframe, plan.source),
  };
}

/**
 * Request of one page of chart bars of `plan` that open before `end` (exclusive). An interval
 * the source has is `replayPageBefore`; a built one requests the source bars of whole buckets,
 * up to the end of the bucket before `end`.
 */
export function replayPlanPageBefore(
  plan: IntervalPlan,
  end: number,
  pageSize: number,
  range: ReplayRange | null
): KLineQueryParams | null {
  switch (plan.kind) {
    case "native":
      return replayPageBefore(plan.timeframe, end, pageSize, range);
    case "aggregate": {
      const interval = plan.timeframe;
      const { buckets, limit } = aggregatePage(plan, pageSize);
      const alignedEnd = bucketShift(
        bucketStart(end - 1, interval),
        interval,
        1
      );
      const timeStart = Math.max(
        bucketShift(alignedEnd, interval, -buckets),
        range?.start ?? Number.NEGATIVE_INFINITY
      );
      if (timeStart >= alignedEnd) {
        return null;
      }
      return {
        timeStart,
        timeEnd: alignedEnd - 1,
        timeframe: plan.source,
        limit,
      };
    }
  }
}

/**
 * Request of one page of chart bars of `plan` that open after the bar at `time`. An interval
 * the source has is `replayPageAfter`; a built one requests the source bars of the whole
 * buckets after the bucket of `time`.
 */
export function replayPlanPageAfter(
  plan: IntervalPlan,
  time: number,
  pageSize: number,
  range: ReplayRange | null,
  now: number
): KLineQueryParams | null {
  switch (plan.kind) {
    case "native":
      return replayPageAfter(plan.timeframe, time, pageSize, range, now);
    case "aggregate": {
      const interval = plan.timeframe;
      const { buckets, limit } = aggregatePage(plan, pageSize);
      const timeStart = bucketShift(bucketStart(time, interval), interval, 1);
      if (range === null ? timeStart > now : timeStart >= range.end) {
        return null;
      }
      const end = Math.min(
        bucketShift(timeStart, interval, buckets),
        range?.end ?? Number.POSITIVE_INFINITY
      );
      return { timeStart, timeEnd: end - 1, timeframe: plan.source, limit };
    }
  }
}

/** The chart bars of `plan` from the source bars of one request. */
export function replayChartBars(
  plan: IntervalPlan,
  bars: readonly KLineData[]
): KLineData[] {
  switch (plan.kind) {
    case "native":
      return [...bars];
    case "aggregate":
      return aggregateBars(bars, plan.timeframe);
  }
}

/** `bar` merged into `forming`: the highest high, the lowest low, its close, summed volumes. */
function mergeBar(forming: KLineData, bar: KLineData): KLineData {
  return {
    ...forming,
    high: Math.max(forming.high, bar.high),
    low: Math.min(forming.low, bar.low),
    close: bar.close,
    volume: (forming.volume ?? 0) + (bar.volume ?? 0),
    buy: (forming.buy ?? 0) + (bar.buy ?? 0),
    sell: (forming.sell ?? 0) + (bar.sell ?? 0),
  };
}

/**
 * The forming chart bar: the revealed update bars of one chart bar, at its open
 * time `open`: the first open, the highest high, the lowest low, the last close and the summed
 * volume, buy and sell; `null` without update bars.
 */
export function formingBar(
  open: number,
  bars: readonly KLineData[]
): KLineData | null {
  const [first, ...rest] = bars;
  if (first === undefined) {
    return null;
  }
  const start: KLineData = {
    timestamp: open,
    open: first.open,
    high: first.high,
    low: first.low,
    close: first.close,
    volume: first.volume ?? 0,
    buy: first.buy ?? 0,
    sell: first.sell ?? 0,
  };
  return rest.reduce(mergeBar, start);
}

/** Bars fetched ahead of the cursor, page by page. */
type Series = {
  /** Fetched bars after the cursor, oldest first. */
  queue: KLineData[];
  /** The next page holds the bars that open after this time; `null` before the first load. */
  fetchedUntil: number | null;
  exhausted: boolean;
  fetching: boolean;
  /** The request of the page after a time; `null` when no later bar can exist. */
  pageAfter: (time: number) => KLineQueryParams | null;
  /** The bars of a loaded page. */
  convert: (bars: readonly KLineData[]) => KLineData[];
};

function createSeries(
  pageAfter: Series["pageAfter"],
  convert: Series["convert"]
): Series {
  return {
    queue: [],
    fetchedUntil: null,
    exhausted: false,
    fetching: false,
    pageAfter,
    convert,
  };
}

function resetSeries(series: Series): void {
  series.queue = [];
  series.fetchedUntil = null;
  series.exhausted = false;
  series.fetching = false;
}

/**
 * The data loader of a bar replay (it replaces the live loader while the replay runs):
 * - `init` loads the bars up to the cursor; no later bar reaches the chart (no look-ahead).
 *   The chart never asks for newer bars.
 * - Older bars load page by page when the chart scrolls left.
 * - "Same as chart": the chart bars after the cursor are prefetched into a buffer, page by
 *   page, while fewer than `prefetchThreshold` are left; `step` reveals exactly the next one
 *   through the `subscribeBar` callback.
 * - An update interval: the chart bars (boundaries and completed bars) and the
 *   update bars (steps) are prefetched. A step reveals the next update bar: the chart bar it
 *   belongs to (open at or before it, from the chart bars) forms from the revealed update
 *   bars and is pushed with that chart bar's time (klinecharts replaces the last bar); when
 *   it completes, the source's chart bar replaces the formed one.
 * - A chart interval the source lacks is built from a lower supported timeframe (`plan`).
 * - Every load checks its generation: a newer `init` (any chart reset) or `dispose` drops the
 *   results of older loads.
 * The feed serves one target; a new target needs a new feed.
 */
export function createReplayFeed({
  target,
  load,
  plan = { kind: "native", timeframe: target.timeframe },
  range,
  now,
  heikinAshi,
  getDataList,
  pageSize = KLINE_PAGE_SIZE,
  prefetchThreshold = REPLAY_PREFETCH_THRESHOLD,
  onLoaded,
  onAdvanced,
  onEnded,
}: ReplayFeedOptions): ReplayFeed {
  const { generation, timeframe, updateInterval } = target;
  const stepTimeframe = updateInterval ?? timeframe;
  const loads = createLoadGenerationGuard();
  /** Open time of the newest revealed step bar (the target cursor until one is revealed). */
  let cursor = target.cursor;
  /** The newest revealed step bar after the last `init`; `null`: none, or the target's cursor. */
  let loadedCursor: number | null = null;
  /** Generation of the last `init`: prefetches belong to it. */
  let loadGeneration = 0;
  /** The chart bar formed from the update bars revealed so far; `null` when none forms. */
  let forming: KLineData | null = null;
  /** Reveal what closes by this time as soon as the bars are there (`advanceTo`). */
  let pendingEdge: number | null = null;
  let barCallback: ((bar: KLineData) => void) | null = null;
  let disposed = false;

  const inRange = (bar: KLineData) =>
    range === null ||
    (bar.timestamp >= range.start && bar.timestamp < range.end);

  /**
   * The chart bars after the newest complete revealed one, oldest first; with an update
   * interval its first bar may be the one forming.
   */
  const chartSeries = createSeries(
    (time) => replayPlanPageAfter(plan, time, pageSize, range, now()),
    (bars) => replayChartBars(plan, bars)
  );
  /** The update bars after the cursor (an update interval only). */
  const updateSeries =
    updateInterval === null
      ? null
      : createSeries(
          (time) =>
            replayPageAfter(updateInterval, time, pageSize, range, now()),
          (bars) => [...bars]
        );
  const stepSeries = updateSeries ?? chartSeries;

  /** Whether bars older than `bars` may exist. */
  const hasOlder = (bars: readonly KLineData[]) => {
    const first = bars[0];
    return (
      first !== undefined && (range === null || first.timestamp > range.start)
    );
  };

  const chartPage = (
    type: "init" | "forward",
    bars: KLineData[]
  ): KLineData[] =>
    heikinAshi ? heikinAshiPage(type, bars, getDataList()) : bars;

  /** Draws `bar` as the newest chart bar (a bar with the last bar's time replaces it). */
  const push = (callback: (bar: KLineData) => void, bar: KLineData) => {
    callback(heikinAshi ? heikinAshiUpdate(getDataList(), bar) : bar);
  };

  const isDrained = () => stepSeries.exhausted && stepSeries.queue.length === 0;

  const afterFetch = () => {
    if (pendingEdge !== null) {
      drain();
    }
    if (isDrained()) {
      onEnded(generation);
    }
  };

  const prefetch = (series: Series) => {
    if (
      disposed ||
      series.exhausted ||
      series.fetching ||
      series.fetchedUntil === null ||
      series.queue.length > prefetchThreshold
    ) {
      return;
    }
    const params = series.pageAfter(series.fetchedUntil);
    if (params === null) {
      series.exhausted = true;
      afterFetch();
      return;
    }
    const after = series.fetchedUntil;
    const fetchGeneration = loadGeneration;
    series.fetching = true;
    load(params).then(
      (bars) => {
        if (!loads.isCurrent(fetchGeneration)) {
          return;
        }
        series.fetching = false;
        const newer = series
          .convert(bars)
          .filter((bar) => bar.timestamp > after && inRange(bar));
        const newest = newer[newer.length - 1];
        if (newest === undefined) {
          // No bar in the next page: the source ends here (a gap longer than a page ends a
          // market replay as well).
          series.exhausted = true;
        } else {
          series.queue = series.queue.concat(newer);
          series.fetchedUntil = newest.timestamp;
        }
        afterFetch();
        prefetch(series);
      },
      (error) => {
        if (!loads.isCurrent(fetchGeneration)) {
          return;
        }
        // A failed page ends the replay at the bars fetched so far; a reset tries again.
        console.warn("[KLineReplayDataLoader] bars could not be loaded", error);
        series.fetching = false;
        series.exhausted = true;
        afterFetch();
      }
    );
  };

  const prefetchAll = () => {
    prefetch(chartSeries);
    if (updateSeries !== null) {
      prefetch(updateSeries);
    }
  };

  /** "Same as chart": the next chart bar. */
  const stepChartBar = (
    callback: (bar: KLineData) => void
  ): ReplayStepResult => {
    const next = chartSeries.queue[0];
    if (next === undefined) {
      if (chartSeries.exhausted) {
        return "ended";
      }
      prefetch(chartSeries);
      return "waiting";
    }
    chartSeries.queue = chartSeries.queue.slice(1);
    cursor = next.timestamp;
    push(callback, next);
    onAdvanced(generation, cursor, isDrained());
    prefetch(chartSeries);
    return "stepped";
  };

  /** An update interval: the next update bar, into the chart bar it belongs to. */
  const stepUpdateBar = (
    callback: (bar: KLineData) => void,
    updates: Series,
    update: number
  ): ReplayStepResult => {
    for (;;) {
      const next = updates.queue[0];
      if (next === undefined) {
        if (updates.exhausted) {
          return "ended";
        }
        prefetch(updates);
        return "waiting";
      }
      const lastChart = chartSeries.queue[chartSeries.queue.length - 1];
      if (
        !chartSeries.exhausted &&
        (lastChart === undefined || lastChart.timestamp <= next.timestamp)
      ) {
        // The chart bar after this update bar is not fetched yet: its bar is not known.
        prefetch(chartSeries);
        return "waiting";
      }
      updates.queue = updates.queue.slice(1);
      cursor = next.timestamp;
      let index = -1;
      chartSeries.queue.forEach((bar, position) => {
        if (bar.timestamp <= next.timestamp) {
          index = position;
        }
      });
      const owner = chartSeries.queue[index];
      if (owner === undefined) {
        // The source has no chart bar for this update bar.
        continue;
      }
      // Chart bars before it whose remaining update bars are missing are complete.
      chartSeries.queue.slice(0, index).forEach((bar) => push(callback, bar));
      chartSeries.queue = chartSeries.queue.slice(index);
      forming =
        forming !== null && forming.timestamp === owner.timestamp
          ? mergeBar(forming, next)
          : formingBar(owner.timestamp, [next]);
      if (
        replayBarEnd(next.timestamp, update) >=
        replayBarEnd(owner.timestamp, timeframe)
      ) {
        // The chart bar is complete: the source's bar replaces the formed one.
        push(callback, owner);
        chartSeries.queue = chartSeries.queue.slice(1);
        forming = null;
      } else if (forming !== null) {
        push(callback, forming);
      }
      onAdvanced(generation, cursor, isDrained());
      prefetchAll();
      return "stepped";
    }
  };

  const step = (): ReplayStepResult => {
    if (disposed || barCallback === null) {
      return "not_ready";
    }
    return updateSeries === null || updateInterval === null
      ? stepChartBar(barCallback)
      : stepUpdateBar(barCallback, updateSeries, updateInterval);
  };

  /** Reveals the step bars that close by `pendingEdge`, as far as they are fetched. */
  const drain = () => {
    while (pendingEdge !== null) {
      if (disposed || barCallback === null) {
        return;
      }
      const next = stepSeries.queue[0];
      if (next === undefined) {
        if (stepSeries.exhausted) {
          pendingEdge = null;
          return;
        }
        prefetch(stepSeries);
        return;
      }
      if (replayBarEnd(next.timestamp, stepTimeframe) > pendingEdge) {
        pendingEdge = null;
        return;
      }
      const result = step();
      if (result === "ended") {
        pendingEdge = null;
        return;
      }
      if (result !== "stepped") {
        return;
      }
    }
  };

  const loadRevealed = (
    initGeneration: number,
    callback: DataLoaderGetBarsParams["callback"]
  ) => {
    loadGeneration = initGeneration;
    barCallback = null;
    loadedCursor = null;
    forming = null;
    resetSeries(chartSeries);
    if (updateSeries !== null) {
      resetSeries(updateSeries);
    }
    const revealedUntil = cursor;

    const deliver = (revealed: KLineData[], newestStep: number | null) => {
      if (newestStep !== null) {
        cursor = newestStep;
        loadedCursor = newestStep;
      }
      const more: DataLoadMore = {
        forward: hasOlder(revealed),
        backward: false,
      };
      // Klinecharts subscribes (`subscribeBar`) inside the callback.
      callback(chartPage("init", revealed), more);
      prefetchAll();
    };

    /** "Same as chart": the chart bars that open at or before the cursor. */
    const deliverChartBars = (revealed: KLineData[]) => {
      const newest = revealed[revealed.length - 1];
      chartSeries.fetchedUntil = newest?.timestamp ?? revealedUntil;
      deliver(revealed, newest?.timestamp ?? null);
    };

    /**
     * An update interval: the complete chart bars, and the newest one formed from the update
     * bars up to the cursor while it is not complete.
     */
    const deliverUpdateBars = (
      updates: Series,
      update: number,
      revealed: KLineData[]
    ) => {
      updates.fetchedUntil = revealedUntil;
      const newest = revealed[revealed.length - 1];
      if (
        newest === undefined ||
        replayBarEnd(newest.timestamp, timeframe) <=
          replayBarEnd(revealedUntil, update)
      ) {
        chartSeries.fetchedUntil = newest?.timestamp ?? revealedUntil;
        deliver(revealed, null);
        return;
      }
      const complete = revealed.slice(0, -1);
      chartSeries.queue = [newest];
      chartSeries.fetchedUntil = newest.timestamp;
      const params: KLineQueryParams = {
        timeStart: newest.timestamp,
        timeEnd: revealedUntil + 1,
        timeframe: update,
        limit: Math.min(
          SOURCE_BARS_LIMIT,
          sourceBarsPerBucket(timeframe, update) + 1
        ),
      };
      load(params).then(
        (bars) => {
          if (!loads.isCurrent(initGeneration)) {
            return;
          }
          const inside = bars.filter(
            (bar) =>
              bar.timestamp >= newest.timestamp &&
              bar.timestamp <= revealedUntil &&
              inRange(bar)
          );
          forming = formingBar(newest.timestamp, inside);
          deliver(
            forming === null ? complete : [...complete, forming],
            inside[inside.length - 1]?.timestamp ?? null
          );
        },
        (error) => {
          if (loads.isCurrent(initGeneration)) {
            console.warn(
              "[KLineReplayDataLoader] bars could not be loaded",
              error
            );
            deliver(complete, null);
          }
        }
      );
    };

    const params = replayPlanPageBefore(
      plan,
      replayBarEnd(revealedUntil, timeframe),
      pageSize,
      range
    );
    const reveal = (bars: KLineData[]) => {
      if (updateSeries === null || updateInterval === null) {
        deliverChartBars(bars);
        return;
      }
      deliverUpdateBars(updateSeries, updateInterval, bars);
    };
    if (params === null) {
      reveal([]);
      return;
    }
    load(params).then(
      (bars) => {
        if (loads.isCurrent(initGeneration)) {
          reveal(
            replayChartBars(plan, bars).filter(
              (bar) => bar.timestamp <= revealedUntil && inRange(bar)
            )
          );
        }
      },
      (error) => {
        if (loads.isCurrent(initGeneration)) {
          console.warn(
            "[KLineReplayDataLoader] bars could not be loaded",
            error
          );
          reveal([]);
        }
      }
    );
  };

  const loadOlder = (
    loadGenerationOfPage: number,
    timestamp: number | null,
    callback: DataLoaderGetBarsParams["callback"]
  ) => {
    const params =
      timestamp === null
        ? null
        : replayPlanPageBefore(plan, timestamp, pageSize, range);
    if (timestamp === null || params === null) {
      callback([], { forward: false });
      return;
    }
    load(params).then(
      (bars) => {
        if (!loads.isCurrent(loadGenerationOfPage)) {
          return;
        }
        const older = replayChartBars(plan, bars).filter(
          (bar) => bar.timestamp < timestamp && inRange(bar)
        );
        callback(chartPage("forward", older), { forward: hasOlder(older) });
      },
      () => {
        if (loads.isCurrent(loadGenerationOfPage)) {
          callback([], { forward: false });
        }
      }
    );
  };

  const dataLoader: DataLoader = {
    getBars: ({ type, timestamp, callback }) => {
      const loadGenerationOfRequest = loads.begin(type);
      switch (type) {
        case "init":
          loadRevealed(loadGenerationOfRequest, callback);
          return;
        case "forward":
          loadOlder(loadGenerationOfRequest, timestamp, callback);
          return;
        case "backward":
        case "update":
          // Newer bars come only from steps.
          callback([], { backward: false });
          return;
      }
    },
    subscribeBar: ({ callback }) => {
      if (disposed) {
        return;
      }
      barCallback = callback;
      onLoaded(generation, loadedCursor);
      if (isDrained()) {
        onEnded(generation);
      }
      drain();
    },
    unsubscribeBar: () => {
      barCallback = null;
    },
  };

  return {
    dataLoader,
    step,
    advanceTo: (edge) => {
      if (disposed) {
        return;
      }
      pendingEdge = Math.max(pendingEdge ?? Number.NEGATIVE_INFINITY, edge);
      drain();
    },
    dispose: () => {
      disposed = true;
      loads.dispose();
      barCallback = null;
      pendingEdge = null;
      resetSeries(chartSeries);
      if (updateSeries !== null) {
        resetSeries(updateSeries);
      }
    },
  };
}
