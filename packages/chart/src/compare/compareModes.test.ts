import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  AxisPosition,
  IndicatorCreate,
  IndicatorFilter,
  YAxisFilter,
  YAxisOverride,
} from "klinecharts";

import type { ChartSettingsCompare } from "../types/client/chart";
import type { UndoEntry } from "../undo/undoStack";
import {
  applyCompareChange,
  changeCompare,
  compareAxisId,
  compareAxisTemplate,
  comparePaneId,
  comparePlacement,
  compareValueText,
  placeCompare,
  unplaceCompare,
  type CompareChange,
  type CompareChart,
  type CompareStore,
} from "./compareModes";
import { newCompare } from "./compareSymbols";

const CANDLE = "candle_pane";
const A = "EXCHANGE#AAA-QUOTE#SWAP";
const B = "EXCHANGE#BBB-QUOTE#SWAP";
const C = "EXCHANGE#CCC-QUOTE#SWAP";
const D = "EXCHANGE#DDD-QUOTE#SWAP";
const E = "EXCHANGE#EEE-QUOTE#SWAP";
const F = "EXCHANGE#FFF-QUOTE#SWAP";

/**
 * A chart that keeps what the compare placement creates, with klinecharts' pane rule: a pane
 * is created for an indicator in an unknown pane and goes with its last indicator.
 */
function placementChart(options: { refuseAxis?: boolean } = {}) {
  const indicators = new Map<string, { paneId: string; yAxisId: string }>();
  const axes = new Map<
    string,
    { paneId: string; position: AxisPosition; name?: string }
  >();
  const panes = new Set<string>([CANDLE]);
  const chart: CompareChart = {
    createIndicator: (value: IndicatorCreate) => {
      const id = value.id ?? value.name;
      const paneId = value.paneId ?? "new_pane";
      panes.add(paneId);
      indicators.set(id, {
        paneId,
        yAxisId: value.yAxisId ?? `${paneId}_default`,
      });
      return id;
    },
    removeIndicator: (filter?: IndicatorFilter) => {
      const id = filter?.id;
      const removed = id !== undefined && indicators.delete(id);
      for (const paneId of [...panes]) {
        if (
          paneId !== CANDLE &&
          ![...indicators.values()].some((entry) => entry.paneId === paneId)
        ) {
          panes.delete(paneId);
        }
      }
      return removed;
    },
    createYAxis: (yAxis: YAxisOverride) => {
      if (options.refuseAxis === true) {
        return null;
      }
      const id = yAxis.id ?? "axis";
      axes.set(id, {
        paneId: yAxis.paneId ?? CANDLE,
        position: yAxis.position ?? "right",
        ...(yAxis.name === undefined ? {} : { name: yAxis.name }),
      });
      return id;
    },
    removeYAxis: (filter: YAxisFilter) =>
      filter.id !== undefined && axes.delete(filter.id),
  };
  return { chart, indicators, axes, panes };
}

/**
 * What the compare lines do when the stored list changes from `before` to `after`: a removed,
 * hidden or re-moded compare leaves its place, a new or re-moded one takes its new place.
 */
function render(
  chart: CompareChart,
  before: readonly ChartSettingsCompare[],
  after: readonly ChartSettingsCompare[],
  position: AxisPosition = "right"
) {
  const drawn = (list: readonly ChartSettingsCompare[], symbolKey: string) =>
    list.find((item) => item.symbolKey === symbolKey && item.visible);
  for (const item of before) {
    const next = drawn(after, item.symbolKey);
    if (item.visible && (next === undefined || next.mode !== item.mode)) {
      unplaceCompare(chart, item.symbolKey);
    }
  }
  for (const item of after) {
    const previous = drawn(before, item.symbolKey);
    if (
      item.visible &&
      (previous === undefined || previous.mode !== item.mode)
    ) {
      placeCompare(
        chart,
        item.symbolKey,
        comparePlacement(item.mode, position, null)
      );
    }
  }
}

function memoryStore(initial: readonly ChartSettingsCompare[] = []) {
  let compare: ChartSettingsCompare[] = [...initial];
  const store: CompareStore = {
    read: () => compare,
    write: (next) => {
      compare = next;
    },
  };
  const entries: UndoEntry[] = [];
  const push = (entry: UndoEntry) => entries.push(entry);
  return { store, entries, push, current: () => compare };
}

function lastEntry(entries: readonly UndoEntry[]): UndoEntry {
  const entry = entries[entries.length - 1];
  assert.ok(entry);
  return entry;
}

test("a New price scale sits opposite the main scale; Same % uses it, New pane gets its own pane", () => {
  assert.deepEqual(comparePlacement("same_percent", "right", 6), {
    kind: "main_scale",
  });
  assert.deepEqual(comparePlacement("new_scale", "right", 6), {
    kind: "own_scale",
    position: "left",
    pricePrecision: 6,
  });
  assert.deepEqual(comparePlacement("new_scale", "left", null), {
    kind: "own_scale",
    position: "right",
    pricePrecision: null,
  });
  assert.deepEqual(comparePlacement("new_pane", "left", 6), {
    kind: "own_pane",
  });
});

test("a New price scale fits the compared symbol's moves: its smallest span is one of its price steps", () => {
  // A 6-decimal compare on a 3-decimal chart symbol: klinecharts hands the axis the chart
  // symbol's precision (3), and this move is far below one of the chart symbol's steps.
  const chartPricePrecision = 3;
  const move = 0.007196 - 0.007161;
  const { chart, axes } = placementChart();
  placeCompare(chart, B, comparePlacement("new_scale", "right", 6));

  const template = compareAxisTemplate(6);
  const minSpan = template.minSpan;
  assert.ok(minSpan);
  assert.equal(axes.get(compareAxisId(B))?.name, template.name);
  assert.equal(minSpan(chartPricePrecision), 0.000001);
  assert.ok(minSpan(chartPricePrecision) < move);
  assert.notEqual(compareAxisTemplate(2).name, template.name);

  // Without the compared symbol's precision the scale keeps the default template.
  placeCompare(chart, C, comparePlacement("new_scale", "right", null));
  assert.equal(axes.get(compareAxisId(C))?.name, undefined);
});

test("a New price scale writes its labels, the crosshair label too, with the compared symbol's decimals", () => {
  // A 6-decimal compare on a 3-decimal chart symbol: klinecharts asks for the crosshair label
  // of a price-pane axis with the chart symbol's precision (3), and for the tick labels with
  // the compare indicator's (6).
  const toText = compareAxisTemplate(6).displayValueToText;
  assert.ok(toText);
  assert.equal(toText(0.00565, 3), "0.005650");
  assert.equal(toText(0.006, 6), "0.006000");
  assert.equal(compareAxisTemplate(2).displayValueToText?.(68.957, 3), "68.96");
});

test("adding a compare creates the scale or pane its mode needs, on the price pane otherwise", () => {
  const { chart, indicators, axes, panes } = placementChart();
  const list = [
    newCompare(A, "same_percent"),
    newCompare(B, "new_scale"),
    newCompare(C, "new_pane"),
  ];

  render(chart, [], list);

  assert.deepEqual(indicators.get(`compare_${A}`), {
    paneId: CANDLE,
    yAxisId: `${CANDLE}_default`,
  });
  assert.deepEqual(indicators.get(`compare_${B}`), {
    paneId: CANDLE,
    yAxisId: compareAxisId(B),
  });
  assert.deepEqual(axes.get(compareAxisId(B)), {
    paneId: CANDLE,
    position: "left",
  });
  assert.equal(indicators.get(`compare_${C}`)?.paneId, comparePaneId(C));
  assert.deepEqual([...panes], [CANDLE, comparePaneId(C)]);
  assert.equal(axes.size, 1);
});

test("a mode change moves the line: its old scale or pane goes, the new one is created", () => {
  const { chart, indicators, axes, panes } = placementChart();
  const start = [newCompare(A, "new_scale")];
  render(chart, [], start);

  const toPane = applyCompareChange(start, {
    kind: "mode",
    symbolKey: A,
    mode: "new_pane",
  });
  render(chart, start, toPane);
  assert.equal(axes.size, 0);
  assert.deepEqual([...panes], [CANDLE, comparePaneId(A)]);
  assert.equal(indicators.get(`compare_${A}`)?.paneId, comparePaneId(A));

  const toSame = applyCompareChange(toPane, {
    kind: "mode",
    symbolKey: A,
    mode: "same_percent",
  });
  render(chart, toPane, toSame);
  assert.deepEqual([...panes], [CANDLE]);
  assert.equal(axes.size, 0);
  assert.equal(indicators.get(`compare_${A}`)?.paneId, CANDLE);
});

test("removing or hiding a compare removes its line with its scale and pane", () => {
  const { chart, indicators, axes, panes } = placementChart();
  const list = [newCompare(A, "new_scale"), newCompare(B, "new_pane")];
  render(chart, [], list);

  const hidden = applyCompareChange(list, {
    kind: "visible",
    symbolKey: A,
    visible: false,
  });
  render(chart, list, hidden);
  assert.equal(indicators.has(`compare_${A}`), false);
  assert.equal(axes.size, 0);

  const removed = applyCompareChange(hidden, { kind: "remove", symbolKey: B });
  render(chart, hidden, removed);
  assert.equal(indicators.size, 0);
  assert.deepEqual([...panes], [CANDLE]);
  assert.deepEqual(
    removed.map((item) => [item.symbolKey, item.visible]),
    [[A, false]]
  );
});

test("Merge all scales into one moves every New price scale compare to the same % scale", () => {
  const { chart, indicators, axes, panes } = placementChart();
  const list = [
    newCompare(A, "new_scale"),
    newCompare(B, "new_scale"),
    newCompare(C, "new_pane"),
    newCompare(D, "same_percent"),
  ];
  render(chart, [], list);
  assert.equal(axes.size, 2);

  const merged = applyCompareChange(list, { kind: "merge_scales" });
  render(chart, list, merged);

  assert.deepEqual(
    merged.map((item) => item.mode),
    ["same_percent", "same_percent", "new_pane", "same_percent"]
  );
  assert.equal(axes.size, 0);
  assert.deepEqual([...panes], [CANDLE, comparePaneId(C)]);
  assert.equal(indicators.get(`compare_${A}`)?.yAxisId, `${CANDLE}_default`);
});

test("a refused scale leaves no line, and a refused line leaves no scale", () => {
  const refused = placementChart({ refuseAxis: true });
  assert.equal(
    placeCompare(refused.chart, A, {
      kind: "own_scale",
      position: "left",
      pricePrecision: 6,
    }),
    null
  );
  assert.equal(refused.indicators.size, 0);

  const removedAxes: (string | undefined)[] = [];
  const failing: CompareChart = {
    createIndicator: () => null,
    removeIndicator: () => false,
    createYAxis: (yAxis) => yAxis.id ?? null,
    removeYAxis: (filter) => {
      removedAxes.push(filter.id);
      return true;
    },
  };
  assert.equal(
    placeCompare(failing, A, {
      kind: "own_scale",
      position: "right",
      pricePrecision: null,
    }),
    null
  );
  assert.deepEqual(removedAxes, [compareAxisId(A)]);
});

test("at most five compares in any mix of modes; a listed symbol is not added twice", () => {
  const changes: CompareChange[] = [
    { kind: "add", symbolKey: A, mode: "same_percent" },
    { kind: "add", symbolKey: B, mode: "new_scale" },
    { kind: "add", symbolKey: C, mode: "new_pane" },
    { kind: "add", symbolKey: D, mode: "new_scale" },
    { kind: "add", symbolKey: E, mode: "new_pane" },
    { kind: "add", symbolKey: F, mode: "same_percent" },
    { kind: "add", symbolKey: A, mode: "new_pane" },
  ];
  const list = changes.reduce<ChartSettingsCompare[]>(
    (current, change) => applyCompareChange(current, change),
    []
  );

  assert.deepEqual(
    list.map((item) => [item.symbolKey, item.mode]),
    [
      [A, "same_percent"],
      [B, "new_scale"],
      [C, "new_pane"],
      [D, "new_scale"],
      [E, "new_pane"],
    ]
  );
  const removed = applyCompareChange(list, { kind: "remove", symbolKey: C });
  assert.equal(
    applyCompareChange(removed, {
      kind: "add",
      symbolKey: F,
      mode: "new_pane",
    }).length,
    5
  );
});

test("undo of an add removes the symbol and redo adds it back in its mode", () => {
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "same_percent"),
  ]);

  assert.equal(
    changeCompare(store, { kind: "add", symbolKey: B, mode: "new_pane" }, push),
    true
  );
  assert.deepEqual(
    current().map((item) => [item.symbolKey, item.mode]),
    [
      [A, "same_percent"],
      [B, "new_pane"],
    ]
  );
  const entry = lastEntry(entries);
  assert.equal(entry.label, "Add compare symbol");

  entry.undo();
  assert.deepEqual(
    current().map((item) => item.symbolKey),
    [A]
  );
  entry.redo();
  assert.deepEqual(current(), [
    newCompare(A, "same_percent"),
    newCompare(B, "new_pane"),
  ]);
});

test("undo of a remove puts the symbol back at its place with its mode, eye and source", () => {
  const b = {
    ...newCompare(B, "new_scale"),
    visible: false,
    priceSource: "low" as const,
  };
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "same_percent"),
    b,
    newCompare(C, "new_pane"),
  ]);

  changeCompare(store, { kind: "remove", symbolKey: B }, push);
  assert.deepEqual(
    current().map((item) => item.symbolKey),
    [A, C]
  );
  const entry = lastEntry(entries);
  assert.equal(entry.label, "Remove compare symbol");

  entry.undo();
  assert.deepEqual(current(), [
    newCompare(A, "same_percent"),
    b,
    newCompare(C, "new_pane"),
  ]);
  entry.redo();
  assert.deepEqual(
    current().map((item) => item.symbolKey),
    [A, C]
  );
});

test("undo of a mode change restores that mode only; later changes of other symbols stay", () => {
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "same_percent"),
    newCompare(B, "same_percent"),
  ]);

  changeCompare(store, { kind: "mode", symbolKey: A, mode: "new_pane" }, push);
  const entry = lastEntry(entries);
  assert.equal(entry.label, "Change compare scale");
  changeCompare(store, { kind: "mode", symbolKey: B, mode: "new_scale" }, push);

  entry.undo();
  assert.deepEqual(
    current().map((item) => [item.symbolKey, item.mode]),
    [
      [A, "same_percent"],
      [B, "new_scale"],
    ]
  );
  entry.redo();
  assert.equal(current()[0]?.mode, "new_pane");
});

test("undo of Merge all scales puts each merged compare back on its own scale", () => {
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "new_scale"),
    newCompare(B, "new_pane"),
    newCompare(C, "new_scale"),
  ]);

  changeCompare(store, { kind: "merge_scales" }, push);
  assert.deepEqual(
    current().map((item) => item.mode),
    ["same_percent", "new_pane", "same_percent"]
  );
  const entry = lastEntry(entries);
  entry.undo();
  assert.deepEqual(
    current().map((item) => item.mode),
    ["new_scale", "new_pane", "new_scale"]
  );
  entry.redo();
  assert.deepEqual(
    current().map((item) => item.mode),
    ["same_percent", "new_pane", "same_percent"]
  );
});

test("the settings dialog's Ok is one undo entry for the mode and the source", () => {
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "same_percent"),
  ]);

  changeCompare(
    store,
    { kind: "settings", symbolKey: A, mode: "new_scale", priceSource: "open" },
    push
  );
  assert.equal(entries.length, 1);
  assert.deepEqual(current(), [
    { symbolKey: A, mode: "new_scale", visible: true, priceSource: "open" },
  ]);
  lastEntry(entries).undo();
  assert.deepEqual(current(), [newCompare(A, "same_percent")]);
});

test("a change that changes nothing writes nothing and pushes no undo entry", () => {
  const { store, entries, push, current } = memoryStore([
    newCompare(A, "new_scale"),
  ]);
  const stored = current();

  assert.equal(
    changeCompare(
      store,
      { kind: "mode", symbolKey: A, mode: "new_scale" },
      push
    ),
    false
  );
  assert.equal(
    changeCompare(store, { kind: "remove", symbolKey: B }, push),
    false
  );
  assert.equal(
    changeCompare(store, { kind: "add", symbolKey: A, mode: "new_pane" }, push),
    false
  );
  assert.equal(entries.length, 0);
  assert.equal(current(), stored);
});

test("the legend shows the change on the same % scale and the price on its own scale", () => {
  const price = (value: number) => value.toFixed(2);
  const value = { price: 2.5, percent: 1.256 };

  assert.equal(compareValueText(value, "same_percent", price), "+1.26%");
  assert.equal(
    compareValueText({ price: 2.5, percent: -0.4 }, "same_percent", price),
    "\u22120.40%"
  );
  assert.equal(
    compareValueText({ price: 2.5, percent: -0.001 }, "same_percent", price),
    "0.00%"
  );
  assert.equal(compareValueText(value, "new_scale", price), "2.50");
  assert.equal(compareValueText(value, "new_pane", price), "2.50");
  assert.equal(
    compareValueText({ price: null, percent: null }, "new_pane", price),
    null
  );
  assert.equal(
    compareValueText({ price: 2.5, percent: null }, "same_percent", price),
    null
  );
});
