import assert from "node:assert/strict";
import { test } from "node:test";

import type { Bounding, Nullable, PaneOptions, PaneState } from "klinecharts";

import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { paneStretch, type PaneStretchChart } from "./paneStretch";

const X_AXIS_PANE_ID = "x_axis_pane";
/** klinecharts' pane defaults (`layout.pane`). */
const DEFAULT_HEIGHT = 100;
const MIN_HEIGHT = 30;

function bounding(height: number): Bounding {
  return { width: 600, height, left: 0, right: 0, top: 0, bottom: 0 };
}

/**
 * A chart that lays its panes out as klinecharts does: every pane but one gets its `height`
 * option (at least `minHeight`, at most what is left; `minHeight` when collapsed), the price
 * pane (or the first expanded pane while it is collapsed) gets what is left, and a maximized
 * pane gets the whole height. `height` is the height the content panes share (the chart without
 * its time axis and separators).
 */
class LayoutChart implements PaneStretchChart {
  private readonly options: PaneOptions[] = [];
  private readonly heights = new Map<string, number>();
  setCalls = 0;

  constructor(
    private height: number,
    paneIds: readonly string[]
  ) {
    [CANDLE_PANE_ID, X_AXIS_PANE_ID, ...paneIds].forEach((id) => this.add(id));
  }

  add(id: string) {
    this.options.push({
      id,
      height: DEFAULT_HEIGHT,
      minHeight: MIN_HEIGHT,
      dragEnabled: true,
      order: 0,
      state: "normal",
    });
    this.layout();
  }

  resize(height: number) {
    this.height = height;
    this.layout();
  }

  setState(id: string, state: PaneState) {
    this.setPaneOptions({ id, state });
  }

  /** A separator drag as klinecharts' separator widget does it, then `onPaneDrag`. */
  drag(top: string, bottom: string, distance: number, onDrag: () => void) {
    const topHeight = this.paneHeight(top) + distance;
    const bottomHeight = this.paneHeight(bottom) - distance;
    [
      { id: top, height: topHeight },
      { id: bottom, height: bottomHeight },
    ].forEach(({ id, height }) => {
      this.heights.set(id, height);
      const pane = this.options.find((item) => item.id === id);
      if (pane !== undefined) {
        pane.height = height;
      }
    });
    onDrag();
    this.layout();
  }

  paneHeight(id: string): number {
    return this.heights.get(id) ?? 0;
  }

  getPaneOptions = (id?: string): Nullable<PaneOptions> | PaneOptions[] =>
    id === undefined
      ? this.options.map((pane) => ({ ...pane }))
      : (this.options.find((pane) => pane.id === id) ?? null);

  getSize = (paneId?: string): Nullable<Bounding> =>
    paneId === undefined
      ? bounding(this.height)
      : this.heights.has(paneId)
        ? bounding(this.paneHeight(paneId))
        : null;

  setPaneOptions = (next: Partial<PaneOptions>) => {
    const pane = this.options.find((item) => item.id === next.id);
    if (pane === undefined) {
      return;
    }
    if (next.height !== undefined) {
      this.setCalls += 1;
      pane.height = Math.max(pane.minHeight, next.height);
    }
    if (next.state !== undefined) {
      pane.state = next.state;
    }
    this.layout();
  };

  private layout() {
    const content = this.options.filter(({ id }) => id !== X_AXIS_PANE_ID);
    const maximized = content.find(({ state }) => state === "maximize");
    if (maximized !== undefined) {
      content.forEach(({ id }) =>
        this.heights.set(id, id === maximized.id ? this.height : 0)
      );
      return;
    }
    const rest =
      content.find(
        ({ id, state }) => id === CANDLE_PANE_ID && state === "normal"
      ) ?? content.find(({ state }) => state === "normal");
    let left = this.height;
    content.forEach((pane) => {
      if (pane === rest) {
        return;
      }
      const height =
        pane.state === "normal"
          ? Math.min(Math.max(pane.minHeight, pane.height), Math.max(left, 0))
          : pane.minHeight;
      left -= height;
      this.heights.set(pane.id, height);
    });
    if (rest !== undefined) {
      this.heights.set(rest.id, Math.max(left, 0));
    }
  }
}

function heightsOf(chart: LayoutChart, ids: readonly string[]): number[] {
  return ids.map((id) => chart.paneHeight(id));
}

const PANES = [CANDLE_PANE_ID, "rsi", "macd", "aroon"];

test("a third pane takes its part from every pane and the price pane keeps the largest part", () => {
  // The trade page at 1440x900: 375 px of panes. klinecharts alone leaves the price pane 75 px.
  const chart = new LayoutChart(375, ["rsi", "macd", "aroon"]);
  assert.deepEqual(heightsOf(chart, PANES), [75, 100, 100, 100]);

  paneStretch(chart).fit();

  assert.deepEqual(heightsOf(chart, PANES), [150, 75, 75, 75]);
});

test("a fourth pane: the price pane klinecharts leaves no height gets the largest part back", () => {
  // The trade page at 1440x900 with RSI, MACD, Aroon and a pasted RSI (375 px of panes):
  // klinecharts alone gives the sub-panes 100, 100, 100 and the 75 px left, the price pane none.
  const panes = [...PANES, "rsi_copy"];
  const chart = new LayoutChart(375, ["rsi", "macd", "aroon", "rsi_copy"]);
  assert.deepEqual(heightsOf(chart, panes), [0, 100, 100, 100, 75]);

  paneStretch(chart).fit();

  assert.deepEqual(heightsOf(chart, panes), [123, 63, 63, 63, 63]);
});

test("each added pane shrinks every pane in proportion", () => {
  const chart = new LayoutChart(375, []);
  const stretch = paneStretch(chart);

  chart.add("rsi");
  stretch.fit();
  assert.deepEqual(heightsOf(chart, [CANDLE_PANE_ID, "rsi"]), [250, 125]);

  chart.add("macd");
  stretch.fit();
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [187, 94, 94]
  );
});

test("a fitted chart is left as it is", () => {
  const chart = new LayoutChart(375, ["rsi", "macd", "aroon"]);
  const stretch = paneStretch(chart);
  stretch.fit();
  const calls = chart.setCalls;

  stretch.fit();

  assert.equal(chart.setCalls, calls);
});

test("a resize keeps every pane's share", () => {
  const chart = new LayoutChart(375, ["rsi", "macd", "aroon"]);
  const stretch = paneStretch(chart);
  stretch.fit();

  chart.resize(750);
  stretch.fit();

  assert.deepEqual(heightsOf(chart, PANES), [300, 150, 150, 150]);
});

test("a separator drag sets the shares the panes keep through a resize", () => {
  const chart = new LayoutChart(400, ["rsi", "macd"]);
  const stretch = paneStretch(chart);
  stretch.fit();
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [200, 100, 100]
  );

  chart.drag(CANDLE_PANE_ID, "rsi", 50, stretch.dragged);
  stretch.fit();
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [250, 50, 100]
  );

  chart.resize(800);
  stretch.fit();
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [500, 100, 200]
  );
});

test("a collapsed pane leaves its share to the expanded panes", () => {
  const chart = new LayoutChart(400, ["rsi", "macd"]);
  const stretch = paneStretch(chart);
  stretch.fit();

  chart.setState("macd", "minimize");
  stretch.fit();
  assert.deepEqual(heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]), [
    247,
    123,
    MIN_HEIGHT,
  ]);

  chart.setState("macd", "normal");
  stretch.fit();
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [200, 100, 100]
  );
});

test("a collapsed price pane: the other expanded panes share the height", () => {
  const chart = new LayoutChart(400, ["rsi", "macd"]);
  const stretch = paneStretch(chart);
  stretch.fit();

  chart.setState(CANDLE_PANE_ID, "minimize");
  stretch.fit();

  assert.deepEqual(heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]), [
    MIN_HEIGHT,
    185,
    185,
  ]);
});

test("a maximized pane keeps the whole height", () => {
  const chart = new LayoutChart(400, ["rsi", "macd"]);
  const stretch = paneStretch(chart);
  stretch.fit();
  const calls = chart.setCalls;

  chart.setState("rsi", "maximize");
  stretch.fit();

  assert.equal(chart.setCalls, calls);
  assert.deepEqual(
    heightsOf(chart, [CANDLE_PANE_ID, "rsi", "macd"]),
    [0, 400, 0]
  );
});

test("a chart without height is not changed", () => {
  const chart = new LayoutChart(0, ["rsi"]);

  paneStretch(chart).fit();

  assert.equal(chart.setCalls, 0);
});
