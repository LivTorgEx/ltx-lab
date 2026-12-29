import assert from "node:assert/strict";
import { test } from "node:test";

import type { OverlayCreate } from "klinecharts";

import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { DRAWINGS_GROUP_ID } from "../drawings/drawingTools";
import type { TradePositionHistory } from "../types/client/trade";
import { orderHistoryWindow } from "./orderHistoryWindow";
import {
  arrivalZLevels,
  clearOverlayPool,
  createFirstArrival,
  createOverlayPool,
  isFirstArrival,
  markRunFirstView,
  restackForRunArrival,
  runArrivalOn,
  runItemsArrivalCount,
  runLineZLevel,
  syncOverlayPool,
  takeRunArrivalCount,
  type OverlayPoolChart,
  type OverlayPoolLayer,
  type RunArrivalCount,
} from "./overlayPool";
import {
  positionHistoryLayer,
  positionHistorySpans,
  positionHistoryZLevels,
  spansInWindow,
  type PositionHistorySpan,
} from "./positionHistoryOverlay";

const SYMBOL = "exchange#base-quote#swap";
const T0 = Date.UTC(2026, 5, 1, 0, 0, 0);
const MINUTE = 60_000;
/** klinecharts' z-level of the hovered overlay. */
const HOVERED = Number.MAX_SAFE_INTEGER;

type FakeOverlay = {
  id: string;
  name: string;
  groupId: string;
  zLevel: number;
  visible: boolean;
  points: OverlayCreate["points"];
  extendData: OverlayCreate["extendData"];
};

/**
 * A chart that keeps its overlays as klinecharts does where the pool depends on it: a new
 * overlay without a z-level gets the pane's overlay count, and a new `extendData` is merged
 * into the overlay's own (fields it leaves out stay). `order` is the pane's order as klinecharts
 * keeps it: a new overlay goes last, and the order is sorted by z-level (a stable sort) after
 * each create and each z-level change.
 */
function fakeChart() {
  const overlays = new Map<string, FakeOverlay>();
  const order: string[] = [];
  const sortOrder = () =>
    order.sort(
      (a, b) => (overlays.get(a)?.zLevel ?? 0) - (overlays.get(b)?.zLevel ?? 0)
    );
  const calls: {
    create: number;
    created: number;
    override: number;
    remove: number;
    /** The ids the pool gave its new overlays. */
    ids: (string | undefined)[];
  } = { create: 0, created: 0, override: 0, remove: 0, ids: [] };
  let next = 0;
  const chart: OverlayPoolChart = {
    createOverlay(value) {
      calls.create += 1;
      const ids = (Array.isArray(value) ? value : [value]).map((item) => {
        if (typeof item === "string") return null;
        calls.created += 1;
        calls.ids.push(item.id);
        const id = `overlay_${next}`;
        next += 1;
        overlays.set(id, {
          id,
          name: item.name,
          groupId: item.groupId ?? id,
          zLevel: item.zLevel ?? overlays.size,
          visible: item.visible ?? true,
          points: item.points,
          extendData: item.extendData,
        });
        order.push(id);
        return id;
      });
      sortOrder();
      return Array.isArray(value) ? ids : (ids[0] ?? null);
    },
    overrideOverlay(override) {
      const overlay =
        override.id === undefined ? undefined : overlays.get(override.id);
      if (overlay === undefined) return false;
      calls.override += 1;
      const before = overlay.extendData;
      const after = override.extendData;
      overlays.set(overlay.id, {
        ...overlay,
        zLevel: override.zLevel ?? overlay.zLevel,
        visible: override.visible ?? overlay.visible,
        points: override.points ?? overlay.points,
        extendData:
          typeof before === "object" &&
          before !== null &&
          typeof after === "object" &&
          after !== null
            ? { ...before, ...after }
            : (after ?? before),
      });
      if (override.zLevel !== undefined) {
        sortOrder();
      }
      return true;
    },
    removeOverlay(filter) {
      if (filter?.id === undefined) return false;
      calls.remove += 1;
      const at = order.indexOf(filter.id);
      if (at >= 0) {
        order.splice(at, 1);
      }
      return overlays.delete(filter.id);
    },
    getOverlays(filter) {
      return [...overlays.values()].filter(
        (overlay) =>
          (filter.groupId === undefined ||
            overlay.groupId === filter.groupId) &&
          (filter.name === undefined || overlay.name === filter.name)
      );
    },
  };
  const drawnKeys = () =>
    [...overlays.values()]
      .filter((overlay) => overlay.visible)
      .map((overlay) => {
        const data = overlay.extendData;
        return typeof data === "object" &&
          data !== null &&
          "key" in data &&
          typeof data.key === "string"
          ? data.key
          : null;
      })
      .sort();
  /** The names of the pane's overlays in the order klinecharts draws them. */
  const paneOrder = () => order.map((id) => overlays.get(id)?.name ?? id);
  return { chart, overlays, calls, drawnKeys, paneOrder };
}

type Item = { key: string; index: number; note: string | null };
type ItemData = { key: string; note?: string | null };

function items(count: number, from = 0): Item[] {
  return Array.from({ length: count }, (_, offset) => ({
    key: `i-${from + offset}`,
    index: from + offset,
    note: null,
  }));
}

function layerOf(zLevels: ReadonlyMap<string, number>) {
  const layer: OverlayPoolLayer<Item, ItemData> = {
    name: "tradeOrder",
    groupId: "group",
    key: (item) => item.key,
    zLevel: (key) => zLevels.get(key),
    points: (item) => [{ timestamp: T0 + item.index * MINUTE, value: 1 }],
    extendData: (item) => ({ key: item.key, note: item.note }),
  };
  return layer;
}

test("new items take the free overlays before any overlay is created; the rest are created in one call, without ids", () => {
  const { chart, overlays, calls, drawnKeys } = fakeChart();
  const pool = createOverlayPool<Item>();
  const all = items(20);
  const layer = layerOf(arrivalZLevels(all, new Map(), 0, "upper"));

  syncOverlayPool(chart, pool, layer, all.slice(0, 10));
  assert.deepEqual([calls.create, calls.created, calls.override], [1, 10, 0]);
  assert.ok(calls.ids.every((id) => id === undefined));

  // 4 items leave, 6 come: the 4 free overlays are reused and 2 are created.
  syncOverlayPool(chart, pool, layer, all.slice(4, 16));
  assert.deepEqual([calls.create, calls.created, calls.override], [2, 12, 4]);
  assert.equal(overlays.size, 12);
  assert.deepEqual(drawnKeys(), keysOf(all.slice(4, 16)));
});

test("an item that stays keeps its overlay and is not drawn again; a changed one is drawn again with its new data", () => {
  const { chart, overlays, calls } = fakeChart();
  const pool = createOverlayPool<Item>();
  const all = items(5);
  const layer = layerOf(arrivalZLevels(all, new Map(), 0, "upper"));
  syncOverlayPool(chart, pool, layer, all);
  const id = pool.byKey.get("i-2")?.id;

  syncOverlayPool(chart, pool, layer, all);
  assert.equal(calls.override, 0);

  const changed = all.map((item) =>
    item.key === "i-2" ? { ...item, note: "grid" } : item
  );
  syncOverlayPool(chart, pool, layer, changed);
  assert.equal(calls.override, 1);
  assert.equal(pool.byKey.get("i-2")?.id, id);
  assert.deepEqual(id === undefined ? null : overlays.get(id)?.extendData, {
    key: "i-2",
    note: "grid",
  });
});

test("free overlays are hidden, never removed, so the pane keeps its overlay count while the layer is drawn; clearing removes them all", () => {
  const { chart, overlays, calls, drawnKeys } = fakeChart();
  const pool = createOverlayPool<Item>();
  const all = items(30);
  const layer = layerOf(arrivalZLevels(all, new Map(), 0, "upper"));
  syncOverlayPool(chart, pool, layer, all);

  syncOverlayPool(chart, pool, layer, all.slice(0, 3));
  assert.equal(calls.remove, 0);
  assert.equal(overlays.size, 30);
  assert.deepEqual(drawnKeys(), ["i-0", "i-1", "i-2"]);

  // Nothing in view: every overlay is hidden, and the next view reuses them.
  syncOverlayPool(chart, pool, layer, []);
  assert.deepEqual(drawnKeys(), []);
  syncOverlayPool(chart, pool, layer, all.slice(10, 30));
  assert.equal(calls.created, 30);
  assert.deepEqual(drawnKeys(), keysOf(all.slice(10, 30)));

  clearOverlayPool(chart, pool);
  assert.equal(overlays.size, 0);
  assert.equal(pool.slots.length, 0);
  assert.equal(pool.byKey.size, 0);
});

test("a reused overlay takes its new item's z-level and keeps none of the data of the item it drew before", () => {
  const { chart, overlays } = fakeChart();
  const pool = createOverlayPool<Item>();
  const all = [
    { key: "noted", index: 0, note: "grid" },
    { key: "plain", index: 1, note: null },
  ];
  const zLevels = arrivalZLevels(all, new Map(), 4, "upper");
  const layer: OverlayPoolLayer<Item, ItemData> = {
    ...layerOf(zLevels),
    // An item without a note leaves the field unset; the pool's data still names it.
    extendData: (item) => ({
      key: item.key,
      note: item.note === null ? undefined : item.note,
    }),
  };
  syncOverlayPool(chart, pool, layer, all.slice(0, 1));
  const id = pool.byKey.get("noted")?.id;
  assert.ok(id !== undefined);

  syncOverlayPool(chart, pool, layer, all.slice(1));

  assert.equal(pool.byKey.get("plain")?.id, id);
  const overlay = overlays.get(id);
  assert.equal(overlay?.zLevel, zLevels.get("plain"));
  assert.deepEqual(overlay?.extendData, { key: "plain", note: undefined });
});

test("an overlay klinecharts holds as hovered is hidden but not given to another item until its hover ends", () => {
  const { chart, overlays, calls, drawnKeys } = fakeChart();
  const pool = createOverlayPool<Item>();
  const all = items(4);
  const layer = layerOf(arrivalZLevels(all, new Map(), 0, "upper"));
  syncOverlayPool(chart, pool, layer, all.slice(0, 1));
  const hovered = pool.byKey.get("i-0")?.id;
  assert.ok(hovered !== undefined);
  const overlay = overlays.get(hovered);
  assert.ok(overlay !== undefined);
  overlays.set(hovered, { ...overlay, zLevel: HOVERED });

  // The hovered fill scrolls away under the pointer.
  syncOverlayPool(chart, pool, layer, all.slice(1, 2));
  assert.equal(overlays.get(hovered)?.visible, false);
  assert.equal(overlays.get(hovered)?.zLevel, HOVERED);
  assert.notEqual(pool.byKey.get("i-1")?.id, hovered);
  assert.equal(calls.created, 2);

  // The hover ended (klinecharts gave the overlay its z-level back): the overlay is reused.
  overlays.set(hovered, { ...overlay, visible: false });
  syncOverlayPool(chart, pool, layer, all.slice(2, 4));
  assert.equal(calls.created, 2);
  assert.equal(pool.byKey.get("i-2")?.id, hovered);
  assert.deepEqual(drawnKeys(), ["i-2", "i-3"]);
  assert.equal(overlays.size, 2);
});

test("an item listed twice is drawn once, with its last listing", () => {
  const { chart, overlays, drawnKeys } = fakeChart();
  const pool = createOverlayPool<Item>();
  const layer = layerOf(new Map());
  const twice = (note: string): Item[] => [
    { key: "same", index: 0, note: null },
    { key: "other", index: 1, note: null },
    { key: "same", index: 0, note },
  ];
  syncOverlayPool(chart, pool, layer, twice("first"));
  assert.equal(overlays.size, 2);
  assert.deepEqual(drawnKeys(), ["other", "same"]);
  const id = pool.byKey.get("same")?.id;
  assert.deepEqual(id === undefined ? null : overlays.get(id)?.extendData, {
    key: "same",
    note: "first",
  });

  // Again on a free overlay.
  syncOverlayPool(chart, pool, layer, []);
  syncOverlayPool(chart, pool, layer, twice("second").slice(0, 1));
  syncOverlayPool(chart, pool, layer, twice("second"));
  assert.equal(overlays.size, 2);
  const again = pool.byKey.get("same")?.id;
  assert.deepEqual(
    again === undefined ? null : overlays.get(again)?.extendData,
    {
      key: "same",
      note: "second",
    }
  );
});

test("a layer that arrives in the upper band stacks above one that arrives in the lower band with the same overlay count, and both stay under the next overlay", () => {
  const lower = arrivalZLevels(items(500), new Map(), 12, "lower");
  const upper = arrivalZLevels(items(3), new Map(), 12, "upper");
  const lowerLevels = [...lower.values()];
  const upperLevels = [...upper.values()];
  assert.ok(Math.max(...lowerLevels) < Math.min(...upperLevels));
  assert.ok(lowerLevels.every((level) => level > 11));
  assert.ok(upperLevels.every((level) => level < 12));
  // In their items' order, and kept when the items come again with more overlays in the pane.
  assert.deepEqual(
    upperLevels,
    [...upperLevels].sort((a, b) => a - b)
  );
  const again = arrivalZLevels(items(4), upper, 40, "upper");
  assert.deepEqual([...again.values()].slice(0, 3), upperLevels);
  const late = again.get("i-3") ?? Number.NaN;
  assert.ok(late > 39.5 && late < 40);
});

const PANE = "candle_pane";

/**
 * The pane's overlays in the order klinecharts draws them: sorted by z-level, and at the same
 * z-level in the order they were created (the later one draws over the earlier one).
 */
function drawOrder(overlays: ReadonlyMap<string, FakeOverlay>): string[] {
  return [...overlays.values()]
    .sort((a, b) => a.zLevel - b.zLevel)
    .map((overlay) => overlay.name);
}

/** Saved drawings restored at their list places 0 to `count - 1` (their z-levels). */
function restoreDrawings(chart: OverlayPoolChart, count: number): void {
  chart.createOverlay(
    Array.from({ length: count }, (_, zIndex) => ({
      name: `drawing-${zIndex}`,
      groupId: DRAWINGS_GROUP_ID,
      zLevel: zIndex,
      points: [],
    }))
  );
}

/** The overlays of a run's spans or fills (`kind`) at their z-levels. */
function drawItems(
  chart: OverlayPoolChart,
  kind: "span" | "fill",
  zLevels: ReadonlyMap<string, number>
): void {
  chart.createOverlay(
    [...zLevels].map(([key, zLevel]) => ({
      name: `${kind}-${key}`,
      groupId:
        kind === "span"
          ? TRADING_OVERLAY_GROUPS.positionHistory
          : TRADING_OVERLAY_GROUPS.orderHistory,
      zLevel,
      points: [],
    }))
  );
}

/**
 * The overlays a chart draws once its bars came, in that order: the session breaks (an
 * overlay of its own, with klinecharts' z-level), the saved drawings restored at their list
 * places 0 to `drawings - 1`, and `levels` price-axis levels (klinecharts' z-level).
 */
function barsArrive(
  chart: OverlayPoolChart,
  drawings: number,
  levels: number
): void {
  chart.createOverlay({ name: "session-breaks", points: [] });
  restoreDrawings(chart, drawings);
  for (let level = 0; level < levels; level += 1) {
    chart.createOverlay({ name: `level-${level}`, points: [] });
  }
}

/** `existing` overlays the pane held when the chart took the run (an alert, a forecast). */
function existingOverlays(chart: OverlayPoolChart, existing: number): void {
  for (let overlay = 0; overlay < existing; overlay += 1) {
    chart.createOverlay({ name: `existing-${overlay}`, points: [] });
  }
}

/**
 * A run shown from the chart's mount, as when its layers mounted with the chart: in their
 * effect order (open position lines, spans in the lower band, fills in the upper band) before
 * the chart had bars. The lines are drawn at once; the spans and fills get their z-levels and
 * are drawn once the bars came.
 */
function drawRunBeforeBars(
  chart: OverlayPoolChart,
  lines: number,
  drawings: number,
  levels: number
): void {
  for (let line = 0; line < lines; line += 1) {
    chart.createOverlay({
      name: `line-${line}`,
      groupId: TRADING_OVERLAY_GROUPS.positions,
      points: [],
    });
  }
  const count = chart.getOverlays({ paneId: PANE }).length;
  const spans = arrivalZLevels(items(2), new Map(), count, "lower");
  const fills = arrivalZLevels(items(3), new Map(), count, "upper");
  barsArrive(chart, drawings, levels);
  drawItems(chart, "span", spans);
  drawItems(chart, "fill", fills);
}

/**
 * The same run with its layers mounted one painted frame after the chart: the count is taken
 * where they mounted with the chart, before the bars; the bars come with their overlays; then
 * each layer draws in its effect, its first items at the taken count.
 */
function drawRunAfterBars(
  chart: OverlayPoolChart,
  lines: number,
  drawings: number,
  levels: number
): void {
  const taken = takeRunArrivalCount(chart, PANE);
  barsArrive(chart, drawings, levels);
  const shown = runArrivalOn(taken, chart);
  assert.ok(shown !== null);
  for (let line = 0; line < lines; line += 1) {
    chart.createOverlay({
      name: `line-${line}`,
      groupId: TRADING_OVERLAY_GROUPS.positions,
      points: [],
      zLevel: runLineZLevel(shown, line),
    });
  }
  const afterLines = { ...shown, lines };
  drawItems(
    chart,
    "span",
    arrivalZLevels(
      items(2),
      new Map(),
      runItemsArrivalCount(afterLines),
      "lower"
    )
  );
  drawItems(
    chart,
    "fill",
    arrivalZLevels(
      items(3),
      new Map(),
      runItemsArrivalCount(afterLines),
      "upper"
    )
  );
}

/** The run's overlays and the saved drawings in the order klinecharts draws them. */
function runAndDrawings(overlays: ReadonlyMap<string, FakeOverlay>): string[] {
  return drawOrder(overlays).filter((name) =>
    /^(line|span|fill|drawing)-/.test(name)
  );
}

test("a run shown from mount whose layers mount after the bars and their overlays came stacks among the saved drawings as when its layers mounted before the bars", () => {
  [0, 1].forEach((existing) => {
    [0, 1, 2].forEach((lines) => {
      [1, 3].forEach((drawings) => {
        [0, 2].forEach((levels) => {
          const label = `${existing} existing, ${lines} lines, ${drawings} drawings, ${levels} levels`;
          const before = fakeChart();
          existingOverlays(before.chart, existing);
          drawRunBeforeBars(before.chart, lines, drawings, levels);

          const after = fakeChart();
          existingOverlays(after.chart, existing);
          drawRunAfterBars(after.chart, lines, drawings, levels);

          assert.deepEqual(
            runAndDrawings(after.overlays),
            runAndDrawings(before.overlays),
            label
          );
          if (lines === 0) {
            // Without an open line, every overlay keeps its place: the session breaks and
            // levels too.
            assert.deepEqual(
              drawOrder(after.overlays),
              drawOrder(before.overlays),
              label
            );
          }
        });
      });
    });
  });

  // Session breaks and 2 levels came with the bars, no open position: every drawing draws
  // over the whole run.
  const { chart, overlays } = fakeChart();
  drawRunAfterBars(chart, 0, 3, 2);
  assert.deepEqual(runAndDrawings(overlays), [
    "span-i-0",
    "span-i-1",
    "fill-i-0",
    "fill-i-1",
    "fill-i-2",
    "drawing-0",
    "drawing-1",
    "drawing-2",
  ]);
});

test("a count taken on another chart, or none, gives a run's layers no count", () => {
  const first = fakeChart();
  const second = fakeChart();
  const taken = takeRunArrivalCount(first.chart, PANE);
  assert.equal(runArrivalOn(taken, first.chart), taken);
  assert.equal(runArrivalOn(taken, second.chart), null);
  assert.equal(runArrivalOn(null, first.chart), null);
  assert.equal(runArrivalOn(undefined, first.chart), null);
});

test("a run that comes to a chart with saved drawings draws over all of them, its fills over its spans", () => {
  const { chart, overlays } = fakeChart();
  barsArrive(chart, 3, 0);
  chart.createOverlay({
    name: "line-0",
    groupId: TRADING_OVERLAY_GROUPS.positions,
    points: [],
  });
  drawItems(
    chart,
    "span",
    arrivalZLevels(items(2), new Map(), overlays.size, "lower")
  );
  drawItems(
    chart,
    "fill",
    arrivalZLevels(items(3), new Map(), overlays.size, "upper")
  );
  assert.deepEqual(runAndDrawings(overlays), [
    "drawing-0",
    "drawing-1",
    "drawing-2",
    "line-0",
    "span-i-0",
    "span-i-1",
    "fill-i-0",
    "fill-i-1",
    "fill-i-2",
  ]);
});

/** What the candle pane of a chart that shows a run from its mount gets. */
type FromMount = {
  /** Overlays the pane held when the chart took the run (an alert, a forecast). */
  existing: number;
  /** The run's open position lines. */
  lines: number;
  sessionBreaks: boolean;
  /** The list places (z-levels) of the saved drawings. */
  drawings: readonly number[];
  /** Price levels drawn before the bars came (a cached previous day close). */
  earlyLevels: number;
  /** Price levels of the first view with bars (high and low). */
  viewLevels: number;
};

/** The run's spans and fills; all of them are in the first view. */
const FROM_MOUNT_SPANS = 2;
const FROM_MOUNT_FILLS = 3;

function levelNames(kind: "early" | "view", count: number): string[] {
  return Array.from({ length: count }, (_, level) => `level-${kind}-${level}`);
}

/** The session breaks and the price levels of `from`: the overlays a run's arrival restacks. */
function restackedNames(from: FromMount): string[] {
  return [
    ...(from.sessionBreaks ? ["session-breaks"] : []),
    ...levelNames("early", from.earlyLevels),
    ...levelNames("view", from.viewLevels),
  ];
}

/** Price levels named `names`, with klinecharts' z-level. */
function drawLevels(chart: OverlayPoolChart, names: readonly string[]): void {
  names.forEach((name) => chart.createOverlay({ name, points: [] }));
}

/**
 * The bars came: the session breaks draw with them (klinecharts' z-level), then the saved
 * drawings restore from storage at their list places.
 */
function barsCame(chart: OverlayPoolChart, from: FromMount): void {
  if (from.sessionBreaks) {
    chart.createOverlay({ name: "session-breaks", points: [] });
  }
  chart.createOverlay(
    from.drawings.map((zIndex) => ({
      name: `drawing-${zIndex}`,
      groupId: DRAWINGS_GROUP_ID,
      zLevel: zIndex,
      points: [],
    }))
  );
}

/**
 * The run as when its layers mounted with the chart. Their first effects come before the bars:
 * the lines, and the z-levels of the spans and fills. Then the early levels, the bars, and the
 * first view frame with bars: the spans and fills, then the levels of that view.
 */
function showRunWithChart(chart: OverlayPoolChart, from: FromMount): void {
  existingOverlays(chart, from.existing);
  for (let line = 0; line < from.lines; line += 1) {
    chart.createOverlay({
      name: `line-${line}`,
      groupId: TRADING_OVERLAY_GROUPS.positions,
      points: [],
    });
  }
  const count = chart.getOverlays({ paneId: PANE }).length;
  const spans = arrivalZLevels(
    items(FROM_MOUNT_SPANS),
    new Map(),
    count,
    "lower"
  );
  const fills = arrivalZLevels(
    items(FROM_MOUNT_FILLS),
    new Map(),
    count,
    "upper"
  );
  drawLevels(chart, levelNames("early", from.earlyLevels));
  barsCame(chart, from);
  drawItems(chart, "span", spans);
  drawItems(chart, "fill", fills);
  drawLevels(chart, levelNames("view", from.viewLevels));
}

/**
 * The run's layers draw their first items at `taken`, in their effect order (lines, spans,
 * fills; the spans and fills only with bars), and the run's arrival restacks `names`.
 */
function layersArrive(
  chart: OverlayPoolChart,
  taken: RunArrivalCount | null,
  lines: number,
  withBars: boolean,
  names: readonly string[]
): {
  arrived: RunArrivalCount;
  spans: Map<string, number>;
  fills: Map<string, number>;
} {
  const shown = runArrivalOn(taken, chart);
  assert.ok(shown !== null);
  for (let line = 0; line < lines; line += 1) {
    chart.createOverlay({
      name: `line-${line}`,
      groupId: TRADING_OVERLAY_GROUPS.positions,
      points: [],
      zLevel: runLineZLevel(shown, line),
    });
  }
  const afterLines = { ...shown, lines };
  const spans = arrivalZLevels(
    items(FROM_MOUNT_SPANS),
    new Map(),
    runItemsArrivalCount(afterLines),
    "lower"
  );
  const fills = arrivalZLevels(
    items(FROM_MOUNT_FILLS),
    new Map(),
    runItemsArrivalCount(afterLines),
    "upper"
  );
  let arrived = afterLines;
  if (withBars) {
    drawItems(chart, "span", spans);
    drawItems(chart, "fill", fills);
    arrived = { ...afterLines, spans: spans.size, fills: fills.size };
  }
  restackForRunArrival(chart, arrived, PANE, names);
  return { arrived, spans, fills };
}

/**
 * The run with its layers mounted one painted frame after the chart, the bars from the cache:
 * the count is taken, the early levels and the bars come, the first view frame is marked and
 * its levels drawn, then the layers draw.
 */
function showRunAfterBars(
  chart: OverlayPoolChart,
  from: FromMount
): RunArrivalCount {
  existingOverlays(chart, from.existing);
  let taken: RunArrivalCount | null = takeRunArrivalCount(chart, PANE);
  drawLevels(chart, levelNames("early", from.earlyLevels));
  barsCame(chart, from);
  taken = markRunFirstView(taken, chart, PANE);
  drawLevels(chart, levelNames("view", from.viewLevels));
  return layersArrive(chart, taken, from.lines, true, restackedNames(from))
    .arrived;
}

/**
 * The same with bars that come after the layers drew (from the network): the layers draw their
 * lines before the bars and their spans and fills in the first view frame, as when they mounted
 * with the chart.
 */
function showRunBeforeBars(chart: OverlayPoolChart, from: FromMount): void {
  existingOverlays(chart, from.existing);
  const taken = takeRunArrivalCount(chart, PANE);
  drawLevels(chart, levelNames("early", from.earlyLevels));
  const { spans, fills } = layersArrive(
    chart,
    taken,
    from.lines,
    false,
    restackedNames(from)
  );
  barsCame(chart, from);
  drawItems(chart, "span", spans);
  drawItems(chart, "fill", fills);
  drawLevels(chart, levelNames("view", from.viewLevels));
}

/** Whether an overlay whose name starts with `prefix` is at the z-level of a drawing. */
function tiesWithDrawing(
  overlays: ReadonlyMap<string, FakeOverlay>,
  prefix: string
): boolean {
  const all = [...overlays.values()];
  const drawings = new Set(
    all
      .filter((overlay) => overlay.name.startsWith("drawing-"))
      .map((overlay) => overlay.zLevel)
  );
  return all.some(
    (overlay) => overlay.name.startsWith(prefix) && drawings.has(overlay.zLevel)
  );
}

test("session breaks and price levels that came before the layers of a run shown from mount stack as when the layers mounted with the chart: over the run's lines, spans and fills, and among the drawings as then", () => {
  const ties = { sessionBreaks: 0, early: 0, view: 0 };
  [0, 1].forEach((existing) => {
    [0, 1, 2].forEach((lines) => {
      [false, true].forEach((sessionBreaks) => {
        [
          [0, 1, 2],
          [1, 7],
          [2, 6, 9],
          [3, 10],
        ].forEach((drawings) => {
          [0, 1].forEach((earlyLevels) => {
            [0, 2].forEach((viewLevels) => {
              const from: FromMount = {
                existing,
                lines,
                sessionBreaks,
                drawings,
                earlyLevels,
                viewLevels,
              };
              const label = JSON.stringify(from);
              const before = fakeChart();
              showRunWithChart(before.chart, from);
              const cached = fakeChart();
              showRunAfterBars(cached.chart, from);
              const network = fakeChart();
              showRunBeforeBars(network.chart, from);

              assert.deepEqual(
                cached.paneOrder(),
                before.paneOrder(),
                `bars from the cache: ${label}`
              );
              assert.deepEqual(
                network.paneOrder(),
                before.paneOrder(),
                `bars after the layers: ${label}`
              );
              const order = cached.paneOrder();
              const lastRunOverlay = Math.max(
                ...order.flatMap((name, at) =>
                  /^(line|span|fill)-/.test(name) ? [at] : []
                )
              );
              restackedNames(from).forEach((name) => {
                assert.ok(
                  order.indexOf(name) > lastRunOverlay,
                  `${name} over the run: ${label}`
                );
              });
              if (tiesWithDrawing(before.overlays, "session-breaks")) {
                ties.sessionBreaks += 1;
              }
              if (tiesWithDrawing(before.overlays, "level-early-")) {
                ties.early += 1;
              }
              if (tiesWithDrawing(before.overlays, "level-view-")) {
                ties.view += 1;
              }
            });
          });
        });
      });
    });
  });
  // Cases where a drawing is at the z-level of a session break or a level: klinecharts' order
  // at one z-level decides there.
  assert.ok(ties.sessionBreaks > 0, "a drawing at the session breaks");
  assert.ok(ties.early > 0, "a drawing at an early level");
  assert.ok(ties.view > 0, "a drawing at a level of the first view");

  // The bug's case: two open lines, session breaks, high and low, three drawings.
  const { chart, paneOrder } = fakeChart();
  showRunAfterBars(chart, {
    existing: 0,
    lines: 2,
    sessionBreaks: true,
    drawings: [0, 1, 2],
    earlyLevels: 0,
    viewLevels: 2,
  });
  assert.deepEqual(paneOrder(), [
    "line-0",
    "drawing-0",
    "line-1",
    "drawing-1",
    "span-i-0",
    "span-i-1",
    "fill-i-0",
    "fill-i-1",
    "fill-i-2",
    "session-breaks",
    "drawing-2",
    "level-view-0",
    "level-view-1",
  ]);
});

test("a second run of the layers' effects moves the restacked overlays no further", () => {
  const from: FromMount = {
    existing: 1,
    lines: 2,
    sessionBreaks: true,
    drawings: [3, 10],
    earlyLevels: 1,
    viewLevels: 2,
  };
  const { chart, overlays, paneOrder } = fakeChart();
  const arrived = showRunAfterBars(chart, from);
  const order = paneOrder();
  const zLevels = [...overlays.values()].map((overlay) => overlay.zLevel);
  restackForRunArrival(chart, arrived, PANE, restackedNames(from));
  assert.deepEqual(paneOrder(), order);
  assert.deepEqual(
    [...overlays.values()].map((overlay) => overlay.zLevel),
    zLevels
  );
});

test("the first view frame is marked once, on the chart the count was taken on", () => {
  const first = fakeChart();
  const second = fakeChart();
  const taken = takeRunArrivalCount(first.chart, PANE);
  assert.equal(taken.viewIds, null);
  assert.equal(markRunFirstView(taken, second.chart, PANE), taken);
  assert.equal(markRunFirstView(null, first.chart, PANE), null);
  first.chart.createOverlay({ name: "session-breaks", points: [] });
  const marked = markRunFirstView(taken, first.chart, PANE);
  assert.ok(marked !== null && marked.viewIds !== null);
  assert.equal(marked.viewIds.size, 1);
  first.chart.createOverlay({ name: "level-view-0", points: [] });
  assert.equal(markRunFirstView(marked, first.chart, PANE), marked);
});

test("a layer's first items stay its first arrival through a second run of its effect with them, and not once other items came", () => {
  const first = items(2);
  const other = items(3);
  const arrival = createFirstArrival<readonly Item[]>();
  assert.equal(isFirstArrival(arrival, first), true);
  // StrictMode runs the effect again with the same items.
  assert.equal(isFirstArrival(arrival, first), true);
  assert.equal(isFirstArrival(arrival, other), false);
  // The first items again (a Display row switched off and on) are no first arrival.
  assert.equal(isFirstArrival(arrival, first), false);

  // A layer whose first items were none (its Display row off) has its first arrival over when
  // the row comes on.
  const none: readonly Item[] = [];
  const offFirst = createFirstArrival<readonly Item[]>();
  assert.equal(isFirstArrival(offFirst, none), true);
  assert.equal(isFirstArrival(offFirst, first), false);
});

function closed(index: number): TradePositionHistory {
  return {
    position_id: `p-${index}`,
    symbol_key: SYMBOL,
    position_side: "long",
    quantity: 1,
    entry_price: 100,
    exit_price: 101,
    open_at: T0 + index * 10 * MINUTE,
    closed_at: T0 + (index * 10 + 5) * MINUTE,
    exit_type: null,
    fee: 0,
    realized_profit: 1,
    cost: 100,
  };
}

test("a pan across 5,000 closed positions draws the spans of each view with no more overlays than one view needs", () => {
  const positions = Array.from({ length: 5_000 }, (_, index) => closed(index));
  const bars = Array.from({ length: 50_000 }, (_, index) => ({
    timestamp: T0 + index * MINUTE,
  }));
  const spans = positionHistorySpans(positions, SYMBOL);
  const layer = positionHistoryLayer(
    positionHistoryZLevels(spans, new Map(), 0)
  );
  const { chart, overlays, calls } = fakeChart();
  const pool = createOverlayPool<PositionHistorySpan>();
  let most = 0;
  for (let end = 50_000; end > 300; end -= 150) {
    const span = orderHistoryWindow(
      { realFrom: end - 300, realTo: end },
      bars,
      MINUTE
    );
    assert.ok(span !== null);
    const shown = spansInWindow(spans, span);
    most = Math.max(most, shown.length);
    syncOverlayPool(chart, pool, layer, shown);
  }
  assert.ok(most > 0);
  assert.equal(overlays.size, most);
  assert.equal(calls.remove, 0);
  // The last view, bars 50 to 350 and 2 bars on each side, reaches spans 5 (minutes 50 to 55)
  // to 35 (minutes 350 to 355).
  assert.deepEqual(
    [...pool.byKey.keys()].sort(),
    spans
      .slice(5, 36)
      .map(({ key }) => key)
      .sort()
  );
});

function keysOf(list: readonly Item[]) {
  return list.map(({ key }) => key).sort();
}
