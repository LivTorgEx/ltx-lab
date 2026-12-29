import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  BarSpace,
  BarSpaceLimit,
  Bounding,
  DomPosition,
  KLineData,
  VisibleRange,
} from "klinecharts";

import { resizedChartView } from "./resizedChartView";
import { resetChartView } from "./timeScaleActions";
import { subscribeViewSet } from "./viewSet";

const MINUTE_MS = 60_000;
const BAR_SPACE = 10;
const AXIS_WIDTH = 65;
const MARGIN_BARS = 8;
/** A screener card's chart at a 1440 px window. */
const DESKTOP_WIDTH = 520;
/** The same chart at a 390 px window. */
const PHONE_WIDTH = 290;
/**
 * The chart's widths in the frames after the window narrowed from 1440 to 390 px: the app's
 * 240 px sidebar margin animates to 0 over 200 ms, so the first frames leave the chart almost
 * no width.
 */
const ANIMATED_WIDTHS = [70, 120, 180, 240, PHONE_WIDTH];

function minuteBars(count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: index * MINUTE_MS,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
}

/**
 * A chart whose time scale moves as klinecharts' does (`StoreImp._adjustVisibleRange`): every
 * layout and scroll keeps the last bar at most `pane bars - 2` bars right of the pane edge (the
 * pane is the root's width left of the price axis, negative without width) and at least 2 bars
 * in view on the left, then reports the visible range. A scroll that moved the view reports
 * `onScroll`, a zoom `onZoom`. Real time puts the last bar the right offset left of the axis
 * (`MARGIN_BARS` bars at first). A new right offset or bar space moves the view and reports only
 * the visible range, as klinecharts' `setOffsetRightDistance` and `setBarSpace` do. The chart
 * starts with `bars` bars; `open` loads them as klinecharts' `init` load does.
 */
function resizableChart(width: number, bars = 200) {
  const state = {
    width,
    barSpace: BAR_SPACE,
    // Bars between the last bar and the pane's right edge (negative: right of the edge).
    lastBarRightBars: MARGIN_BARS,
    // The right offset real time restores, in pixels.
    offsetRight: MARGIN_BARS * BAR_SPACE,
    limit: { min: 1, max: 50 },
    dataList: minuteBars(bars),
  };
  const rangeListeners = new Set<() => void>();
  const moveListeners = new Set<() => void>();
  const adjust = () => {
    const count = state.dataList.length;
    const keep = Math.min(2, count);
    const paneBars = (state.width - AXIS_WIDTH) / state.barSpace;
    state.lastBarRightBars = Math.max(
      Math.min(state.lastBarRightBars, paneBars - keep),
      keep - count
    );
    rangeListeners.forEach((listener) => listener());
  };
  const scroll = (distance: number) => {
    const before = state.lastBarRightBars;
    state.lastBarRightBars -= distance / state.barSpace;
    adjust();
    if (Math.round((before - state.lastBarRightBars) * state.barSpace) !== 0) {
      moveListeners.forEach((listener) => listener());
    }
  };
  // The root without a pane id; with "main", the pane's drawing area left of the price axis.
  const size = (paneId?: string, position?: DomPosition): Bounding => ({
    width:
      paneId !== undefined && position === "main"
        ? state.width - AXIS_WIDTH
        : state.width,
    height: 400,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  });
  const visibleRange = (): VisibleRange => {
    const count = state.dataList.length;
    const realTo = Math.round(state.lastBarRightBars + count + 0.5);
    const paneBars = (state.width - AXIS_WIDTH) / state.barSpace;
    const to = Math.min(realTo, count);
    const from = Math.max(0, Math.round(to - paneBars) - 1);
    return { from, to, realFrom: from, realTo };
  };
  const barSpace = (): BarSpace => ({
    bar: state.barSpace,
    halfBar: state.barSpace / 2,
    gapBar: state.barSpace,
    halfGapBar: state.barSpace / 2,
  });
  return {
    state,
    getSize: size,
    getVisibleRange: visibleRange,
    getDataList: () => state.dataList,
    getBarSpace: barSpace,
    getOffsetRightDistance: () =>
      Math.max(0, state.lastBarRightBars * state.barSpace),
    setOffsetRightDistance: (distance: number) => {
      state.offsetRight = distance;
      state.lastBarRightBars = distance / state.barSpace;
      adjust();
    },
    setBarSpace: (space: number) => {
      if (
        space >= state.limit.min &&
        space <= state.limit.max &&
        space !== state.barSpace
      ) {
        state.barSpace = space;
        adjust();
      }
    },
    getLayoutOptions: () => ({ barSpaceLimit: { ...state.limit } }),
    setLayoutOptions: (layout: { barSpaceLimit: Partial<BarSpaceLimit> }) => {
      state.limit = { ...state.limit, ...layout.barSpaceLimit };
    },
    zoomAtCoordinate: () => undefined,
    scrollToRealTime: () =>
      scroll(
        (state.lastBarRightBars - state.offsetRight / state.barSpace) *
          state.barSpace
      ),
    scrollToDataIndex: (dataIndex: number) =>
      scroll(
        (state.lastBarRightBars + state.dataList.length - 1 - dataIndex) *
          state.barSpace
      ),
    scrollByDistance: scroll,
    onVisibleRangeChange: (listener: () => void) =>
      rangeListeners.add(listener),
    onMove: (listener: () => void) => moveListeners.add(listener),
    /** klinecharts' resize: the new root width, then the layout. */
    resize: (next: number) => {
      state.width = next;
      adjust();
    },
    /**
     * The chart opens `count` bars (a first load, or a new period): the list, real time, then
     * the bounds of this width.
     */
    open: (count: number) => {
      state.dataList = minuteBars(count);
      state.lastBarRightBars = state.offsetRight / state.barSpace;
      adjust();
    },
    /** A live trade updates the last bar. */
    tick: () => adjust(),
    /** A new bar opens; a view scrolled back from the last bar keeps its bars. */
    newBar: () => {
      const last = state.dataList[state.dataList.length - 1];
      state.dataList = [
        ...state.dataList,
        {
          timestamp: (last?.timestamp ?? 0) + MINUTE_MS,
          open: 1,
          high: 1,
          low: 1,
          close: 1,
        },
      ];
      if (state.lastBarRightBars < 0) {
        state.lastBarRightBars -= 1;
      }
      adjust();
    },
    /** The user drags the chart `bars` bars back in time (negative: towards the future). */
    drag: (bars: number) => scroll(bars * state.barSpace),
    /** The user zooms to `space` pixels per bar around the last bar. */
    zoom: (space: number) => {
      state.lastBarRightBars *= state.barSpace / space;
      state.barSpace = space;
      adjust();
      moveListeners.forEach((listener) => listener());
    },
  };
}

type ResizableChart = ReturnType<typeof resizableChart>;

/** A chart with its resized-chart view subscribed, as `useViewKeptOnResize` does. */
function watchedChart(width: number, bars?: number) {
  const chart = resizableChart(width, bars);
  const view = resizedChartView(chart);
  chart.onVisibleRangeChange(view.visibleRangeChanged);
  chart.onMove(view.moved);
  subscribeViewSet(chart, view.moved);
  return { chart, view };
}

/** The root gets `width`: klinecharts lays the chart out, then the hook's frame restores. */
function resizeRoot(
  { chart, view }: ReturnType<typeof watchedChart>,
  width: number
): void {
  chart.resize(width);
  view.restore();
}

function lastBarShown(chart: ResizableChart): boolean {
  return chart.getVisibleRange().realTo >= chart.getDataList().length;
}

test("a window narrowed from 1440 to 390 px keeps the last bar's right margin", () => {
  const watched = watchedChart(DESKTOP_WIDTH);

  resizeRoot(watched, ANIMATED_WIDTHS[0] ?? PHONE_WIDTH);
  assert.equal(lastBarShown(watched.chart), false);
  ANIMATED_WIDTHS.slice(1).forEach((width) => resizeRoot(watched, width));

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a width that cannot hold the right margin yet shows as much of it as fits", () => {
  const watched = watchedChart(DESKTOP_WIDTH);
  resizeRoot(watched, 70);

  // 55 px of pane: 5.5 bars, of which klinecharts keeps 2 in view.
  resizeRoot(watched, 120);
  assert.equal(watched.chart.state.lastBarRightBars, 3.5);

  resizeRoot(watched, PHONE_WIDTH);
  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
});

test("live trades and new bars during the narrow frames keep the right margin owed", () => {
  const watched = watchedChart(DESKTOP_WIDTH);
  resizeRoot(watched, 70);

  watched.chart.tick();
  watched.chart.newBar();
  watched.chart.tick();
  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a chart dragged closer to the axis keeps that space, not the real-time margin", () => {
  const watched = watchedChart(DESKTOP_WIDTH);
  watched.chart.drag(5);

  ANIMATED_WIDTHS.forEach((width) => resizeRoot(watched, width));

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS - 5);
});

test("a scroll while the chart is narrow keeps the view the user scrolled to", () => {
  const watched = watchedChart(DESKTOP_WIDTH);
  resizeRoot(watched, 120);
  watched.chart.drag(3);
  const scrolled = watched.chart.state.lastBarRightBars;

  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, scrolled);
});

test("a zoom while the chart is narrow keeps the view the user zoomed to", () => {
  const watched = watchedChart(DESKTOP_WIDTH);
  resizeRoot(watched, 120);
  watched.chart.zoom(5);
  const zoomed = watched.chart.state.lastBarRightBars;

  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, zoomed);
});

test("a chart created hidden opens on real time when it is shown", () => {
  const watched = watchedChart(0);
  watched.chart.resize(0);

  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a chart created and opened during the narrow frames gets the right margin once it fits", () => {
  // A page mounts its chart again at the phone breakpoint while the sidebar margin animates.
  const watched = watchedChart(120, 0);
  watched.view.restore();
  watched.chart.open(200);
  watched.view.restore();
  assert.equal(watched.chart.state.lastBarRightBars, 3.5);

  [180, 240, PHONE_WIDTH].forEach((width) => resizeRoot(watched, width));

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a chart opened in a pane narrower than two bars shows the last bar once it fits", () => {
  const watched = watchedChart(70, 0);
  watched.chart.open(200);
  assert.equal(lastBarShown(watched.chart), false);

  ANIMATED_WIDTHS.slice(1).forEach((width) => resizeRoot(watched, width));

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a chart opened during the narrow frames keeps the view the user scrolled to", () => {
  const watched = watchedChart(120, 0);
  watched.chart.open(200);
  watched.chart.drag(2);
  const scrolled = watched.chart.state.lastBarRightBars;

  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, scrolled);
});

test("a chart hidden at real time shows on real time again (Close chart, then Open chart)", () => {
  const watched = watchedChart(PHONE_WIDTH);

  resizeRoot(watched, 0);
  watched.chart.newBar();
  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
});

test("a chart hidden with the last bar at the pane edge shows it there again", () => {
  const watched = watchedChart(PHONE_WIDTH);
  watched.chart.drag(MARGIN_BARS);

  resizeRoot(watched, 0);
  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, 0);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a chart scrolled back keeps its view when it is hidden and shown", () => {
  const watched = watchedChart(PHONE_WIDTH);
  watched.chart.drag(100);

  resizeRoot(watched, 0);
  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS - 100);
});

test("a visible chart that changes its width keeps its view", () => {
  const watched = watchedChart(PHONE_WIDTH);
  watched.chart.drag(3);

  resizeRoot(watched, 1_200);
  resizeRoot(watched, DESKTOP_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS - 3);
});

/**
 * A desktop chart dragged into the future (30 bars more room right of the last bar than real
 * time), hidden at a phone width (the compact trade page's closed chart) and opened again: the
 * phone pane holds only part of that room, so the restore leaves the last bar at the pane's left
 * edge and the rest stays owed for a wider chart.
 */
function openedAfterFutureDrag() {
  const watched = watchedChart(DESKTOP_WIDTH);
  watched.chart.drag(-30);
  resizeRoot(watched, 0);
  resizeRoot(watched, PHONE_WIDTH);
  // 225 px of pane: 22.5 bars, of which klinecharts keeps 2 in view.
  assert.equal(watched.chart.state.lastBarRightBars, 20.5);
  return watched;
}

test("Reset chart view after opening a chart scrolled into the future stays through later resizes", () => {
  const watched = openedAfterFutureDrag();

  resetChartView(watched.chart, MARGIN_BARS);
  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);

  // A new height (the forecast bar docked under the pane), then a wider window.
  resizeRoot(watched, PHONE_WIDTH);
  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  resizeRoot(watched, DESKTOP_WIDTH);
  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
  assert.equal(lastBarShown(watched.chart), true);
});

test("a resize that keeps the width does not undo a view set after the restore", () => {
  const watched = openedAfterFutureDrag();

  // A new period loads at real time; then a new height.
  watched.chart.open(200);
  resizeRoot(watched, PHONE_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS);
});

test("a chart that cannot show the owed room yet gets the rest once it is wider", () => {
  const watched = openedAfterFutureDrag();

  resizeRoot(watched, PHONE_WIDTH);
  assert.equal(watched.chart.state.lastBarRightBars, 20.5);
  resizeRoot(watched, DESKTOP_WIDTH);

  assert.equal(watched.chart.state.lastBarRightBars, MARGIN_BARS + 30);
});
