import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  ActionCallback,
  ActionType,
  BarSpaceLimit,
  Bounding,
  KLineData,
  Period,
} from "klinecharts";

import {
  BUTTON_SCROLL_BARS,
  DEFAULT_BAR_SPACE,
  DEFAULT_MAX_BAR_SPACE,
  centerOnBar,
  fitBars,
  fitTimeSpan,
  lastBarOutOfView,
  mainPaneWidth,
  maxBarSpace,
  navigationButtonsShown,
  resetChartView,
  resetTimeScale,
  revealTime,
  scrollBars,
  scrollByWheel,
  scrollToFirstBar,
  scrollToNewestBar,
  sessionBreakTimes,
  setMaxBarSpace,
  showGoToDate,
  type RevealOutcome,
} from "./timeScaleActions";

const HOUR_MS = 3_600_000;
const PANE_WIDTH = 1_000;

function bar(timestamp: number): KLineData {
  return { timestamp, open: 1, high: 1, low: 1, close: 1 };
}

function hourlyBars(start: number, count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) =>
    bar(start + index * HOUR_MS)
  );
}

/**
 * A chart that keeps its time scale as klinecharts does: the bar space (within its limits),
 * the right offset that "real time" restores, and how many bars the last bar sits left of the
 * right edge (negative: scrolled back past it). A scroll to a bar and a new older page report
 * the range to the listeners first and only then build the bars klinecharts draws (`drawn`),
 * from the range it had before the listeners ran, as klinecharts' `_adjustVisibleRange` does.
 */
function timeScaleChart(bars: KLineData[]) {
  const state = {
    barSpace: 4,
    offsetRight: 30,
    lastBarRightBars: -50,
    limit: { min: 1, max: 50 },
    dataList: bars,
    /** The data indexes of the bars klinecharts draws (`to` exclusive). */
    drawn: { from: 0, to: 0 },
  };
  const listeners = new Set<ActionCallback>();
  /** The data indexes in view (`to` exclusive), as klinecharts counts them. */
  const visibleRange = () => {
    const count = state.dataList.length;
    const to = Math.min(
      count,
      Math.round(state.lastBarRightBars + count + 0.5)
    );
    const from = Math.max(0, Math.round(to - PANE_WIDTH / state.barSpace) - 1);
    return { from, to };
  };
  const adjustVisibleRange = () => {
    const range = visibleRange();
    listeners.forEach((listener) => listener());
    state.drawn = range;
  };
  const size: Bounding = {
    width: PANE_WIDTH,
    height: 400,
    left: 0,
    right: 60,
    top: 0,
    bottom: 0,
  };
  const chart = {
    state,
    getBarSpace: () => ({
      bar: state.barSpace,
      halfBar: state.barSpace / 2,
      gapBar: state.barSpace,
      halfGapBar: state.barSpace / 2,
    }),
    setBarSpace: (space: number) => {
      if (space >= state.limit.min && space <= state.limit.max) {
        state.barSpace = space;
      }
    },
    getOffsetRightDistance: () => state.offsetRight,
    setOffsetRightDistance: (distance: number) => {
      state.offsetRight = distance;
      state.lastBarRightBars = distance / state.barSpace;
    },
    scrollToRealTime: () => {
      state.lastBarRightBars = state.offsetRight / state.barSpace;
    },
    scrollByDistance: (distance: number) => {
      state.lastBarRightBars -= distance / state.barSpace;
    },
    scrollToDataIndex: (index: number) => {
      state.lastBarRightBars = -(state.dataList.length - 1 - index);
      adjustVisibleRange();
    },
    zoomAtCoordinate: () => undefined,
    getDataList: () => state.dataList,
    getPeriod: (): Period => ({ type: "hour", span: 1 }),
    getSize: () => size,
    getLayoutOptions: () => ({ barSpaceLimit: { ...state.limit } }),
    setLayoutOptions: (layout: { barSpaceLimit: Partial<BarSpaceLimit> }) => {
      state.limit = { ...state.limit, ...layout.barSpaceLimit };
    },
    subscribeAction: (_type: ActionType, callback: ActionCallback) => {
      listeners.add(callback);
    },
    unsubscribeAction: (_type: ActionType, callback?: ActionCallback) => {
      if (callback !== undefined) {
        listeners.delete(callback);
      }
    },
    /** klinecharts adds an older page and redraws. */
    prepend: (page: KLineData[]) => {
      state.dataList = [...page, ...state.dataList];
      adjustVisibleRange();
    },
    visibleRange,
  };
  return chart;
}

test("Reset time scale restores the default bar space, the right margin and the last bar", () => {
  const chart = timeScaleChart(hourlyBars(0, 300));

  resetTimeScale(chart, 8);

  assert.equal(chart.state.barSpace, DEFAULT_BAR_SPACE);
  assert.equal(chart.state.offsetRight, 8 * DEFAULT_BAR_SPACE);
  assert.equal(chart.state.lastBarRightBars, 8);
});

test("the most recent bar is the last real one: forecast candles after it show to its right", () => {
  const forecast = hourlyBars(300 * HOUR_MS, 6).map((candle): KLineData => ({
    ...candle,
    forecast: true,
  }));
  const chart = timeScaleChart([...hourlyBars(0, 300), ...forecast]);
  const offsetBars = chart.state.offsetRight / chart.state.barSpace;

  scrollToNewestBar(chart);
  // The last real bar sits where the right offset puts the newest bar; the forecast end is
  // six bars further right.
  assert.equal(chart.state.lastBarRightBars + forecast.length, offsetBars);

  resetTimeScale(chart, 8);
  assert.equal(chart.state.lastBarRightBars + forecast.length, 8);

  const real = timeScaleChart(hourlyBars(0, 300));
  scrollToNewestBar(real);
  assert.equal(
    real.state.lastBarRightBars,
    offsetBars,
    "without a forecast: real time"
  );
});

test("the most recent bar stays the last real one when the scroll to the data's end adds forecast candles", () => {
  const forecast = (start: number, count: number) =>
    hourlyBars(start * HOUR_MS, count).map((candle): KLineData => ({
      ...candle,
      forecast: true,
    }));
  const chart = timeScaleChart([...hourlyBars(0, 300), ...forecast(300, 6)]);
  const offsetBars = chart.state.offsetRight / chart.state.barSpace;
  const page = forecast(306, 40);
  // The chart data takes the forecast page by page: once its end is in view, the next page is
  // appended and the view stays on the bars it had, as klinecharts adds a newer page.
  const paged = {
    ...chart,
    scrollToRealTime: () => {
      chart.scrollToRealTime();
      chart.state.dataList = [...chart.state.dataList, ...page];
      chart.state.lastBarRightBars -= page.length;
    },
  };

  scrollToNewestBar(paged);

  const lastReal = 299;
  assert.equal(
    chart.state.lastBarRightBars + (chart.state.dataList.length - 1 - lastReal),
    offsetBars,
    "the last real bar sits where the right offset puts the newest bar"
  );
});

test("Reset chart view (#37) restores the bar space and right offset after a range fit, and the price scale", () => {
  const chart = timeScaleChart(hourlyBars(0, 3_000));
  fitBars(chart, 0, 2_999);
  assert.ok(chart.state.barSpace < 1);
  let priceScaleResets = 0;

  resetChartView(chart, 5, () => {
    priceScaleResets += 1;
  });

  assert.equal(chart.state.barSpace, DEFAULT_BAR_SPACE);
  assert.equal(chart.state.limit.min, 1);
  assert.equal(chart.state.offsetRight, 5 * DEFAULT_BAR_SPACE);
  assert.equal(chart.state.lastBarRightBars, 5);
  assert.equal(priceScaleResets, 1);
});

test("Scroll left moves the view back by the button's distance; Scroll right forward", () => {
  const chart = timeScaleChart(hourlyBars(0, 300));
  const start = chart.state.lastBarRightBars;

  scrollBars(chart, BUTTON_SCROLL_BARS);
  assert.equal(chart.state.lastBarRightBars, start - BUTTON_SCROLL_BARS);

  scrollBars(chart, -BUTTON_SCROLL_BARS);
  scrollBars(chart, -1);
  assert.equal(chart.state.lastBarRightBars, start + 1);
});

test("Shift+Scroll moves the chart whether the wheel comes vertical or turned horizontal", () => {
  const chart = timeScaleChart(hourlyBars(0, 300));
  const start = chart.state.lastBarRightBars;
  const pixel = 0;
  const line = 1;
  const page = 2;

  // Wheel down, sent unchanged: 40 px = 10 bars later.
  scrollByWheel(chart, { deltaX: 0, deltaY: 40, deltaMode: pixel });
  assert.equal(chart.state.lastBarRightBars, start + 10);

  // Wheel down, turned horizontal by the browser: the same 10 bars.
  scrollByWheel(chart, { deltaX: 40, deltaY: 0, deltaMode: pixel });
  assert.equal(chart.state.lastBarRightBars, start + 20);

  // Wheel up, turned horizontal: back 10 bars.
  scrollByWheel(chart, { deltaX: -40, deltaY: 0, deltaMode: pixel });
  assert.equal(chart.state.lastBarRightBars, start + 10);

  // Three lines turned horizontal: 3 * 32 px = 24 bars later.
  scrollByWheel(chart, { deltaX: 3, deltaY: 0, deltaMode: line });
  assert.equal(chart.state.lastBarRightBars, start + 34);

  // One page back: the price pane's width, 250 bars earlier.
  scrollByWheel(chart, { deltaX: 0, deltaY: -1, deltaMode: page });
  assert.equal(chart.state.lastBarRightBars, start + 34 - PANE_WIDTH / 4);

  // A sideways swipe with a little vertical drift follows the larger axis.
  scrollByWheel(chart, { deltaX: 20, deltaY: 2, deltaMode: pixel });
  assert.equal(chart.state.lastBarRightBars, start + 39 - PANE_WIDTH / 4);

  // No wheel distance: the chart stays.
  scrollByWheel(chart, { deltaX: 0, deltaY: 0, deltaMode: pixel });
  assert.equal(chart.state.lastBarRightBars, start + 39 - PANE_WIDTH / 4);
});

test("the navigation buttons follow canvas.navigationButtons", () => {
  assert.equal(navigationButtonsShown("always", null, false), true);
  assert.equal(navigationButtonsShown("hidden", "candle_pane", true), false);
  assert.equal(navigationButtonsShown("hover", "candle_pane", false), true);
  assert.equal(navigationButtonsShown("hover", null, true), true);
  assert.equal(navigationButtonsShown("hover", "pane_volume", false), false);
  assert.equal(navigationButtonsShown("hover", null, false), false);
});

test("Scroll to real time shows once the last bar is out of view", () => {
  assert.equal(lastBarOutOfView({ realTo: 308 }, 300), false);
  assert.equal(lastBarOutOfView({ realTo: 300 }, 300), false);
  assert.equal(lastBarOutOfView({ realTo: 260 }, 300), true);
  assert.equal(lastBarOutOfView({ realTo: 0 }, 0), false);
});

test("a range wider than one bar per pixel fits by lowering the smallest bar space", () => {
  const chart = timeScaleChart(hourlyBars(0, 1_440));
  chart.state.offsetRight = 80;

  fitBars(chart, 0, 1_439);

  const expected = (PANE_WIDTH - 80) / 1_440;
  assert.equal(chart.state.barSpace, expected);
  assert.equal(chart.state.limit.min, expected);
  assert.equal(chart.state.lastBarRightBars, 80 / expected);
});

test("a range that ends before the last bar puts its last bar at the right edge", () => {
  const chart = timeScaleChart(hourlyBars(0, 500));

  fitBars(chart, 100, 199);

  assert.equal(chart.state.barSpace, 10);
  assert.equal(chart.state.lastBarRightBars, -300);
});

/** The x of the bar at data index `index` in the price pane (past the data: a bar after the last one), as klinecharts places it. */
function barX(chart: ReturnType<typeof timeScaleChart>, index: number): number {
  const { dataList, lastBarRightBars, barSpace } = chart.state;
  return (
    PANE_WIDTH - (dataList.length + lastBarRightBars - index - 0.5) * barSpace
  );
}

test("a time span that ends after the last bar shows both its ends, past the last bar, and keeps the right offset", () => {
  const chart = timeScaleChart(hourlyBars(0, 300));
  const offset = chart.state.offsetRight;
  const inPane = (index: number) => {
    const x = barX(chart, index);
    return x >= 0 && x <= PANE_WIDTH;
  };
  // Scrolled back: a forecast from bar 280 to 40 bars after the last bar (299) is out of view.
  assert.equal(inPane(339), false);

  fitTimeSpan(chart, 280 * HOUR_MS, 339 * HOUR_MS);

  assert.equal(inPane(280), true);
  assert.equal(inPane(339), true);
  assert.equal(chart.state.offsetRight, offset);

  // A callout after the data alone shows beside the last two bars, which klinecharts keeps in
  // the pane at its right scroll limit.
  fitTimeSpan(chart, 330 * HOUR_MS, 330 * HOUR_MS);

  assert.equal(inPane(330), true);
  assert.equal(inPane(298), true);
  assert.equal(chart.state.offsetRight, offset);
});

test("a time span inside the data fits its bars as fitBars does", () => {
  const spanned = timeScaleChart(hourlyBars(0, 500));
  const fitted = timeScaleChart(hourlyBars(0, 500));

  fitTimeSpan(spanned, 100 * HOUR_MS, 199 * HOUR_MS);
  fitBars(fitted, 100, 199);
  assert.deepEqual(spanned.state, fitted.state);

  // Up to the last bar: the Canvas right margin stays beside it. A start inside a bar begins
  // at the next bar.
  fitTimeSpan(spanned, 400 * HOUR_MS + HOUR_MS / 2, 499 * HOUR_MS);
  fitBars(fitted, 401, 499);
  assert.deepEqual(spanned.state, fitted.state);
});

test("a wide-bar type (Volume footprint) zooms in to half the price pane, past klinecharts' 50 px", () => {
  const chart = timeScaleChart(hourlyBars(0, 500));
  chart.setBarSpace(60);
  assert.equal(chart.state.barSpace, 4);

  setMaxBarSpace(chart, maxBarSpace(true, mainPaneWidth(chart)));
  chart.setBarSpace(120);
  assert.equal(chart.state.barSpace, 120);
  chart.setBarSpace(PANE_WIDTH / 2 + 1);

  assert.equal(chart.state.barSpace, 120);
  assert.equal(chart.state.limit.max, PANE_WIDTH / 2);
});

test("leaving a wide-bar type narrows a wider bar to 50 px, so the chart zooms out again", () => {
  const chart = timeScaleChart(hourlyBars(0, 500));
  setMaxBarSpace(chart, maxBarSpace(true, mainPaneWidth(chart)));
  chart.setBarSpace(300);

  setMaxBarSpace(chart, maxBarSpace(false, mainPaneWidth(chart)));
  assert.equal(chart.state.barSpace, DEFAULT_MAX_BAR_SPACE);
  chart.setBarSpace(45);

  assert.equal(chart.state.barSpace, 45);
  assert.equal(chart.state.limit.max, DEFAULT_MAX_BAR_SPACE);
});

test("a wide-bar type on a pane under 100 px, or not laid out yet, keeps 50 px bars", () => {
  const chart = timeScaleChart(hourlyBars(0, 500));

  setMaxBarSpace(chart, maxBarSpace(true, 80));
  assert.equal(chart.state.limit.max, DEFAULT_MAX_BAR_SPACE);
  setMaxBarSpace(chart, maxBarSpace(true, null));

  assert.equal(chart.state.limit.max, DEFAULT_MAX_BAR_SPACE);
});

test("the first bar moves to the left edge; a bar to the middle", () => {
  const chart = timeScaleChart(hourlyBars(0, 1_000));
  chart.state.barSpace = 10;

  scrollToFirstBar(chart);
  assert.equal(chart.state.lastBarRightBars, -(999 - 99));

  centerOnBar(chart, 400);
  assert.equal(chart.state.lastBarRightBars, -(999 - 450));

  centerOnBar(chart, 990);
  assert.equal(chart.state.lastBarRightBars, chart.state.offsetRight / 10);
});

test("session breaks fall on local midnight across a daylight-saving change, none on 1D", () => {
  const start = Date.UTC(2026, 2, 7, 0);
  const times = hourlyBars(start, 72).map(({ timestamp }) => timestamp);

  assert.deepEqual(sessionBreakTimes(times, 3_600, "America/New_York"), [
    Date.UTC(2026, 2, 7, 5),
    Date.UTC(2026, 2, 8, 5),
    Date.UTC(2026, 2, 9, 4),
  ]);
  assert.deepEqual(sessionBreakTimes(times, 3_600, "UTC"), [
    Date.UTC(2026, 2, 8),
    Date.UTC(2026, 2, 9),
  ]);
  assert.deepEqual(sessionBreakTimes(times, 86_400, "UTC"), []);
  assert.deepEqual(sessionBreakTimes(times, 604_800, "UTC"), []);
});

function waitForOutcome(
  start: (onDone: (outcome: RevealOutcome) => void) => void
): Promise<RevealOutcome> {
  return new Promise((resolve) => start(resolve));
}

test("Go to loads older pages until a bar is at or before the date", async () => {
  const first = Date.UTC(2026, 11, 20);
  const chart = timeScaleChart(hourlyBars(first, 100));
  const target = first - 250 * HOUR_MS;
  const requested: number[] = [];

  const outcome = await waitForOutcome((onDone) =>
    revealTime({
      chart,
      time: target,
      hasOlderBars: (timestamp) => {
        requested.push(timestamp);
        // The chart loads the page itself after the scroll to its first bar.
        setTimeout(() =>
          chart.prepend(hourlyBars(timestamp - 200 * HOUR_MS, 200))
        );
        return Promise.resolve(true);
      },
      onDone,
    })
  );

  assert.deepEqual(outcome, { kind: "revealed" });
  assert.deepEqual(requested, [first, first - 200 * HOUR_MS]);
  const loadedFirst = chart.state.dataList[0];
  assert.ok(loadedFirst !== undefined && loadedFirst.timestamp <= target);
});

test("Go to a date on an older page draws the bars around that date", async () => {
  const first = Date.UTC(2026, 11, 20);
  const chart = timeScaleChart(hourlyBars(first, 500));
  chart.state.barSpace = 10;
  const target = first - 300 * HOUR_MS;

  await waitForOutcome((resolve) =>
    revealTime({
      chart,
      time: target,
      hasOlderBars: (timestamp) => {
        setTimeout(() =>
          chart.prepend(hourlyBars(timestamp - 500 * HOUR_MS, 500))
        );
        return Promise.resolve(true);
      },
      // As the bottom toolbar does: the view moves to the date as soon as its bars are there.
      onDone: (outcome) => {
        showGoToDate(chart, target, outcome);
        resolve(outcome);
      },
    })
  );

  const targetIndex = chart.state.dataList.findIndex(
    (loaded) => loaded.timestamp === target
  );
  assert.equal(targetIndex, 200);
  // The drawn bars are the bars in view, and the date's bar is among them.
  assert.deepEqual(chart.state.drawn, chart.visibleRange());
  assert.ok(
    chart.state.drawn.from <= targetIndex && targetIndex < chart.state.drawn.to
  );
});

test("Go to a date before the data ends with before_data", async () => {
  const first = Date.UTC(2026, 11, 20);
  const chart = timeScaleChart(hourlyBars(first, 100));

  const outcome = await waitForOutcome((onDone) =>
    revealTime({
      chart,
      time: first - 1_000 * HOUR_MS,
      hasOlderBars: () => Promise.resolve(false),
      onDone,
    })
  );

  assert.deepEqual(outcome, { kind: "before_data" });
});

test("Go to a date before the data shows the first bar at the left edge", async () => {
  const first = Date.UTC(2026, 11, 20);
  const chart = timeScaleChart(hourlyBars(first, 100));
  const target = first - 1_000 * HOUR_MS;
  let pages = 0;
  /** The data index at the right edge of the price pane. */
  const rightEdgeIndex = () =>
    chart.state.dataList.length - 1 + chart.state.lastBarRightBars;

  const outcome = await waitForOutcome((onDone) =>
    revealTime({
      chart,
      time: target,
      hasOlderBars: (timestamp) => {
        pages += 1;
        if (pages > 1) {
          return Promise.resolve(false);
        }
        setTimeout(() =>
          chart.prepend(hourlyBars(timestamp - 200 * HOUR_MS, 200))
        );
        return Promise.resolve(true);
      },
      onDone,
    })
  );

  assert.deepEqual(outcome, { kind: "before_data" });
  // The last older page leaves the view on the bar that was first before it.
  assert.equal(rightEdgeIndex(), 200);

  showGoToDate(chart, target, { kind: "failed", error: "offline" });
  assert.equal(rightEdgeIndex(), 200);

  showGoToDate(chart, target, outcome);
  const visibleBars = PANE_WIDTH / chart.state.barSpace;
  assert.equal(rightEdgeIndex() - visibleBars + 1, 0);
});

test("Go to a loaded date puts its bar in the middle", () => {
  const chart = timeScaleChart(hourlyBars(0, 1_000));
  chart.state.barSpace = 10;

  showGoToDate(chart, 400 * HOUR_MS + 1, { kind: "revealed" });

  assert.equal(chart.state.lastBarRightBars, -(999 - 450));
});

test("a stopped Go to reports nothing", async () => {
  const chart = timeScaleChart(hourlyBars(Date.UTC(2026, 11, 20), 100));
  const outcomes: RevealOutcome[] = [];
  let answer: (older: boolean) => void = () => undefined;

  const stop = revealTime({
    chart,
    time: 0,
    hasOlderBars: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
    onDone: (outcome) => outcomes.push(outcome),
  });
  stop();
  answer(false);
  await new Promise((resolve) => setTimeout(resolve));

  assert.deepEqual(outcomes, []);
});
