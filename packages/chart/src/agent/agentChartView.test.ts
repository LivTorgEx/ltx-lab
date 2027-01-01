import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  ActionCallback,
  ActionType,
  AxisRange,
  BarSpaceLimit,
  KLineData,
} from "klinecharts";

import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import { linearAxisRange } from "../display/priceScale";
import {
  PRICE_AXIS_GAP,
  createPriceScaleAuto,
  endShownPricesOnViewMove,
  gapRates,
  priceAxisRange,
  type PriceAxisSpec,
  type PriceScaleAutoState,
} from "../display/priceScaleRange";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { REPLAY_OFF, type ReplayState } from "../replay/replayState";
import {
  agentBringIntoView,
  agentEndBringIntoView,
  agentReplay,
  type AgentReplaySession,
  type AgentSpanChart,
  type AgentSpanViewContext,
} from "./agentChartView";
import {
  agentLocate,
  agentTargetPlace,
  type AgentLocateContext,
  type AgentShownDrawing,
} from "./agentLocate";
import type { ChartLocateTarget } from "./chartCommandTypes";

const PICKING: ReplayState = {
  status: "picking",
  speed: 1,
  updateInterval: null,
  generation: 0,
};

type Harness = { replay: AgentReplaySession; calls: string[] };

/** A replay session that records the calls the commands make. */
function harness(
  state: ReplayState,
  parts: Partial<AgentReplaySession> = {}
): Harness {
  const calls: string[] = [];
  const record = (name: string) => () => {
    calls.push(name);
  };
  return {
    calls,
    replay: {
      state,
      unavailableReason: null,
      lastSession: null,
      updateIntervals: [60],
      sync: null,
      startAtDate: (time) => calls.push(`date ${time}`),
      startAtFirstDay: record("first_day"),
      startAtRandomBar: record("random_bar"),
      continueLastSession: record("continue"),
      stepForward: record("step"),
      play: record("play"),
      pause: record("pause"),
      setSpeed: (speed) => calls.push(`speed ${speed}`),
      setUpdateInterval: (seconds) => calls.push(`interval ${String(seconds)}`),
      jumpToRealtime: record("realtime"),
      exit: record("exit"),
      ...parts,
    },
  };
}

test("Select date starts the replay at the bar of that time", () => {
  const { replay, calls } = harness(REPLAY_OFF);

  assert.deepEqual(
    agentReplay(replay, { kind: "select_date", time: "2026-03-01T10:00:00Z" }),
    { ok: true, value: {} }
  );
  assert.deepEqual(calls, [`date ${Date.UTC(2026, 2, 1, 10)}`]);
});

test("a chart that cannot replay now starts nothing", () => {
  const { replay, calls } = harness(REPLAY_OFF, {
    unavailableReason: "Not available for this chart type",
  });

  assert.deepEqual(agentReplay(replay, { kind: "random_bar" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(agentReplay(null, { kind: "first_day" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(calls, []);
});

test("Continue needs a last session", () => {
  const { replay, calls } = harness(REPLAY_OFF);

  assert.deepEqual(agentReplay(replay, { kind: "continue" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(calls, []);
});

test("the panel's step and play wait for a running replay", () => {
  const { replay, calls } = harness(PICKING);

  assert.deepEqual(agentReplay(replay, { kind: "step" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(agentReplay(replay, { kind: "play" }), {
    ok: false,
    code: "not_available",
  });
  agentReplay(replay, { kind: "speed", speed: 3 });
  agentReplay(replay, { kind: "exit" });
  assert.deepEqual(calls, ["speed 3", "exit"]);
});

test("the update interval is one the panel offers, or Same as chart", () => {
  const { replay, calls } = harness(PICKING);

  assert.deepEqual(
    agentReplay(replay, { kind: "update_interval", seconds: 7 }),
    { ok: false, code: "not_available" }
  );
  agentReplay(replay, { kind: "update_interval", seconds: 60 });
  agentReplay(replay, { kind: "update_interval", seconds: null });
  assert.deepEqual(calls, ["interval 60", "interval null"]);
});

test("Replay on is offered only in a layout", () => {
  const { replay } = harness(PICKING);

  assert.deepEqual(agentReplay(replay, { kind: "sync", mode: "all_charts" }), {
    ok: false,
    code: "not_available",
  });
});

const HOUR_MS = 3_600_000;
const PANE_WIDTH = 1_000;
const PANE_HEIGHT = 400;
const BAR_COUNT = 300;

/**
 * A chart of hourly bars from 0, each from 99 to 101, whose time scale moves as klinecharts'
 * does: the bar space (within its limits), the stored right offset and how many bars the last
 * bar sits left of the pane's right edge. It starts at real time, 4 bars of 10 px after the
 * last bar. A scroll and a zoom report themselves to the actions subscribed, as klinecharts'.
 */
function spanChart() {
  const state = { barSpace: 10, offsetRight: 40, lastBarRightBars: 4 };
  let limit: BarSpaceLimit = { min: 1, max: 50 };
  const actions = new Map<ActionType, Set<ActionCallback>>();
  const report = (type: ActionType) => {
    actions.get(type)?.forEach((callback) => callback());
  };
  const scrollTo = (lastBarRightBars: number) => {
    const moved = lastBarRightBars !== state.lastBarRightBars;
    state.lastBarRightBars = lastBarRightBars;
    if (moved) {
      report("onScroll");
    }
  };
  const bars: KLineData[] = Array.from({ length: BAR_COUNT }, (_, index) => ({
    timestamp: index * HOUR_MS,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
  }));
  const chart: AgentSpanChart = {
    getBarSpace: () => ({
      bar: state.barSpace,
      halfBar: state.barSpace / 2,
      gapBar: state.barSpace,
      halfGapBar: state.barSpace / 2,
    }),
    setBarSpace: (space) => {
      if (space >= limit.min && space <= limit.max) {
        state.barSpace = space;
      }
    },
    getOffsetRightDistance: () => state.offsetRight,
    setOffsetRightDistance: (distance) => {
      state.offsetRight = distance;
      state.lastBarRightBars = distance / state.barSpace;
    },
    scrollToRealTime: () => {
      scrollTo(state.offsetRight / state.barSpace);
    },
    scrollByDistance: (distance) => {
      scrollTo(state.lastBarRightBars - distance / state.barSpace);
    },
    scrollToDataIndex: (index) => {
      scrollTo(-(BAR_COUNT - 1 - index));
    },
    zoomAtCoordinate: (scale) => {
      state.barSpace *= scale;
      report("onZoom");
    },
    getDataList: () => bars,
    getPeriod: () => ({ type: "hour", span: 1 }),
    getSize: () => ({
      width: PANE_WIDTH,
      height: PANE_HEIGHT,
      left: 0,
      right: 60,
      top: 0,
      bottom: 0,
    }),
    getLayoutOptions: () => ({ barSpaceLimit: { ...limit } }),
    setLayoutOptions: (layout) => {
      limit = { ...limit, ...layout.barSpaceLimit };
    },
    subscribeAction: (type, callback) => {
      const subscribed = actions.get(type) ?? new Set<ActionCallback>();
      subscribed.add(callback);
      actions.set(type, subscribed);
    },
    unsubscribeAction: (type, callback) => {
      if (callback !== undefined) {
        actions.get(type)?.delete(callback);
      }
    },
  };
  return { chart, state, bars };
}

/** The data indexes of the bars in the pane now, `to` exclusive, as klinecharts counts them. */
function visibleOf(state: ReturnType<typeof spanChart>["state"]): {
  from: number;
  to: number;
} {
  const right = BAR_COUNT + state.lastBarRightBars - 0.5;
  return {
    from: Math.max(0, Math.ceil(right - PANE_WIDTH / state.barSpace)),
    to: Math.min(BAR_COUNT, Math.floor(right) + 1),
  };
}

/**
 * The price pane's axis as klinecharts lays it out with the chart's `createRange`: its range of
 * the bars in view, then `priceAxisRange` with the Auto state's kept range and shown prices,
 * then klinecharts' gaps. Returns the prices at its bottom and top edges.
 */
function priceAxisOf(
  chart: ReturnType<typeof spanChart>,
  auto: PriceScaleAutoState,
  withShown = true
): { bottom: number; top: number } {
  const visible = visibleOf(chart.state);
  const shown = chart.bars.slice(visible.from, visible.to);
  const low = shown.length === 0 ? 0 : Math.min(...shown.map((bar) => bar.low));
  const high =
    shown.length === 0 ? 10 : Math.max(...shown.map((bar) => bar.high));
  const spec: PriceAxisSpec = {
    mode: "linear",
    pricePrecision: 2,
    invert: false,
    position: "right",
    lockRatio: null,
    mainSeriesOnly: false,
    chartType: "candles",
    chartStyles: DEFAULT_CHART_TYPE_STYLES,
    fixedRange: () => auto.fixedRange(CANDLE_PANE_ID),
    shownPrices: () => (withShown ? auto.shownPrices() : null),
    tickLabels: () => ({ precision: 2, textSize: 12, format: (text) => text }),
  };
  const data = priceAxisRange(spec, {
    defaultRange: linearAxisRange({ from: low, to: high }),
    bars: chart.bars,
    visible,
    height: PANE_HEIGHT,
    barSpace: chart.state.barSpace,
    gap: PRICE_AXIS_GAP,
  });
  const rates = gapRates(PRICE_AXIS_GAP, PANE_HEIGHT);
  return {
    bottom: data.realFrom - data.realRange * rates.bottom,
    top: data.realTo + data.realRange * rates.top,
  };
}

/** A forecast drawn 11 to 41 bars after the last candle, at the bars' prices. */
const FORECAST: AgentShownDrawing = {
  tool: "path",
  paneId: "candle_pane",
  points: [
    { timestamp: 310 * HOUR_MS, value: 100 },
    { timestamp: 340 * HOUR_MS, value: 100.5 },
  ],
};

/** A bear callout 20 bars after the last candle: its anchor and its label far below the bars. */
const BEAR_CALLOUT: AgentShownDrawing = {
  tool: "callout",
  paneId: "candle_pane",
  points: [
    { timestamp: 319 * HOUR_MS, value: 60 },
    { timestamp: 312 * HOUR_MS, value: 55 },
  ],
};

/** A resistance ray drawn long before the loaded bars, above the bars in view. */
const OLD_RAY: AgentShownDrawing = {
  tool: "horizontalRay",
  paneId: "candle_pane",
  points: [{ timestamp: -2290 * HOUR_MS, value: 140 }],
};

const DRAWINGS = new Map<string, AgentShownDrawing>([
  ["forecast", FORECAST],
  ["bear", BEAR_CALLOUT],
  ["old_ray", OLD_RAY],
]);

type SpanHarness = {
  chart: ReturnType<typeof spanChart>;
  auto: PriceScaleAutoState;
  context: AgentSpanViewContext<AgentSpanChart>;
  state: ReturnType<typeof spanChart>["state"];
  locate: AgentLocateContext;
  /** The prices at the price axis' bottom and top now; without the shown ones: the bars only. */
  priceAxis: (withShown?: boolean) => { bottom: number; top: number };
  /** The y axis fits klinecharts was asked for. */
  fits: AxisRange[];
  /** A Go to still loading that was stopped, the older pages asked for, the forecast reaches. */
  stopped: string[];
  asked: number[];
  reached: number[];
  bring: (target: ChartLocateTarget) => ReturnType<typeof agentBringIntoView>;
};

/**
 * Bring into view on `spanChart`, while a Go to is still loading, with the chart's price-axis
 * Auto: its shown prices end at the chart's scrolls and zooms, as the chart subscribes them.
 * Points are placed where the time scale and the price axis put them now.
 */
function spanHarness(goToAvailable: boolean): SpanHarness {
  const chart = spanChart();
  const { state } = chart;
  const fits: AxisRange[] = [];
  const stopped: string[] = [];
  const asked: number[] = [];
  const reached: number[] = [];
  let auto: PriceScaleAutoState | null = null;
  const priceAxis = (withShown = true) =>
    auto === null ? { bottom: 0, top: 0 } : priceAxisOf(chart, auto, withShown);
  auto = createPriceScaleAuto(
    {
      getYAxes: ({ paneId }) =>
        paneId === CANDLE_PANE_ID
          ? [
              {
                id: "price_axis",
                name: "normal",
                getRange: () => {
                  const { bottom, top } = priceAxis();
                  return linearAxisRange({ from: bottom, to: top });
                },
              },
            ]
          : [],
      overrideYAxis: () => {
        const { bottom, top } = priceAxis();
        fits.push(linearAxisRange({ from: bottom, to: top }));
      },
    },
    { pricePaneId: CANDLE_PANE_ID }
  );
  endShownPricesOnViewMove(chart.chart, auto);
  const locate: AgentLocateContext = {
    paneBox: (paneId) =>
      paneId === CANDLE_PANE_ID
        ? { left: 0, top: 0, width: PANE_WIDTH, height: PANE_HEIGHT }
        : null,
    pixels: (points) => {
      const { bottom, top } = priceAxis();
      return points.map(({ timestamp, value }) => ({
        x:
          PANE_WIDTH -
          (BAR_COUNT + state.lastBarRightBars - timestamp / HOUR_MS - 0.5) *
            state.barSpace,
        y: ((top - value) / (top - bottom)) * PANE_HEIGHT,
      }));
    },
    shownDrawing: (id) => DRAWINGS.get(id) ?? null,
    controlBox: () => ({ left: 0, top: 0, width: 80, height: 24 }),
  };
  const context: AgentSpanViewContext<AgentSpanChart> = {
    chart: chart.chart,
    goToAvailable,
    hasOlderBars: (first) => {
      asked.push(first);
      return Promise.resolve(false);
    },
    reveal: {
      current: () => {
        stopped.push("go to");
      },
    },
    showPrices: auto.showPrices,
  };
  return {
    chart,
    auto,
    context,
    state,
    locate,
    priceAxis,
    fits,
    stopped,
    asked,
    reached,
    bring: (target) =>
      agentBringIntoView(
        context,
        agentTargetPlace(locate, target),
        (_, time) => {
          reached.push(time);
        }
      ),
  };
}

/** Whether every point of `drawing` is inside the pane's drawing area now. */
function allInPane(harness: SpanHarness, drawing: AgentShownDrawing): boolean {
  const pixels = harness.locate.pixels(drawing.points, drawing.paneId) ?? [];
  return (
    pixels.length === drawing.points.length &&
    pixels.every(
      ({ x, y }) => x >= 0 && x <= PANE_WIDTH && y >= 0 && y <= PANE_HEIGHT
    )
  );
}

test("Bring into view refuses a control and a drawing the chart does not draw, and moves nothing", () => {
  const harness = spanHarness(true);
  const before = { ...harness.state };
  const axis = harness.priceAxis();

  assert.deepEqual(harness.bring({ kind: "control", id: "forecast.button" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(harness.bring({ kind: "drawing", id: "hidden" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(harness.state, before);
  assert.deepEqual(harness.priceAxis(), axis);
  assert.deepEqual(harness.stopped, [], "the Go to still loading goes on");
  assert.deepEqual(harness.asked, []);
  assert.deepEqual(harness.reached, []);
});

test("Bring into view moves nothing while Go to is not available", () => {
  const harness = spanHarness(false);
  const before = { ...harness.state };
  const axis = harness.priceAxis();

  assert.deepEqual(harness.bring({ kind: "drawing", id: "bear" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(
    harness.bring({ kind: "point", time: new Date(0).toISOString(), price: 1 }),
    { ok: false, code: "not_available" }
  );
  assert.deepEqual(harness.state, before);
  assert.deepEqual(harness.priceAxis(), axis);
  assert.equal(harness.auto.shownPrices(), null);
  assert.deepEqual(harness.stopped, []);
  assert.deepEqual(harness.reached, []);
});

test("Bring into view shows a drawing after the last candle, with the right offset kept", () => {
  const harness = spanHarness(true);
  const target: ChartLocateTarget = { kind: "drawing", id: "forecast" };
  assert.equal(agentLocate(harness.locate, target), null, "off view at first");

  assert.deepEqual(harness.bring(target), { ok: true, value: {} });

  assert.notEqual(agentLocate(harness.locate, target), null);
  assert.ok(allInPane(harness, FORECAST), "both its ends are in the pane");
  assert.deepEqual(
    harness.stopped,
    ["go to"],
    "it replaces the Go to still loading"
  );
  assert.deepEqual(harness.reached, [340 * HOUR_MS]);
  assert.equal(harness.state.offsetRight, 40);
  // The bars in view show its prices: the price axis fits the bars alone, as before.
  assert.deepEqual(harness.priceAxis(), harness.priceAxis(false));
});

test("Bring into view shows a callout after the last candle whose prices are far below the last bars", () => {
  const harness = spanHarness(true);
  const target: ChartLocateTarget = { kind: "drawing", id: "bear" };
  assert.equal(agentLocate(harness.locate, target), null, "off view at first");

  assert.deepEqual(harness.bring(target), { ok: true, value: {} });

  // Its time is past the last bar, where only the last bars stay in view: the price axis still
  // shows its anchor and its label point, with the bars.
  assert.notEqual(agentLocate(harness.locate, target), null);
  assert.ok(allInPane(harness, BEAR_CALLOUT), "anchor and label in the pane");
  const axis = harness.priceAxis();
  assert.ok(axis.bottom < 55 && axis.top > 101);
  assert.ok(harness.priceAxis(false).bottom > 60, "the bars alone cut it off");
  assert.equal(harness.auto.isAuto(CANDLE_PANE_ID), true, "Auto stays on");
});

test("Bring into view of a ray above the view keeps the time and moves the price axis only", () => {
  const harness = spanHarness(true);
  const target: ChartLocateTarget = { kind: "drawing", id: "old_ray" };
  const before = { ...harness.state };
  assert.equal(agentLocate(harness.locate, target), null, "above the pane");

  assert.deepEqual(harness.bring(target), { ok: true, value: {} });

  // No older bars load and the view keeps its time: the ray crosses the pane from its left edge.
  assert.deepEqual(harness.state, before);
  assert.deepEqual(harness.asked, []);
  assert.deepEqual(harness.stopped, [], "the Go to still loading goes on");
  const box = agentLocate(harness.locate, target);
  assert.ok(box !== null);
  assert.equal(box.left, 0);
  assert.ok(box.top > 0 && box.top < PANE_HEIGHT);
  // A view that did not move is laid out again with the ray's price.
  const fit = harness.fits[harness.fits.length - 1];
  assert.ok(fit !== undefined && fit.to > 140);
});

test("Bring into view of a target that shows leaves the time scale and the price axis as they are", () => {
  const harness = spanHarness(true);
  const before = { ...harness.state };
  const axis = harness.priceAxis();
  const target: ChartLocateTarget = {
    kind: "point",
    time: new Date(280 * HOUR_MS).toISOString(),
    price: 100.5,
  };
  assert.notEqual(agentLocate(harness.locate, target), null);

  assert.deepEqual(harness.bring(target), { ok: true, value: {} });

  assert.deepEqual(harness.state, before);
  assert.deepEqual(harness.priceAxis(), axis);
  assert.deepEqual(harness.fits, [], "the axis is not laid out again");
  assert.equal(harness.auto.shownPrices(), null);
});

test("after Bring into view, the user's next pan or zoom gives the price axis its normal Auto fit back", () => {
  const harness = spanHarness(true);
  const { chart } = harness.chart;
  harness.bring({ kind: "drawing", id: "bear" });
  assert.ok(harness.priceAxis().bottom < 55);

  // The user pans back to the bars: the axis fits the bars in view alone again, with Auto on.
  chart.scrollByDistance(300);
  assert.equal(harness.auto.shownPrices(), null);
  assert.deepEqual(harness.priceAxis(), harness.priceAxis(false));
  assert.ok(harness.priceAxis().bottom > 90);
  assert.equal(harness.auto.isAuto(CANDLE_PANE_ID), true);

  // The same after a wheel zoom at the next stop.
  harness.bring({ kind: "drawing", id: "old_ray" });
  assert.ok(harness.priceAxis().top > 140);
  chart.zoomAtCoordinate(1.05);
  assert.equal(harness.auto.shownPrices(), null);
  assert.ok(harness.priceAxis().top < 110);
});

test("once the stop is done, the price axis fits the bars in view alone again where the view stays", () => {
  const harness = spanHarness(true);
  harness.bring({ kind: "drawing", id: "bear" });
  const moved = { ...harness.state };
  assert.ok(harness.priceAxis().bottom < 55);

  agentEndBringIntoView(harness.context);

  // The tour ended on the callout far below the bars: the view keeps its time, and Auto fits
  // the bars in view without the callout's prices, as before the tour.
  assert.deepEqual(harness.state, moved);
  assert.equal(harness.auto.shownPrices(), null);
  assert.deepEqual(harness.priceAxis(), harness.priceAxis(false));
  assert.ok(harness.priceAxis().bottom > 60);
  assert.equal(harness.auto.isAuto(CANDLE_PANE_ID), true);
  const fits = harness.fits.length;

  // Nothing is shown any more: ending it again lays nothing out.
  agentEndBringIntoView(harness.context);
  assert.equal(harness.fits.length, fits);
});

test("once the stop is done, a price axis whose Auto is off keeps the range the user set", () => {
  const harness = spanHarness(true);
  harness.auto.setAuto(CANDLE_PANE_ID, false);
  const kept = harness.auto.fixedRange(CANDLE_PANE_ID);
  const fits = harness.fits.length;

  agentEndBringIntoView(harness.context);

  assert.deepEqual(harness.auto.fixedRange(CANDLE_PANE_ID), kept);
  assert.equal(harness.auto.isAuto(CANDLE_PANE_ID), false);
  assert.equal(harness.fits.length, fits, "the axis is not laid out again");
});
