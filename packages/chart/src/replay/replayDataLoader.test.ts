import assert from "node:assert/strict";
import { test } from "node:test";
import type { DataLoadMore, KLineData } from "klinecharts";

import { aggregateBars } from "../data/aggregateBars";
import type { KLineQueryParams } from "../data/klineQuery";
import {
  createReplayFeed,
  formingBar,
  replayPageAfter,
  replayPageBefore,
  replayPlanPageAfter,
  replayPlanPageBefore,
  type ReplayBarLoad,
  type ReplayFeed,
  type ReplayFeedOptions,
} from "./replayDataLoader";
import type { ReplayRange, ReplayTarget } from "./replayState";

const HOUR_S = 3_600;
const HOUR_MS = 3_600_000;
const T0 = Date.UTC(2026, 11, 1);
const SYMBOL = {
  ticker: "EXCHANGE#BASE-QUOTE#SWAP",
  pricePrecision: 2,
  volumePrecision: 2,
};
const PERIOD = { type: "hour", span: 1 } as const;

function hourlyBars(count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 + index * HOUR_MS,
    open: 100 + index,
    high: 103 + index,
    low: 99 + index,
    close: 102 + index,
    volume: 10,
  }));
}

const at = (hours: number) => T0 + hours * HOUR_MS;

type Request = {
  params: KLineQueryParams;
  resolve: () => void;
  reject: () => void;
};

/**
 * A bars source over `bars` like the market data API: bars that open in `[timeStart, timeEnd)`
 * (`inclusiveEnd`: `[timeStart, timeEnd]`), the newest `limit` of them. `manual` answers only
 * when the test resolves the request.
 */
function createSource(
  bars: readonly KLineData[],
  { manual = false, inclusiveEnd = false } = {}
) {
  const requests: Request[] = [];
  const select = ({
    timeStart = Number.NEGATIVE_INFINITY,
    timeEnd = Number.POSITIVE_INFINITY,
    limit,
  }: KLineQueryParams) => {
    const inWindow = bars.filter(
      ({ timestamp }) =>
        timestamp >= timeStart &&
        (inclusiveEnd ? timestamp <= timeEnd : timestamp < timeEnd)
    );
    return inWindow.slice(
      Math.max(0, inWindow.length - (limit ?? inWindow.length))
    );
  };
  const load: ReplayBarLoad = (params) =>
    new Promise((resolve, reject) => {
      const request: Request = {
        params,
        resolve: () => resolve(select(params)),
        reject: () => reject(new Error("unavailable")),
      };
      requests.push(request);
      if (!manual) {
        request.resolve();
      }
    });
  return { load, requests };
}

type Report =
  | { type: "loaded"; generation: number; cursor: number | null }
  | { type: "advanced"; generation: number; cursor: number; ended: boolean }
  | { type: "ended"; generation: number };

/** A target; without `updateInterval` it steps by chart bars ("Same as chart"). */
type TargetInput = Omit<ReplayTarget, "updateInterval"> &
  Partial<Pick<ReplayTarget, "updateInterval">>;

/** A feed on a stand-in for the klinecharts store (its `_addData` and subscribe rules). */
function mountFeed(
  options: Omit<Partial<ReplayFeedOptions>, "target"> &
    Pick<ReplayFeedOptions, "load"> & { target: TargetInput }
) {
  const reports: Report[] = [];
  let data: KLineData[] = [];
  let initMore: DataLoadMore | undefined;
  let olderMore: DataLoadMore | undefined;
  const feed: ReplayFeed = createReplayFeed({
    range: null,
    now: () => at(1_000),
    heikinAshi: false,
    getDataList: () => data,
    onLoaded: (generation, cursor) =>
      reports.push({ type: "loaded", generation, cursor }),
    onAdvanced: (generation, cursor, ended) =>
      reports.push({ type: "advanced", generation, cursor, ended }),
    onEnded: (generation) => reports.push({ type: "ended", generation }),
    ...options,
    target: { updateInterval: null, ...options.target },
  });

  const subscribe = () =>
    feed.dataLoader.subscribeBar?.({
      symbol: SYMBOL,
      period: PERIOD,
      callback: (bar) => {
        const last = data[data.length - 1];
        if (last === undefined || bar.timestamp > last.timestamp) {
          data = [...data, bar];
        } else if (bar.timestamp === last.timestamp) {
          data = [...data.slice(0, -1), bar];
        }
      },
    });

  return {
    feed,
    reports,
    data: () => data,
    times: () => data.map(({ timestamp }) => timestamp),
    initMore: () => initMore,
    olderMore: () => olderMore,
    /** A chart reset: unsubscribe, load `init`, subscribe after its callback. */
    reset: () => {
      feed.dataLoader.unsubscribeBar?.({ symbol: SYMBOL, period: PERIOD });
      void feed.dataLoader.getBars({
        type: "init",
        timestamp: null,
        symbol: SYMBOL,
        period: PERIOD,
        callback: (bars, more) => {
          data = bars;
          initMore = more;
          subscribe();
        },
      });
    },
    /** The chart scrolled to its first bar. */
    loadOlder: () => {
      void feed.dataLoader.getBars({
        type: "forward",
        timestamp: data[0]?.timestamp ?? null,
        symbol: SYMBOL,
        period: PERIOD,
        callback: (bars, more) => {
          data = [...bars, ...data];
          olderMore = more;
        },
      });
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("init shows the bars up to the cursor and none after it, even when the source sends more", async () => {
  const source = createSource(hourlyBars(40), { inclusiveEnd: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  await settle();

  assert.equal(chart.times().length, 11);
  assert.equal(chart.times()[chart.times().length - 1], at(10));
  assert.deepEqual(chart.initMore(), { forward: true, backward: false });
  assert.deepEqual(chart.reports, [
    { type: "loaded", generation: 1, cursor: at(10) },
  ]);
});

test("a cursor between bar opens reveals the newest bar that opened at or before it", async () => {
  const source = createSource(hourlyBars(40));
  const chart = mountFeed({
    target: { generation: 3, timeframe: HOUR_S, cursor: at(10) + 30 * 60_000 },
    load: source.load,
  });
  chart.reset();
  await settle();

  assert.equal(chart.times()[chart.times().length - 1], at(10));
  assert.deepEqual(chart.reports, [
    { type: "loaded", generation: 3, cursor: at(10) },
  ]);
});

test("steps are refused until the chart has loaded the revealed bars", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  assert.equal(chart.feed.step(), "not_ready");
  chart.reset();
  assert.equal(chart.feed.step(), "not_ready", "the init load is in flight");

  source.requests[0]?.resolve();
  await settle();
  assert.equal(chart.feed.step(), "waiting", "the next page is in flight");
  assert.deepEqual(chart.times().slice(-1), [at(10)]);
});

test("each step reveals exactly the next bar", async () => {
  const source = createSource(hourlyBars(40));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  await settle();

  for (const hours of [11, 12, 13]) {
    assert.equal(chart.feed.step(), "stepped");
    assert.equal(chart.times()[chart.times().length - 1], at(hours));
  }
  assert.deepEqual(
    chart.times(),
    Array.from({ length: 14 }, (_, hours) => at(hours))
  );
  assert.deepEqual(chart.reports.slice(1), [
    { type: "advanced", generation: 1, cursor: at(11), ended: false },
    { type: "advanced", generation: 1, cursor: at(12), ended: false },
    { type: "advanced", generation: 1, cursor: at(13), ended: false },
  ]);
});

test("the bars after the cursor are prefetched page by page while few are left", async () => {
  const source = createSource(hourlyBars(40));
  const pageSize = 5;
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
    pageSize,
    prefetchThreshold: 2,
  });
  chart.reset();
  await settle();

  const windows = () =>
    source.requests.map(({ params }) => [params.timeStart, params.timeEnd]);
  // The revealed page, then one page after the cursor (bars 11–14): more than 2 left.
  assert.deepEqual(windows(), [
    [at(6), at(11)],
    [at(10) + 1, at(15)],
  ]);

  assert.equal(chart.feed.step(), "stepped");
  await settle();
  assert.equal(source.requests.length, 2, "3 bars left: no fetch");

  assert.equal(chart.feed.step(), "stepped");
  await settle();
  assert.deepEqual(
    windows()[2],
    [at(14) + 1, at(19)],
    "2 bars left: next page"
  );

  for (const request of source.requests) {
    const { timeStart = 0, timeEnd = 0, limit } = request.params;
    assert.equal(limit, pageSize);
    assert.ok(
      timeEnd - timeStart <= pageSize * HOUR_MS,
      "a window never holds more bars than one page"
    );
  }
  for (let step = 0; step < 6; step += 1) {
    assert.equal(chart.feed.step(), "stepped");
    await settle();
  }
  assert.deepEqual(
    chart.times().slice(-9),
    Array.from({ length: 9 }, (_, index) => at(10 + index))
  );
});

test("a chart reset drops every load of the previous init", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  source.requests[0]?.resolve();
  await settle();
  // The init landed; its page after the cursor is in flight.
  assert.equal(source.requests.length, 2);

  chart.loadOlder();
  chart.reset();
  assert.equal(source.requests.length, 4);
  const [, stalePage, staleOlder, newInit] = source.requests;
  stalePage?.resolve();
  staleOlder?.resolve();
  await settle();
  assert.equal(chart.olderMore(), undefined, "the older page of the old init");
  assert.equal(chart.feed.step(), "not_ready");

  newInit?.resolve();
  await settle();
  assert.equal(source.requests.length, 5, "the new init fetches its own page");
  assert.equal(
    chart.feed.step(),
    "waiting",
    "the old page never filled the buffer"
  );
  source.requests[4]?.resolve();
  await settle();
  assert.equal(chart.feed.step(), "stepped");
  assert.deepEqual(chart.times().slice(-2), [at(10), at(11)]);
  assert.deepEqual(
    chart.reports.filter(({ type }) => type === "loaded"),
    [
      { type: "loaded", generation: 1, cursor: at(10) },
      { type: "loaded", generation: 1, cursor: at(10) },
    ]
  );
});

test("an init answered after a newer init never reaches the chart", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  chart.reset();
  const [first, second] = source.requests;
  first?.resolve();
  await settle();
  assert.deepEqual(chart.times(), []);
  assert.deepEqual(chart.reports, []);

  second?.resolve();
  await settle();
  assert.equal(chart.times().length, 11);
  assert.equal(chart.reports.length, 1);
});

test("a disposed feed delivers nothing", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  chart.feed.dispose();
  source.requests[0]?.resolve();
  await settle();

  assert.deepEqual(chart.times(), []);
  assert.deepEqual(chart.reports, []);
  assert.equal(chart.feed.step(), "not_ready");
});

test("a bounded source reveals nothing outside its range and ends at its last bar", async () => {
  const range: ReplayRange = { start: at(2), end: at(8) };
  const source = createSource(hourlyBars(40), { inclusiveEnd: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(5) },
    load: source.load,
    range,
  });
  chart.reset();
  await settle();

  assert.deepEqual(chart.times(), [at(2), at(3), at(4), at(5)]);
  assert.deepEqual(chart.initMore(), { forward: false, backward: false });

  assert.equal(chart.feed.step(), "stepped");
  assert.equal(chart.feed.step(), "stepped");
  assert.equal(chart.feed.step(), "ended");
  assert.deepEqual(chart.times().slice(-2), [at(6), at(7)]);
  assert.deepEqual(chart.reports.slice(-2), [
    { type: "advanced", generation: 1, cursor: at(6), ended: false },
    { type: "advanced", generation: 1, cursor: at(7), ended: true },
  ]);
  for (const { params } of source.requests) {
    assert.ok((params.timeStart ?? 0) >= range.start);
    assert.ok((params.timeEnd ?? 0) <= range.end);
  }
});

test("a market replay ends with the newest bar", async () => {
  // The bar opening at 12:00 is still forming.
  const source = createSource(hourlyBars(13));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
    now: () => at(12) + 20 * 60_000,
  });
  chart.reset();
  await settle();

  assert.equal(chart.feed.step(), "stepped");
  assert.equal(chart.feed.step(), "stepped");
  assert.deepEqual(chart.reports.slice(-1), [
    { type: "advanced", generation: 1, cursor: at(12), ended: true },
  ]);
  assert.equal(chart.feed.step(), "ended");
});

test("an empty source after the cursor ends the replay at once", async () => {
  const source = createSource(hourlyBars(11));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  await settle();

  assert.deepEqual(chart.reports, [
    { type: "loaded", generation: 1, cursor: at(10) },
    { type: "ended", generation: 1 },
  ]);
  assert.equal(chart.feed.step(), "ended");
});

test("a failed page ends the replay at the bars fetched so far", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const warn = console.warn;
  console.warn = () => {};
  try {
    const chart = mountFeed({
      target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
      load: source.load,
    });
    chart.reset();
    source.requests[0]?.resolve();
    await settle();
    source.requests[1]?.reject();
    await settle();

    assert.deepEqual(chart.reports.slice(-1), [
      { type: "ended", generation: 1 },
    ]);
    assert.equal(chart.feed.step(), "ended");
  } finally {
    console.warn = warn;
  }
});

test("the chart never gets newer bars from a load", async () => {
  const source = createSource(hourlyBars(40));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  await settle();

  let delivered: { bars: KLineData[]; more: DataLoadMore | undefined } | null =
    null;
  void chart.feed.dataLoader.getBars({
    type: "backward",
    timestamp: at(10),
    symbol: SYMBOL,
    period: PERIOD,
    callback: (bars, more) => {
      delivered = { bars, more };
    },
  });
  assert.deepEqual(delivered, { bars: [], more: { backward: false } });
});

test("older bars load page by page before the first bar", async () => {
  const source = createSource(hourlyBars(40));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(25) },
    load: source.load,
    pageSize: 10,
  });
  chart.reset();
  await settle();
  assert.equal(chart.times()[0], at(16));

  chart.loadOlder();
  await settle();
  assert.equal(chart.times()[0], at(6));
  assert.equal(chart.times().length, 20);
  assert.deepEqual(chart.olderMore(), { forward: true });

  chart.loadOlder();
  await settle();
  assert.equal(chart.times()[0], at(0));
  chart.loadOlder();
  await settle();
  assert.deepEqual(chart.olderMore(), { forward: false });
  assert.equal(chart.times()[0], at(0));
});

test("Heikin Ashi bars continue the chart's chain and keep the real prices", async () => {
  const source = createSource(hourlyBars(40));
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
    heikinAshi: true,
  });
  chart.reset();
  await settle();
  const before = chart.data()[chart.data().length - 1];
  assert.equal(chart.feed.step(), "stepped");
  const revealed = chart.data()[chart.data().length - 1];

  assert.ok(before !== undefined && revealed !== undefined);
  // The real bar at 11:00: open 111, high 114, low 110, close 113.
  assert.equal(revealed.rawClose, 113);
  assert.equal(revealed.close, (111 + 114 + 110 + 113) / 4);
  assert.equal(revealed.open, (before.open + before.close) / 2);
});

test("request windows: one page before a time, one page after it, inside the source", () => {
  assert.deepEqual(replayPageBefore(HOUR_S, at(30), 10, null), {
    timeStart: at(20),
    timeEnd: at(30),
    timeframe: HOUR_S,
    limit: 10,
  });
  assert.deepEqual(
    replayPageBefore(HOUR_S, at(30), 10, { start: at(25), end: at(40) }),
    { timeStart: at(25), timeEnd: at(30), timeframe: HOUR_S, limit: 10 }
  );
  assert.equal(
    replayPageBefore(HOUR_S, at(25), 10, { start: at(25), end: at(40) }),
    null
  );

  assert.deepEqual(replayPageAfter(HOUR_S, at(30), 10, null, at(31)), {
    timeStart: at(30) + 1,
    timeEnd: at(40),
    timeframe: HOUR_S,
    limit: 10,
  });
  assert.equal(
    replayPageAfter(HOUR_S, at(30), 10, null, at(30)),
    null,
    "no bar opens after now"
  );
  assert.deepEqual(
    replayPageAfter(HOUR_S, at(30), 10, { start: at(0), end: at(35) }, at(99)),
    { timeStart: at(30) + 1, timeEnd: at(35), timeframe: HOUR_S, limit: 10 }
  );
  assert.equal(
    replayPageAfter(HOUR_S, at(35), 10, { start: at(0), end: at(35) }, at(99)),
    null,
    "the end of the range"
  );
});

const QUARTER_S = 900;
const QUARTER_MS = 900_000;

/** Bars of 15 minutes: four per hour, each with its own prices; no turnover. */
function quarterBars(count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 + index * QUARTER_MS,
    open: 100 + index,
    high: 102 + index + (index % 4 === 1 ? 5 : 0),
    low: 99 + index - (index % 4 === 2 ? 3 : 0),
    close: 101 + index,
    volume: 1,
    buy: 1,
    sell: 0,
  }));
}

/** The source's hourly bars of `quarters`, marked with a turnover the formed bars lack. */
function hourlyOf(quarters: readonly KLineData[]): KLineData[] {
  return aggregateBars(quarters, HOUR_S).map((bar) => ({
    ...bar,
    turnover: 1,
  }));
}

/** A source with bars per timeframe, like the market data API. */
function createTimeframeSource(byTimeframe: ReadonlyMap<number, KLineData[]>) {
  const requests: KLineQueryParams[] = [];
  const load: ReplayBarLoad = (params) => {
    requests.push(params);
    const {
      timeStart = Number.NEGATIVE_INFINITY,
      timeEnd = Number.POSITIVE_INFINITY,
      limit,
      timeframe,
    } = params;
    const inWindow = (byTimeframe.get(timeframe) ?? []).filter(
      ({ timestamp }) => timestamp >= timeStart && timestamp < timeEnd
    );
    return Promise.resolve(
      inWindow.slice(Math.max(0, inWindow.length - (limit ?? inWindow.length)))
    );
  };
  return { load, requests };
}

test("an update interval forms the chart bar from its bars; the source's bar replaces it when it completes", async () => {
  const quarters = quarterBars(160);
  const hours = hourlyOf(quarters);
  const source = createTimeframeSource(
    new Map([
      [HOUR_S, hours],
      [QUARTER_S, quarters],
    ])
  );
  const chart = mountFeed({
    target: {
      generation: 1,
      timeframe: HOUR_S,
      cursor: at(10) + QUARTER_MS,
      updateInterval: QUARTER_S,
    },
    load: source.load,
  });
  chart.reset();
  await settle();

  // The complete hours, then the 10:00 bar formed from 10:00 and 10:15 only.
  assert.deepEqual(
    chart.times(),
    Array.from({ length: 11 }, (_, hour) => at(hour))
  );
  assert.deepEqual(chart.data().slice(0, 10), hours.slice(0, 10));
  assert.deepEqual(
    chart.data()[10],
    formingBar(at(10), quarters.slice(40, 42))
  );
  assert.equal(chart.data()[10]?.high, 102 + 41 + 5, "the highest of the two");
  assert.equal(chart.data()[10]?.close, 101 + 41, "the close of 10:15");
  assert.equal(chart.data()[10]?.volume, 2);
  assert.deepEqual(chart.reports, [
    { type: "loaded", generation: 1, cursor: at(10) + QUARTER_MS },
  ]);

  // 10:30 joins the forming bar, which keeps the chart bar's time.
  assert.equal(chart.feed.step(), "stepped");
  assert.equal(chart.times().length, 11);
  assert.deepEqual(
    chart.data()[10],
    formingBar(at(10), quarters.slice(40, 43))
  );
  assert.equal(chart.data()[10]?.low, 99 + 42 - 3);

  // 10:45 completes the hour: the source's 10:00 bar replaces the formed one.
  assert.equal(chart.feed.step(), "stepped");
  assert.deepEqual(chart.data()[10], hours[10]);
  assert.equal(chart.data()[10]?.turnover, 1);

  // 11:00 starts the next chart bar.
  assert.equal(chart.feed.step(), "stepped");
  assert.equal(chart.times().length, 12);
  assert.deepEqual(
    chart.data()[11],
    formingBar(at(11), quarters.slice(44, 45))
  );
  assert.deepEqual(chart.reports.slice(1), [
    {
      type: "advanced",
      generation: 1,
      cursor: at(10) + 2 * QUARTER_MS,
      ended: false,
    },
    {
      type: "advanced",
      generation: 1,
      cursor: at(10) + 3 * QUARTER_MS,
      ended: false,
    },
    { type: "advanced", generation: 1, cursor: at(11), ended: false },
  ]);
});

test("an update-interval replay at a chart bar's close shows the complete source bar", async () => {
  const quarters = quarterBars(160);
  const hours = hourlyOf(quarters);
  const source = createTimeframeSource(
    new Map([
      [HOUR_S, hours],
      [QUARTER_S, quarters],
    ])
  );
  const chart = mountFeed({
    target: {
      generation: 1,
      timeframe: HOUR_S,
      cursor: at(10) + 3 * QUARTER_MS,
      updateInterval: QUARTER_S,
    },
    load: source.load,
  });
  chart.reset();
  await settle();

  assert.deepEqual(chart.data(), hours.slice(0, 11));
  assert.equal(
    source.requests.filter(
      (params) => params.timeframe === QUARTER_S && params.timeStart === at(10)
    ).length,
    0,
    "no update bars are needed for a complete chart bar"
  );
});

test("a chart interval the source lacks is built from a lower one with aggregateBars", async () => {
  const hourly = hourlyBars(40);
  const source = createTimeframeSource(new Map([[HOUR_S, hourly]]));
  const plan = {
    kind: "aggregate",
    timeframe: 4 * HOUR_S,
    source: HOUR_S,
  } as const;
  const chart = mountFeed({
    target: { generation: 1, timeframe: 4 * HOUR_S, cursor: at(8) },
    load: source.load,
    plan,
  });
  chart.reset();
  await settle();

  assert.deepEqual(
    chart.data(),
    aggregateBars(hourly.slice(0, 12), 4 * HOUR_S)
  );
  assert.deepEqual(chart.times(), [at(0), at(4), at(8)]);
  assert.equal(chart.data()[2]?.volume, 40);
  assert.ok(
    source.requests.every((params) => params.timeframe === HOUR_S),
    "only the source's own interval is requested"
  );

  assert.equal(chart.feed.step(), "stepped");
  assert.deepEqual(
    chart.data()[3],
    aggregateBars(hourly.slice(12, 16), 4 * HOUR_S)[0]
  );

  // The request windows hold whole 4h buckets of 1h bars.
  assert.deepEqual(replayPlanPageBefore(plan, at(12), 2, null), {
    timeStart: at(4),
    timeEnd: at(12) - 1,
    timeframe: HOUR_S,
    limit: 8,
  });
  assert.deepEqual(replayPlanPageAfter(plan, at(8), 2, null, at(100)), {
    timeStart: at(12),
    timeEnd: at(20) - 1,
    timeframe: HOUR_S,
    limit: 8,
  });
  assert.equal(
    replayPlanPageAfter(plan, at(8), 2, { start: at(0), end: at(12) }, at(100)),
    null,
    "nothing after the end of a bounded source"
  );
});

test("advanceTo reveals every step bar that closed by the edge, also when its page arrives later", async () => {
  const source = createSource(hourlyBars(40), { manual: true });
  const chart = mountFeed({
    target: { generation: 1, timeframe: HOUR_S, cursor: at(10) },
    load: source.load,
  });
  chart.reset();
  source.requests[0]?.resolve();
  await settle();

  chart.feed.advanceTo(at(13));
  assert.equal(
    chart.times()[chart.times().length - 1],
    at(10),
    "the page is in flight"
  );

  source.requests[1]?.resolve();
  await settle();
  assert.equal(chart.times()[chart.times().length - 1], at(12));
  assert.deepEqual(chart.reports.slice(1), [
    { type: "advanced", generation: 1, cursor: at(11), ended: false },
    { type: "advanced", generation: 1, cursor: at(12), ended: false },
  ]);

  // An older edge reveals nothing more.
  chart.feed.advanceTo(at(12));
  assert.equal(chart.times()[chart.times().length - 1], at(12));
});
