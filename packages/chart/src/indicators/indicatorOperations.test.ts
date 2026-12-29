import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AxisGap,
  DomPosition,
  IndicatorCreate,
  IndicatorFilter,
  PaneOptions,
  YAxisFilter,
  YAxisOverride,
} from "klinecharts";

import {
  NO_SCALE_AXIS_GAP,
  noScaleAxisCreateRange,
} from "../display/priceScaleRange";
import type { ChartSettingsIndicator } from "../types/client/chart";
import { VOLUME_OVERLAY } from "../utils/chart";
import type { UndoEntry } from "../undo/undoStack";
import {
  companionIndicatorId,
  SEASONALITY_INDICATOR,
  SEASONALITY_PROJECTION_INDICATOR,
} from "./indicatorCompanions";
import {
  CANDLE_PANE_ID,
  checkedIndicatorPin,
  indicatorOperations,
  keepExpandedPaneAfterEffects,
  paneSequence,
  syncIndicatorCompanion,
  type IndicatorChart,
  type IndicatorOperations,
  type IndicatorStore,
  type IndicatorView,
  type PaneElement,
  type YAxisView,
} from "./indicatorOperations";

/** Default calc params of the templates the fake chart knows. */
const TEMPLATES: ReadonlyMap<string, readonly number[]> = new Map([
  ["MA", [5, 10, 30, 60]],
  ["RSI", [6, 12, 24]],
  ["MACD", [12, 26, 9]],
  ["VOL", []],
  [SEASONALITY_INDICATOR, [2015, 10, 1, 100, 95, 1, 1, 1]],
  [SEASONALITY_PROJECTION_INDICATOR, [2015, 10]],
]);

type FakeAxis = YAxisView & {
  widget: boolean;
  manual: boolean;
  gap?: AxisGap;
  createRange?: YAxisOverride["createRange"];
};

/** klinecharts' indicator, pane and axis bookkeeping, without drawing. */
class FakeChart implements IndicatorChart {
  panes: PaneOptions[] = [];
  axes: FakeAxis[] = [];
  indicators: IndicatorView[] = [];
  private next = 0;

  constructor() {
    this.addPane(CANDLE_PANE_ID, 0);
    this.addPane("x_axis_pane", Number.MAX_SAFE_INTEGER);
  }

  private id(prefix: string): string {
    this.next += 1;
    return `${prefix}${this.next}`;
  }

  private addPane(id: string, order: number) {
    this.panes.push({
      id,
      height: 100,
      minHeight: 30,
      dragEnabled: true,
      order,
      state: "normal",
    });
    if (id !== "x_axis_pane") {
      this.axes.push({
        id: `${id}_axis`,
        paneId: id,
        position: "right",
        widget: true,
        manual: false,
      });
    }
  }

  private removeOrphanAxes() {
    this.axes = this.axes.filter(
      (axis) =>
        axis.manual ||
        axis.id === `${axis.paneId}_axis` ||
        this.indicators.some(({ yAxisId }) => yAxisId === axis.id)
    );
  }

  private matches(indicator: IndicatorView, filter: IndicatorFilter = {}) {
    return (
      (filter.id === undefined || filter.id === indicator.id) &&
      (filter.paneId === undefined || filter.paneId === indicator.paneId) &&
      (filter.name === undefined || filter.name === indicator.name)
    );
  }

  createIndicator = (value: IndicatorCreate, isStack?: boolean) => {
    const defaults = TEMPLATES.get(value.name);
    const id = value.id ?? this.id(`${value.name}_`);
    if (
      defaults === undefined ||
      this.indicators.some((indicator) => indicator.id === id)
    ) {
      return null;
    }
    const paneId = value.paneId ?? this.id("indicator_pane_");
    if (!this.panes.some((pane) => pane.id === paneId)) {
      this.addPane(paneId, 0);
    }
    if (isStack !== true) {
      this.indicators = this.indicators.filter(
        (indicator) => indicator.paneId !== paneId
      );
    }
    this.indicators.push({
      id,
      name: value.name,
      shortName: value.shortName ?? value.name,
      paneId,
      yAxisId: value.yAxisId ?? `${paneId}_axis`,
      visible: value.visible ?? true,
      zLevel: value.zLevel ?? 0,
      calcParams: value.calcParams ?? [...defaults],
    });
    return id;
  };

  getIndicators = (filter?: IndicatorFilter) =>
    this.indicators.filter((indicator) => this.matches(indicator, filter));

  overrideIndicator = (override: IndicatorCreate) => {
    const targets = this.getIndicators(
      override.id === undefined ? { name: override.name } : { id: override.id }
    );
    targets.forEach((indicator) => {
      if (override.visible !== undefined) {
        indicator.visible = override.visible;
      }
      if (override.zLevel !== undefined) {
        indicator.zLevel = override.zLevel;
      }
      if (override.calcParams !== undefined) {
        indicator.calcParams = [...override.calcParams];
      }
      const yAxisId = override.yAxisId;
      if (yAxisId !== undefined) {
        indicator.yAxisId = yAxisId;
        const axis = this.axes.find(({ id }) => id === yAxisId);
        if (axis === undefined) {
          this.axes.push({
            id: yAxisId,
            paneId: indicator.paneId,
            position: "right",
            widget: true,
            manual: false,
          });
        } else {
          axis.manual = false;
        }
      }
    });
    this.removeOrphanAxes();
    return targets.length > 0;
  };

  removeIndicator = (filter?: IndicatorFilter) => {
    const before = this.indicators.length;
    this.indicators = this.indicators.filter(
      (indicator) => !this.matches(indicator, filter)
    );
    this.removeOrphanAxes();
    const empty = this.panes.filter(
      ({ id }) =>
        id !== CANDLE_PANE_ID &&
        id !== "x_axis_pane" &&
        !this.indicators.some(({ paneId }) => paneId === id)
    );
    this.panes = this.panes.filter((pane) => !empty.includes(pane));
    this.axes = this.axes.filter(
      ({ paneId }) => !empty.some(({ id }) => id === paneId)
    );
    return this.indicators.length < before;
  };

  getPaneOptions = (id?: string) => {
    if (id !== undefined) {
      const pane = this.panes.find((options) => options.id === id);
      return pane === undefined ? null : { ...pane };
    }
    return this.panes.map((pane) => ({ ...pane }));
  };

  setPaneOptions = (options: Partial<PaneOptions>) => {
    const pane = this.panes.find(({ id }) => id === options.id);
    if (pane !== undefined) {
      Object.assign(pane, options);
    }
  };

  /** The style of each pane's element, made when the element is first asked for. */
  paneStyles = new Map<string, PaneElement["style"]>();

  getDom = (paneId: string, position?: DomPosition): PaneElement | null => {
    if (!this.panes.some(({ id }) => id === paneId)) {
      return null;
    }
    if (position === "yAxis") {
      // klinecharts: the element of the pane's first axis' widget.
      return this.scaleShown(paneId) ? { style: { visibility: "" } } : null;
    }
    const style = this.paneStyles.get(paneId) ?? { visibility: "" };
    this.paneStyles.set(paneId, style);
    return { style };
  };

  /** Whether the pane's element is shown (never asked for: shown). */
  paneShown(paneId: string): boolean {
    return this.paneStyles.get(paneId)?.visibility !== "hidden";
  }

  /** Whether the pane's own scale (its first axis) has a widget. */
  scaleShown(paneId: string): boolean {
    return this.getYAxes({ paneId })[0]?.widget === true;
  }

  overrideYAxis = (yAxis: YAxisOverride) => {
    this.getYAxes({
      ...(yAxis.paneId === undefined ? {} : { paneId: yAxis.paneId }),
      ...(yAxis.id === undefined ? {} : { id: yAxis.id }),
    }).forEach((axis) => {
      if (yAxis.needWidget !== undefined) {
        axis.widget = yAxis.needWidget;
      }
    });
  };

  createYAxis = (yAxis: YAxisOverride) => {
    const paneId = yAxis.paneId ?? CANDLE_PANE_ID;
    if (!this.panes.some(({ id }) => id === paneId)) {
      return null;
    }
    const id = yAxis.id ?? this.id("y_axis_");
    this.axes.push({
      id,
      paneId,
      position: yAxis.position ?? "right",
      widget: yAxis.needWidget ?? true,
      manual: true,
      ...(yAxis.gap === undefined ? {} : { gap: yAxis.gap }),
      ...(yAxis.createRange === undefined
        ? {}
        : { createRange: yAxis.createRange }),
    });
    return id;
  };

  getYAxes = (filter: YAxisFilter) =>
    this.axes.filter(
      ({ id, paneId }) =>
        (filter.paneId === undefined || filter.paneId === paneId) &&
        (filter.id === undefined || filter.id === id)
    );

  indicator(id: string): IndicatorView {
    const found = this.indicators.find((indicator) => indicator.id === id);
    assert.ok(found, `indicator ${id} is on the chart`);
    return found;
  }

  axisOf(id: string): FakeAxis {
    const yAxisId = this.indicator(id).yAxisId;
    const axis = this.axes.find((entry) => entry.id === yAxisId);
    assert.ok(axis, `axis of ${id} exists`);
    return axis;
  }

  order(paneId: string): number {
    const pane = this.panes.find(({ id }) => id === paneId);
    assert.ok(pane, `pane ${paneId} exists`);
    return pane.order;
  }
}

class MemoryStore implements IndicatorStore {
  constructor(public items: readonly ChartSettingsIndicator[] = []) {}
  read = () => this.items;
  write = (indicators: readonly ChartSettingsIndicator[]) => {
    this.items = indicators;
  };
  item(id: string): ChartSettingsIndicator {
    const found = this.items.find((entry) => entry.id === id);
    assert.ok(found, `stored indicator ${id}`);
    return found;
  }
}

type Setup = {
  chart: FakeChart;
  store: MemoryStore;
  undo: UndoEntry[];
  ops: IndicatorOperations;
};

function setup(): Setup {
  const chart = new FakeChart();
  const store = new MemoryStore();
  const undo: UndoEntry[] = [];
  const ops = indicatorOperations({
    chart,
    store,
    push: (entry) => undo.push(entry),
  });
  return { chart, store, undo, ops };
}

function lastEntry(undo: readonly UndoEntry[]): UndoEntry {
  const entry = undo[undo.length - 1];
  assert.ok(entry, "an undo entry was pushed");
  return entry;
}

/** MA on the price pane, RSI and MACD each in a pane of their own (as the dialog adds them). */
function threePanes() {
  const context = setup();
  const ma = context.ops.create({
    indicator: { name: "MA", calcParams: [5, 10] },
    placement: { kind: "candle" },
  });
  const rsi = context.ops.create({
    indicator: { name: "RSI", calcParams: [14] },
    placement: { kind: "new" },
  });
  const macd = context.ops.create({
    indicator: { name: "MACD" },
    placement: { kind: "new" },
  });
  assert.ok(ma !== null && rsi !== null && macd !== null);
  context.undo.length = 0;
  return {
    ...context,
    ma,
    rsi,
    macd,
    rsiPane: context.chart.indicator(rsi).paneId,
    macdPane: context.chart.indicator(macd).paneId,
  };
}

test("create adds the indicator to its pane, stores it with that pane and undoes", () => {
  const { chart, store, undo, ops } = setup();
  const id = ops.create({
    indicator: { name: "MACD" },
    placement: { kind: "new" },
  });
  assert.equal(id, "MACD");
  const paneId = chart.indicator("MACD").paneId;
  assert.notEqual(paneId, CANDLE_PANE_ID);
  assert.deepEqual(store.item("MACD"), {
    id: "MACD",
    indicator: { name: "MACD", calcParams: [12, 26, 9] },
    isStack: true,
    paneOptions: { id: paneId },
  });
  assert.equal(lastEntry(undo).label, "Add MACD");
  assert.equal(
    ops.create({ indicator: { name: "MACD" }, placement: { kind: "new" } }),
    "MACD_2"
  );

  lastEntry(undo).undo();
  assert.deepEqual(
    store.items.map(({ id: storedId }) => storedId),
    ["MACD"]
  );
  assert.equal(chart.getIndicators({ id: "MACD_2" }).length, 0);
});

/** The axis of `id` is a No-scale axis: no widget, no gaps, data in the bottom fifth. */
function assertNoScaleAxis(chart: FakeChart, id: string, paneId: string) {
  const axis = chart.axisOf(id);
  assert.equal(axis.paneId, paneId);
  assert.equal(axis.widget, false);
  assert.deepEqual(axis.gap, NO_SCALE_AXIS_GAP);
  assert.equal(axis.createRange, noScaleAxisCreateRange);
}

test("pin to No scale puts the indicator on a hidden axis of its pane", () => {
  const { chart, store, undo, ops } = setup();
  ops.create({ indicator: { name: "VOL" }, placement: { kind: "candle" } });
  const defaultAxis = chart.axisOf("VOL").id;

  assert.equal(ops.pinToScale("VOL", "none"), true);
  const axis = chart.axisOf("VOL");
  assert.notEqual(axis.id, defaultAxis);
  assertNoScaleAxis(chart, "VOL", CANDLE_PANE_ID);
  assert.equal(store.item("VOL").pin, "none");

  lastEntry(undo).undo();
  assert.equal(chart.axisOf("VOL").id, defaultAxis);
  assert.equal(store.item("VOL").pin, "pane_default");
  assert.equal(
    chart.axes.some(({ id }) => id === axis.id),
    false,
    "the unused hidden axis goes"
  );
});

test("the default Volume overlay restores in the bottom of the price pane, stays there after Remove undo and Paste, and fills a new pane it moves to", () => {
  const chart = new FakeChart();
  const store = new MemoryStore([VOLUME_OVERLAY]);
  const undo: UndoEntry[] = [];
  const ops = indicatorOperations({
    chart,
    store,
    push: (entry) => undo.push(entry),
  });
  ops.restore();
  assert.equal(chart.indicator("VOL").paneId, CANDLE_PANE_ID);
  assert.deepEqual(chart.indicator("VOL").calcParams, []);
  assertNoScaleAxis(chart, "VOL", CANDLE_PANE_ID);

  assert.equal(ops.remove(["VOL"]), true);
  assert.equal(chart.getIndicators({ id: "VOL" }).length, 0);
  lastEntry(undo).undo();
  assertNoScaleAxis(chart, "VOL", CANDLE_PANE_ID);
  assert.deepEqual(store.items, [VOLUME_OVERLAY]);

  const copied = ops.copy("VOL");
  assert.ok(copied !== null);
  const pasted = ops.paste(copied);
  assert.ok(pasted !== null);
  assertNoScaleAxis(chart, pasted, CANDLE_PANE_ID);
  assert.equal(store.item(pasted).pin, "none");

  assert.equal(ops.moveToPane("VOL", "new_pane_below"), true);
  const moved = chart.indicator("VOL").paneId;
  assert.notEqual(moved, CANDLE_PANE_ID);
  assert.equal(chart.axisOf("VOL").id, `${moved}_axis`);
  assert.equal(chart.axisOf("VOL").widget, true);
  assert.equal(store.item("VOL").pin, "pane_default");
  assert.deepEqual(store.item("VOL").paneOptions, { id: moved });
  lastEntry(undo).undo();
  assertNoScaleAxis(chart, "VOL", CANDLE_PANE_ID);
  assert.equal(store.item("VOL").pin, "none");
  lastEntry(undo).redo();
  assert.equal(chart.axisOf("VOL").id, `${moved}_axis`);
  assert.equal(store.item("VOL").pin, "pane_default");
});

test("a No-scale indicator keeps No scale in an existing pane and takes the pane's scale in a new pane above", () => {
  const { chart, store, ops, rsi, rsiPane } = threePanes();
  ops.create({
    indicator: { name: "VOL" },
    placement: { kind: "candle" },
    pin: "none",
  });
  assertNoScaleAxis(chart, "VOL", CANDLE_PANE_ID);

  assert.equal(ops.moveToPane("VOL", "pane_below"), true);
  assert.equal(chart.indicator(rsi).paneId, rsiPane);
  assertNoScaleAxis(chart, "VOL", rsiPane);
  assert.equal(store.item("VOL").pin, "none");

  assert.equal(ops.moveToPane("VOL", "new_pane_above"), true);
  const moved = chart.indicator("VOL").paneId;
  assert.notEqual(moved, rsiPane);
  assert.deepEqual(paneSequence(chart).slice(0, 3), [
    CANDLE_PANE_ID,
    moved,
    rsiPane,
  ]);
  assert.equal(chart.axisOf("VOL").id, `${moved}_axis`);
  assert.equal(store.item("VOL").pin, "pane_default");
});

test("pin to new left scale creates a left axis; right scale is the pane's visible one", () => {
  const { chart, store, ops } = setup();
  ops.create({
    indicator: { name: "MA", calcParams: [5] },
    placement: { kind: "candle" },
  });

  assert.equal(ops.pinToScale("MA_5", "new_left"), true);
  const left = chart.axisOf("MA_5");
  assert.equal(left.position, "left");
  assert.equal(left.widget, true);
  assert.equal(store.item("MA_5").pin, "new_left");

  ops.pinToScale("MA_5", "none");
  assert.equal(chart.axisOf("MA_5").widget, false);
  ops.pinToScale("MA_5", "right");
  assert.equal(chart.axisOf("MA_5").id, `${CANDLE_PANE_ID}_axis`);
});

test("an indicator pinned off its pane's own scale hides that scale, No scale fills the pane, and Pin to right scale shows the scale again", () => {
  const { chart, store, undo, ops, ma, rsi, rsiPane } = threePanes();
  const paneAxis = `${rsiPane}_axis`;
  assert.equal(chart.scaleShown(rsiPane), true);

  assert.equal(ops.pinToScale(rsi, "new_left"), true);
  assert.equal(chart.axisOf(rsi).position, "left");
  assert.equal(chart.axisOf(rsi).widget, true);
  assert.equal(
    chart.scaleShown(rsiPane),
    false,
    "no indicator is on the pane's own scale"
  );

  assert.equal(ops.pinToScale(rsi, "none"), true);
  const noScale = chart.axisOf(rsi);
  assert.equal(noScale.widget, false);
  assert.equal(noScale.createRange, undefined, "not Volume's bottom fifth");
  assert.equal(noScale.gap, undefined);
  assert.deepEqual(
    chart.getYAxes({ paneId: rsiPane }).map(({ id }) => id),
    [paneAxis, noScale.id],
    "the unused left scale goes"
  );
  assert.equal(chart.scaleShown(rsiPane), false);

  lastEntry(undo).undo();
  assert.equal(chart.axisOf(rsi).position, "left");
  assert.equal(chart.scaleShown(rsiPane), false);

  assert.equal(ops.pinToScale(rsi, "right"), true);
  assert.equal(chart.axisOf(rsi).id, paneAxis);
  assert.equal(chart.scaleShown(rsiPane), true);
  assert.equal(store.item(rsi).pin, "right");
  lastEntry(undo).undo();
  assert.equal(chart.scaleShown(rsiPane), false);
  lastEntry(undo).redo();
  assert.equal(chart.scaleShown(rsiPane), true);

  assert.equal(ops.pinToScale(ma, "new_left"), true);
  assert.equal(
    chart.scaleShown(CANDLE_PANE_ID),
    true,
    "the price scale keeps the candles"
  );
});

test("the Pin to scale menu marks the scale a new indicator is on, and the chosen pin after a change", () => {
  const { chart, store, undo, ops, ma, rsi } = threePanes();
  const checked = (id: string) =>
    checkedIndicatorPin(chart, chart.indicator(id).paneId, store.item(id).pin);
  assert.equal(store.item(rsi).pin, undefined, "a new indicator stores no pin");
  assert.equal(checked(rsi), "right", "RSI is on its pane's right scale");
  assert.equal(checked(ma), "right", "MA is on the price scale");

  assert.equal(ops.pinToScale(rsi, "new_left"), true);
  assert.equal(checked(rsi), "new_left");
  lastEntry(undo).undo();
  assert.equal(store.item(rsi).pin, "pane_default");
  assert.equal(checked(rsi), "right", "Undo puts RSI back on the right scale");

  assert.equal(ops.pinToScale(rsi, "none"), true);
  assert.equal(checked(rsi), "none");
  assert.equal(ops.pinToScale(rsi, "right"), true);
  assert.equal(checked(rsi), "right");

  const leftScale: YAxisView[] = [
    { id: "left_pane_axis", paneId: "left_pane", position: "left" },
  ];
  assert.equal(
    checkedIndicatorPin({ getYAxes: () => leftScale }, "left_pane", undefined),
    "left",
    "a pane whose own scale is on the left marks Pin to left scale"
  );
});

test("removing the last indicator on a pane's own scale hides it; Undo and a restore keep the scale right", () => {
  const { chart, store, undo, ops, rsi, macd, rsiPane } = threePanes();
  assert.equal(ops.moveToPane(macd, "pane_above"), true);
  assert.equal(ops.pinToScale(macd, "new_left"), true);
  assert.equal(chart.scaleShown(rsiPane), true, "RSI is still on it");

  assert.equal(ops.remove([rsi]), true);
  assert.equal(chart.scaleShown(rsiPane), false);
  lastEntry(undo).undo();
  assert.equal(chart.axisOf(rsi).id, `${rsiPane}_axis`);
  assert.equal(chart.scaleShown(rsiPane), true);

  assert.equal(ops.remove([rsi]), true);
  const restored = new FakeChart();
  indicatorOperations({
    chart: restored,
    store: new MemoryStore(store.items),
    push: () => {},
  }).restore();
  assert.equal(restored.indicator(macd).paneId, rsiPane);
  assert.equal(restored.axisOf(macd).position, "left");
  assert.equal(restored.scaleShown(rsiPane), false);
});

test("Move to new pane below and its undo restore the pane", () => {
  const { chart, store, undo, ops, rsi, rsiPane, macdPane } = threePanes();
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, rsiPane, macdPane]);

  assert.equal(ops.moveToPane(rsi, "new_pane_below"), true);
  const moved = chart.indicator(rsi).paneId;
  assert.notEqual(moved, rsiPane);
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, moved, macdPane]);
  assert.deepEqual(store.item(rsi).paneOptions, { id: moved });

  lastEntry(undo).undo();
  assert.equal(chart.indicator(rsi).paneId, rsiPane);
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, rsiPane, macdPane]);
  assert.deepEqual(store.item(rsi).paneOptions, { id: rsiPane });

  lastEntry(undo).redo();
  assert.equal(chart.indicator(rsi).paneId, moved);
});

test("Move to existing pane above joins that pane and keeps its pin", () => {
  const { chart, store, ops, rsi, macd, rsiPane } = threePanes();
  ops.pinToScale(macd, "new_left");

  assert.equal(ops.moveToPane(macd, "pane_above"), true);
  assert.equal(chart.indicator(macd).paneId, rsiPane);
  assert.equal(chart.indicator(rsi).paneId, rsiPane);
  assert.equal(chart.axisOf(macd).paneId, rsiPane);
  assert.equal(chart.axisOf(macd).position, "left");
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, rsiPane]);
  assert.deepEqual(store.item(macd).paneOptions, { id: rsiPane });
  assert.equal(ops.moveToPane(macd, "pane_below"), false);
});

test("Copy then Paste adds an equal indicator", () => {
  const { chart, store, undo, ops, ma } = threePanes();
  ops.pinToScale(ma, "left");
  const copied = ops.copy(ma);
  assert.ok(copied);
  assert.equal(copied.pane, "candle");

  const pasted = ops.paste(copied);
  assert.equal(pasted, `${ma}_2`);
  assert.ok(pasted !== null);
  assert.equal(lastEntry(undo).label, "Paste MA");
  const source = store.item(ma);
  const copy = store.item(pasted);
  assert.deepEqual(copy.indicator, source.indicator);
  assert.equal(copy.pin, source.pin);
  assert.equal(chart.indicator(pasted).paneId, CANDLE_PANE_ID);
  assert.equal(chart.axisOf(pasted).position, "left");
  assert.deepEqual(chart.indicator(pasted).calcParams, [5, 10]);
});

test("Move pane up and down swap the order of two panes", () => {
  const { chart, store, undo, ops, rsi, macd, rsiPane, macdPane } =
    threePanes();

  assert.equal(ops.movePane(macdPane, "up"), true);
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, macdPane, rsiPane]);
  assert.ok(chart.order(macdPane) < chart.order(rsiPane));
  assert.ok(chart.order(CANDLE_PANE_ID) < chart.order(macdPane));
  assert.equal(lastEntry(undo).label, "Move pane up");
  assert.deepEqual(
    store.items.map(({ id }) => id).filter((id) => id === rsi || id === macd),
    [macd, rsi],
    "a restore creates the panes in the new order"
  );

  lastEntry(undo).undo();
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, rsiPane, macdPane]);

  assert.equal(ops.movePane(rsiPane, "down"), true);
  assert.equal(lastEntry(undo).label, "Move pane down");
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, macdPane, rsiPane]);
  assert.equal(ops.movePane(rsiPane, "down"), false);

  const later = ops.create({
    indicator: { name: "RSI" },
    placement: { kind: "new" },
  });
  assert.ok(later !== null);
  assert.equal(
    paneSequence(chart).at(-1),
    chart.indicator(later).paneId,
    "a pane added after a move still goes to the bottom"
  );
});

test("the price pane's own Move pane up and down move it back above a pane", () => {
  const { chart, undo, ops, rsiPane, macdPane } = threePanes();

  assert.equal(ops.movePane(rsiPane, "up"), true);
  assert.deepEqual(paneSequence(chart), [rsiPane, CANDLE_PANE_ID, macdPane]);

  assert.equal(ops.movePane(CANDLE_PANE_ID, "up"), true);
  assert.equal(lastEntry(undo).label, "Move pane up");
  assert.deepEqual(paneSequence(chart), [CANDLE_PANE_ID, rsiPane, macdPane]);
  assert.equal(ops.movePane(CANDLE_PANE_ID, "up"), false);

  lastEntry(undo).undo();
  assert.deepEqual(paneSequence(chart), [rsiPane, CANDLE_PANE_ID, macdPane]);

  assert.equal(ops.movePane(CANDLE_PANE_ID, "down"), true);
  assert.equal(lastEntry(undo).label, "Move pane down");
  assert.deepEqual(paneSequence(chart), [rsiPane, macdPane, CANDLE_PANE_ID]);
  assert.equal(ops.movePane(CANDLE_PANE_ID, "down"), false);
});

test("Remove pane removes its indicators in one undo entry", () => {
  const { chart, store, undo, ops, ma, rsi, macd, rsiPane, macdPane } =
    threePanes();
  ops.moveToPane(macd, "pane_above");
  const second = ops.create({
    indicator: { name: "MACD" },
    placement: { kind: "new" },
  });
  assert.ok(second !== null);
  const before = store.items.map(({ id }) => id);
  undo.length = 0;

  assert.equal(ops.removePane(rsiPane), true);
  assert.equal(undo.length, 1);
  assert.equal(lastEntry(undo).label, "Remove pane");
  assert.equal(chart.getIndicators({ paneId: rsiPane }).length, 0);
  assert.deepEqual(
    store.items.map(({ id }) => id),
    [ma, second]
  );
  assert.equal(paneSequence(chart).includes(rsiPane), false);

  lastEntry(undo).undo();
  assert.deepEqual(
    store.items.map(({ id }) => id),
    before
  );
  assert.equal(chart.indicator(rsi).paneId, rsiPane);
  assert.equal(chart.indicator(macd).paneId, rsiPane);
  assert.deepEqual(paneSequence(chart), [
    CANDLE_PANE_ID,
    rsiPane,
    chart.indicator(second).paneId,
  ]);
  assert.equal(paneSequence(chart).includes(macdPane), false);
});

test("hide, visual order and maximize change the chart; hide and order are stored", () => {
  const { chart, store, undo, ops, ma, rsi, rsiPane, macdPane } = threePanes();

  assert.equal(ops.setHidden(rsi, true), true);
  assert.equal(chart.indicator(rsi).visible, false);
  assert.equal(store.item(rsi).indicator.visible, false);
  assert.equal(lastEntry(undo).label, "Hide RSI");
  lastEntry(undo).undo();
  assert.equal(chart.indicator(rsi).visible, true);
  assert.equal(store.item(rsi).indicator.visible, true);

  const second = ops.create({
    indicator: { name: "MA", calcParams: [20] },
    placement: { kind: "candle" },
  });
  assert.ok(second !== null);
  assert.equal(ops.setVisualOrder(ma, "front"), true);
  assert.ok(chart.indicator(ma).zLevel > chart.indicator(second).zLevel);
  assert.equal(store.item(ma).zLevel, chart.indicator(ma).zLevel);
  assert.equal(ops.setVisualOrder(ma, "front"), false);

  ops.setPaneState(rsiPane, "maximize");
  ops.setPaneState(macdPane, "maximize");
  assert.equal(
    chart.panes.find(({ id }) => id === rsiPane)?.state,
    "normal",
    "one pane is maximized at a time"
  );
  assert.equal(
    chart.panes.find(({ id }) => id === macdPane)?.state,
    "maximize"
  );

  ops.setLocked(true);
  assert.deepEqual(
    chart.panes.filter(({ dragEnabled }) => dragEnabled).map(({ id }) => id),
    ["x_axis_pane"],
    "every content pane's separator is fixed"
  );
});

test("a collapsed pane hides its drawing until it is expanded or maximized", () => {
  const { chart, ops, rsiPane, macdPane } = threePanes();

  ops.setPaneState(rsiPane, "minimize");
  assert.equal(chart.panes.find(({ id }) => id === rsiPane)?.state, "minimize");
  assert.equal(chart.paneShown(rsiPane), false, "only the legend is left");
  assert.equal(chart.paneShown(macdPane), true);
  assert.equal(chart.paneShown(CANDLE_PANE_ID), true);

  ops.setPaneState(macdPane, "maximize");
  assert.equal(chart.paneShown(macdPane), true);
  assert.equal(
    chart.paneShown(rsiPane),
    false,
    "another pane's maximize keeps the collapsed pane collapsed"
  );
  ops.setPaneState(macdPane, "normal");
  assert.equal(chart.paneShown(rsiPane), false);

  ops.setPaneState(rsiPane, "normal");
  assert.equal(chart.paneShown(rsiPane), true, "expanded");

  ops.setPaneState(CANDLE_PANE_ID, "minimize");
  assert.equal(chart.paneShown(CANDLE_PANE_ID), false);
  ops.setPaneState(CANDLE_PANE_ID, "maximize");
  assert.equal(
    chart.paneShown(CANDLE_PANE_ID),
    true,
    "maximizing a collapsed pane shows it"
  );
});

test("a pane's maximize, restore, collapse and expand are one undo entry each", () => {
  const { chart, ops, undo, rsiPane, macdPane } = threePanes();
  const added = undo.length;

  ops.setPaneState(rsiPane, "maximize");
  assert.equal(lastEntry(undo).label, "Maximize pane");
  ops.setPaneState(macdPane, "maximize");
  assert.equal(lastEntry(undo).label, "Maximize pane");
  lastEntry(undo).undo();
  assert.equal(paneState(chart, macdPane), "normal");
  assert.equal(
    paneState(chart, rsiPane),
    "maximize",
    "the pane it took over from"
  );
  lastEntry(undo).redo();
  assert.equal(paneState(chart, macdPane), "maximize");
  assert.equal(paneState(chart, rsiPane), "normal");

  ops.setPaneState(macdPane, "normal");
  assert.equal(lastEntry(undo).label, "Restore pane");
  ops.setPaneState(rsiPane, "minimize");
  assert.equal(lastEntry(undo).label, "Collapse pane");
  lastEntry(undo).undo();
  assert.equal(paneState(chart, rsiPane), "normal");
  assert.equal(chart.paneShown(rsiPane), true);
  lastEntry(undo).redo();
  assert.equal(paneState(chart, rsiPane), "minimize");
  assert.equal(chart.paneShown(rsiPane), false);
  ops.setPaneState(rsiPane, "normal");
  assert.equal(lastEntry(undo).label, "Expand pane");
  assert.equal(undo.length, added + 5);

  ops.setPaneState(rsiPane, "normal");
  assert.equal(undo.length, added + 5, "no change, no entry");
  ops.setPaneState(macdPane, "minimize");
  ops.setPaneState(CANDLE_PANE_ID, "minimize");
  ops.setPaneState(rsiPane, "minimize");
  assert.equal(paneState(chart, rsiPane), "normal", "the last expanded pane");
  assert.equal(undo.length, added + 7, "the refused collapse has no entry");
});

/** The state of pane `paneId` on the fake chart. */
function paneState(chart: FakeChart, paneId: string) {
  return chart.panes.find(({ id }) => id === paneId)?.state;
}

/** `threePanes` with the price pane and MACD collapsed: RSI is the only expanded pane. */
function rsiLastExpanded() {
  const context = threePanes();
  context.ops.setPaneState(context.macdPane, "minimize");
  context.ops.setPaneState(CANDLE_PANE_ID, "minimize");
  assert.equal(context.chart.paneShown(CANDLE_PANE_ID), false);
  return context;
}

test("the last expanded pane does not collapse; a maximized pane counts as expanded", () => {
  const { chart, ops, rsiPane, macdPane } = rsiLastExpanded();

  ops.setPaneState(rsiPane, "minimize");
  assert.equal(paneState(chart, rsiPane), "normal");
  assert.equal(chart.paneShown(rsiPane), true);

  ops.setPaneState(rsiPane, "maximize");
  ops.setPaneState(rsiPane, "minimize");
  assert.equal(paneState(chart, rsiPane), "maximize");

  ops.setPaneState(macdPane, "normal");
  ops.setPaneState(rsiPane, "minimize");
  assert.equal(paneState(chart, rsiPane), "minimize", "MACD stays expanded");

  const only = setup();
  only.ops.setPaneState(CANDLE_PANE_ID, "minimize");
  assert.equal(
    paneState(only.chart, CANDLE_PANE_ID),
    "normal",
    "the only pane"
  );
});

test("Remove, Remove pane, Move to and an Add's undo that leave only collapsed panes expand the price pane", () => {
  const removed = rsiLastExpanded();
  assert.equal(removed.ops.remove([removed.rsi]), true);
  assert.equal(paneState(removed.chart, CANDLE_PANE_ID), "normal");
  assert.equal(removed.chart.paneShown(CANDLE_PANE_ID), true);
  assert.equal(
    paneState(removed.chart, removed.macdPane),
    "minimize",
    "another collapsed pane stays collapsed"
  );
  lastEntry(removed.undo).undo();
  assert.equal(paneState(removed.chart, removed.rsiPane), "normal");
  assert.equal(paneState(removed.chart, CANDLE_PANE_ID), "normal");

  const maximized = rsiLastExpanded();
  maximized.ops.setPaneState(maximized.rsiPane, "maximize");
  assert.equal(maximized.ops.removePane(maximized.rsiPane), true);
  assert.equal(paneState(maximized.chart, CANDLE_PANE_ID), "normal");
  assert.equal(paneState(maximized.chart, maximized.macdPane), "minimize");

  const joined = rsiLastExpanded();
  assert.equal(joined.ops.moveToPane(joined.rsi, "pane_below"), true);
  assert.equal(joined.chart.indicator(joined.rsi).paneId, joined.macdPane);
  assert.equal(paneState(joined.chart, CANDLE_PANE_ID), "normal");

  const ownPane = rsiLastExpanded();
  assert.equal(ownPane.ops.moveToPane(ownPane.rsi, "new_pane_below"), true);
  assert.equal(
    paneState(ownPane.chart, CANDLE_PANE_ID),
    "minimize",
    "the new pane of the moved indicator is expanded"
  );

  const added = setup();
  added.ops.create({ indicator: { name: "RSI" }, placement: { kind: "new" } });
  added.ops.setPaneState(CANDLE_PANE_ID, "minimize");
  assert.equal(paneState(added.chart, CANDLE_PANE_ID), "minimize");
  const [add] = added.undo;
  assert.ok(add !== undefined);
  assert.equal(add.label, "Add RSI", "the Add's entry, before the collapse's");
  add.undo();
  assert.deepEqual(paneSequence(added.chart), [CANDLE_PANE_ID]);
  assert.equal(paneState(added.chart, CANDLE_PANE_ID), "normal");
  assert.equal(added.chart.paneShown(CANDLE_PANE_ID), true);
});

test("a series taken off from an effect expands the price pane once the effects are done, unless a pane came back", async () => {
  const { chart, ops } = setup();
  // A series that is not stored, in a pane of its own (a PnL line, a compare in a new pane).
  chart.createIndicator({ name: "RSI", id: "series", paneId: "own" }, true);
  ops.setPaneState(CANDLE_PANE_ID, "minimize");

  chart.removeIndicator({ id: "series" });
  keepExpandedPaneAfterEffects(chart);
  chart.createIndicator({ name: "RSI", id: "series", paneId: "moved" }, true);
  await Promise.resolve();
  assert.equal(
    paneState(chart, CANDLE_PANE_ID),
    "minimize",
    "moved to another pane"
  );

  chart.removeIndicator({ id: "series" });
  keepExpandedPaneAfterEffects(chart);
  assert.equal(paneState(chart, CANDLE_PANE_ID), "minimize");
  await Promise.resolve();
  assert.equal(paneState(chart, CANDLE_PANE_ID), "normal", "removed");
  assert.equal(chart.paneShown(CANDLE_PANE_ID), true);
});

test("restore creates the stored indicators in their panes, pins and order", () => {
  const first = threePanes();
  first.ops.pinToScale(first.ma, "none");
  first.ops.movePane(first.macdPane, "up");

  const chart = new FakeChart();
  const store = new MemoryStore(first.store.items);
  indicatorOperations({ chart, store, push: () => {} }).restore();

  assert.deepEqual(paneSequence(chart), [
    CANDLE_PANE_ID,
    first.macdPane,
    first.rsiPane,
  ]);
  assert.equal(chart.indicator(first.ma).paneId, CANDLE_PANE_ID);
  assert.equal(chart.axisOf(first.ma).widget, false);
});

/** The Seasonality projections on the chart: pane, inputs and visibility by id. */
function projections(chart: FakeChart) {
  return chart
    .getIndicators({ name: SEASONALITY_PROJECTION_INDICATOR })
    .map(({ id, paneId, calcParams, visible }) => ({
      id,
      paneId,
      calcParams,
      visible,
    }));
}

/** Seasonality in a pane of its own (as the dialog adds it), with RSI below it. */
function seasonalitySetup() {
  const context = setup();
  const seasonality = context.ops.create({
    indicator: { name: SEASONALITY_INDICATOR },
    placement: { kind: "new" },
  });
  assert.ok(seasonality !== null);
  return { ...context, seasonality };
}

test("Seasonality brings its projection to the price pane with its first two inputs, and only Seasonality is stored", () => {
  const { chart, store, undo, seasonality } = seasonalitySetup();
  assert.notEqual(chart.indicator(seasonality).paneId, CANDLE_PANE_ID);
  assert.deepEqual(projections(chart), [
    {
      id: companionIndicatorId(seasonality),
      paneId: CANDLE_PANE_ID,
      calcParams: [2015, 10],
      visible: true,
    },
  ]);
  assert.deepEqual(
    store.items.map(({ id }) => id),
    [seasonality]
  );

  lastEntry(undo).undo();
  assert.deepEqual(chart.getIndicators(), []);
  lastEntry(undo).redo();
  assert.equal(projections(chart).length, 1);
});

test("Seasonality settings, Hide, interval visibility and Remove change its projection with it, and undo both", () => {
  const { chart, store, undo, ops, seasonality } = seasonalitySetup();
  const companion = companionIndicatorId(seasonality);
  const item = store.item(seasonality);

  ops.update(
    {
      ...item,
      indicator: {
        ...item.indicator,
        calcParams: [2018, 25, 1, 100, 95, 1, 1, 1],
      },
    },
    "Change Seasonality inputs"
  );
  assert.deepEqual(chart.indicator(companion).calcParams, [2018, 25]);
  lastEntry(undo).undo();
  assert.deepEqual(chart.indicator(companion).calcParams, [2015, 10]);

  ops.setHidden(seasonality, true);
  assert.equal(chart.indicator(companion).visible, false);
  lastEntry(undo).undo();
  assert.equal(chart.indicator(companion).visible, true);

  ops.applyVisibility(() => false);
  assert.equal(chart.indicator(companion).visible, false);
  ops.applyVisibility(() => true);
  assert.equal(chart.indicator(companion).visible, true);

  ops.remove([seasonality]);
  assert.deepEqual(chart.getIndicators(), []);
  lastEntry(undo).undo();
  assert.deepEqual(projections(chart), [
    {
      id: companion,
      paneId: CANDLE_PANE_ID,
      calcParams: [2015, 10],
      visible: true,
    },
  ]);
  lastEntry(undo).redo();
  assert.deepEqual(chart.getIndicators(), []);
});

test("Move to, Paste and restore keep one projection for each Seasonality", () => {
  const { chart, store, undo, ops, seasonality } = seasonalitySetup();
  const companion = companionIndicatorId(seasonality);
  ops.setHidden(seasonality, true);

  assert.equal(ops.moveToPane(seasonality, "new_pane_above"), true);
  assert.deepEqual(projections(chart), [
    {
      id: companion,
      paneId: CANDLE_PANE_ID,
      calcParams: [2015, 10],
      visible: false,
    },
  ]);
  lastEntry(undo).undo();
  assert.equal(projections(chart).length, 1);
  lastEntry(undo).redo();
  assert.equal(projections(chart).length, 1);

  const copied = ops.copy(seasonality);
  assert.ok(copied !== null);
  const pasted = ops.paste(copied);
  assert.ok(pasted !== null);
  assert.deepEqual(
    projections(chart).map(({ id }) => id),
    [companion, companionIndicatorId(pasted)]
  );

  const restored = new FakeChart();
  indicatorOperations({
    chart: restored,
    store: new MemoryStore(store.items),
    push: () => {},
  }).restore();
  assert.deepEqual(projections(restored), [
    {
      id: companion,
      paneId: CANDLE_PANE_ID,
      calcParams: [2015, 10],
      visible: false,
    },
    {
      id: companionIndicatorId(pasted),
      paneId: CANDLE_PANE_ID,
      calcParams: [2015, 10],
      visible: false,
    },
  ]);
});

test("the settings preview moves the projection with Seasonality's inputs; other indicators get none", () => {
  const { chart, ops, seasonality } = seasonalitySetup();
  const companion = companionIndicatorId(seasonality);
  chart.overrideIndicator({
    id: seasonality,
    name: SEASONALITY_INDICATOR,
    calcParams: [2020, 40, 1, 100, 95, 1, 1, 1],
    visible: false,
  });
  syncIndicatorCompanion(chart, seasonality);
  assert.deepEqual(chart.indicator(companion).calcParams, [2020, 40]);
  assert.equal(chart.indicator(companion).visible, false);

  const ma = ops.create({
    indicator: { name: "MA" },
    placement: { kind: "candle" },
  });
  assert.ok(ma !== null);
  syncIndicatorCompanion(chart, ma);
  assert.deepEqual(
    chart.getIndicators().map(({ id }) => id),
    [seasonality, companion, ma]
  );
});
