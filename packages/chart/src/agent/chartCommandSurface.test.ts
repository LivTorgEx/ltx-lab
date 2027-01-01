import assert from "node:assert/strict";
import { test } from "node:test";

import type { QuickSearchCommand } from "../components/QuickSearchDialog";
import { newDrawing, newDrawingBase } from "../drawings/serialize";
import { NO_DRAWING_FIELD_TABLES } from "../drawings/settings/fieldTypes";
import type { ChartSettingsIndicator } from "../types/client/chart";
import { CHART_FEATURES_FULL } from "../types/client/features";
import type { UndoHistory } from "../undo/undoContext";
import { parseChartSettings } from "../utils/chart";
import {
  chartCommandRegistry,
  registerChartCommandSurface,
} from "./chartCommandRegistry";
import {
  createChartCommandSurface,
  type ChartCommandSource,
} from "./chartCommandSurface";
import { createChartQuickSearchSlot } from "./chartQuickSearchSlot";

const NO_UNDO: UndoHistory = {
  push: () => undefined,
  undo: () => undefined,
  redo: () => undefined,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
};

/** A chart without bars, drawings or indicators, with the given parts. */
function source(parts: Partial<ChartCommandSource> = {}): ChartCommandSource {
  const settings = parseChartSettings(null);
  return {
    symbolKey: "okx_btc_usdt_swap",
    layoutId: null,
    features: CHART_FEATURES_FULL,
    timeframe: 60,
    settings,
    session: null,
    replay: null,
    undo: NO_UNDO,
    quickSearch: createChartQuickSearchSlot(),
    fieldTables: NO_DRAWING_FIELD_TABLES,
    catalog: () => [],
    bars: () => [],
    visibleRange: () => null,
    locate: {
      paneBox: () => null,
      pixels: () => null,
      shownDrawing: () => null,
      controlBox: () => null,
    },
    liveIndicators: () => [],
    indicatorRows: () => null,
    drawings: () => ({
      session: null,
      barTimes: [],
      barMs: 60_000,
      paneIndicators: [],
      fieldTables: NO_DRAWING_FIELD_TABLES,
    }),
    indicators: {
      operations: null,
      stored: () => [],
      locked: false,
      catalog: () => [],
      add: () => null,
      saveInputs: () => false,
    },
    chartSettings: {
      store: {
        read: () => settings,
        write: () => undefined,
        push: () => undefined,
      },
      features: CHART_FEATURES_FULL,
      intervals: null,
      chartTypes: { priceTickSize: null, replay: false },
      drawings: null,
      templates: { templates: [], update: () => false },
      compare: { symbols: [], chartSymbolKey: "", remember: () => undefined },
    },
    view: {
      chart: null,
      goToAvailable: false,
      hasOlderBars: () => Promise.resolve(false),
      marginRightBars: 10,
      reveal: { current: null },
    },
    screenshot: () => false,
    templates: { load: () => Promise.resolve([]) },
    onDrawingStorageError: () => undefined,
    ...parts,
  };
}

test("Quick search's rows are the commands; running one runs its row", () => {
  const slot = createChartQuickSearchSlot();
  const ran: string[] = [];
  const rows: QuickSearchCommand[] = [
    { id: "lock", label: "Lock", group: "Chart", run: () => ran.push("lock") },
    {
      id: "go_to",
      label: "Go to…",
      group: "Chart",
      disabled: true,
      run: () => ran.push("go_to"),
    },
  ];
  const surface = createChartCommandSurface("chart-a", () =>
    source({ quickSearch: slot })
  );

  assert.deepEqual(surface.commands(), []);
  slot.publish(() => rows);

  assert.deepEqual(
    surface.commands().map(({ id, disabled }) => ({ id, disabled })),
    [
      { id: "lock", disabled: false },
      { id: "go_to", disabled: true },
    ]
  );
  assert.deepEqual(surface.runCommand("lock"), { ok: true, value: {} });
  assert.deepEqual(surface.runCommand("go_to"), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(surface.runCommand("fly"), {
    ok: false,
    code: "unknown_command",
  });
  assert.deepEqual(ran, ["lock"]);
});

test("a toolbar that stops publishing takes its rows away, not a newer toolbar's", () => {
  const slot = createChartQuickSearchSlot();
  const row: QuickSearchCommand = {
    id: "lock",
    label: "Lock",
    group: "Chart",
    run: () => undefined,
  };
  const releaseOld = slot.publish(() => [row]);
  slot.publish(() => [{ ...row, id: "newer" }]);
  releaseOld();

  assert.deepEqual(
    slot.rows().map(({ id }) => id),
    ["newer"]
  );
});

test("undo runs the chart's Undo and returns what it undid", () => {
  const calls: string[] = [];
  const history: UndoHistory = {
    ...NO_UNDO,
    canUndo: true,
    undoLabel: "Create Trendline",
    undo: () => calls.push("undo"),
  };
  const surface = createChartCommandSurface("chart-a", () =>
    source({ undo: history })
  );

  assert.deepEqual(surface.undo("undo"), {
    ok: true,
    value: { label: "Create Trendline" },
  });
  assert.deepEqual(surface.undo("redo"), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(calls, ["undo"]);
});

test("a chart without its snapshot menu takes no snapshot", async () => {
  const taken: string[] = [];
  const shot = (action: string) => {
    taken.push(action);
    return true;
  };
  const off = createChartCommandSurface("chart-a", () =>
    source({
      features: { ...CHART_FEATURES_FULL, screenshot: false },
      screenshot: shot,
    })
  );
  const on = createChartCommandSurface("chart-b", () =>
    source({ screenshot: shot })
  );

  assert.deepEqual(await off.screenshot("download"), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(await on.screenshot("download"), { ok: true, value: {} });
  assert.deepEqual(taken, ["download"]);
});

test("the registry answers for each mounted chart by its settings name", () => {
  const first = createChartCommandSurface("chart-1", () => source());
  const remount = createChartCommandSurface("chart-1", () => source());
  const other = createChartCommandSurface("chart-2", () => source());
  let heard = 0;
  const unsubscribe = chartCommandRegistry.subscribe(() => {
    heard += 1;
  });

  const releaseFirst = registerChartCommandSurface(first);
  const releaseOther = registerChartCommandSurface(other);
  const listed = chartCommandRegistry.list();
  assert.equal(chartCommandRegistry.list(), listed);
  assert.equal(chartCommandRegistry.get("chart-1"), first);

  // A remount that overlaps answers until it goes; then the first one answers again.
  const releaseRemount = registerChartCommandSurface(remount);
  assert.equal(chartCommandRegistry.get("chart-1"), remount);
  assert.deepEqual(chartCommandRegistry.list(), [remount, other]);
  releaseRemount();
  releaseRemount();
  assert.equal(chartCommandRegistry.get("chart-1"), first);

  releaseFirst();
  releaseOther();
  unsubscribe();
  assert.equal(chartCommandRegistry.get("chart-1"), null);
  assert.deepEqual(chartCommandRegistry.list(), []);
  assert.equal(heard, 6);
});

test("the state lists the session's drawings, top first, and what Undo would undo", () => {
  const surface = createChartCommandSurface("chart-a", () =>
    source({
      session: {
        magnet: "weak_magnet",
        drawingsVisible: true,
        drawing: () => null,
        drawingSummaries: [
          {
            id: "d2",
            tool: "horizontalLine",
            label: "Horizontal line",
            pane: { kind: "candle" },
            hidden: false,
            locked: true,
            zIndex: 2,
            group: null,
            selected: false,
          },
          {
            id: "d1",
            tool: "trendLine",
            label: "Trendline",
            pane: { kind: "candle" },
            hidden: true,
            locked: false,
            zIndex: 1,
            group: null,
            selected: true,
          },
        ],
      },
      undo: { ...NO_UNDO, canUndo: true, undoLabel: "Create Trendline" },
    })
  );
  const state = surface.state();

  assert.deepEqual(
    state.drawingSummaries.map(({ id, hidden, locked, selected }) => ({
      id,
      hidden,
      locked,
      selected,
    })),
    [
      { id: "d2", hidden: false, locked: true, selected: false },
      { id: "d1", hidden: true, locked: false, selected: true },
    ]
  );
  assert.equal(state.magnet, "weak_magnet");
  assert.equal(state.undo, "Create Trendline");
  assert.equal(state.redo, null);
  assert.equal(state.replay, null);
  assert.equal(state.visibleRange, null);
});

test("drawing details list the asked drawings the chart has, once each, in the asked order", () => {
  const drawingOf = (id: string, value: number) =>
    newDrawing(
      newDrawingBase({ id, zIndex: 0, updatedAt: 0 }),
      "horizontalRay",
      [{ timestamp: Date.UTC(2026, 0, 1), value }]
    );
  const first = drawingOf("d1", 5);
  const second = drawingOf("d2", 6);
  assert.ok(first !== null && second !== null);
  const stored = new Map([
    ["d1", first],
    ["d2", second],
  ]);
  const surface = createChartCommandSurface("chart-a", () =>
    source({
      session: {
        magnet: "normal",
        drawingsVisible: true,
        drawingSummaries: [],
        drawing: (id) => stored.get(id) ?? null,
      },
    })
  );

  assert.deepEqual(
    surface
      .drawingDetails(["d2", "missing", "d1", "d2"])
      .map(({ id, points }) => ({ id, price: points[0]?.price })),
    [
      { id: "d2", price: 6 },
      { id: "d1", price: 5 },
    ]
  );
});

test("indicator values are read from the chart's live indicator of a stored one", () => {
  const storedIndicator = (
    id: string,
    name: string
  ): ChartSettingsIndicator => ({
    id,
    indicator: { name, calcParams: [3] },
    isStack: false,
  });
  const base = source();
  const surface = createChartCommandSurface("chart-a", () =>
    source({
      bars: () =>
        [0, 1].map((index) => ({
          timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
          open: 10,
          high: 11,
          low: 9,
          close: 10,
        })),
      liveIndicators: () => [
        { id: "atr_1", paneId: "pane_2" },
        { id: "chart_only", paneId: "pane_3" },
      ],
      indicatorRows: (id) =>
        id === "atr_1" || id === "chart_only"
          ? {
              calcParams: [3],
              figures: [{ key: "atr", title: "Atr: " }],
              result: [{ atr: 1.5 }, { atr: 2 }],
            }
          : null,
      indicators: {
        ...base.indicators,
        stored: () => [
          storedIndicator("atr_1", "ATR"),
          storedIndicator("removed_1", "RSI"),
        ],
      },
    })
  );

  assert.deepEqual(surface.indicatorValues("atr_1", null, null), {
    ok: true,
    value: {
      indicator: {
        id: "atr_1",
        name: "ATR",
        label: "ATR",
        calcParams: [3],
        pane: "pane_2",
        hidden: false,
      },
      calcParams: [3],
      figures: [{ key: "atr", title: "Atr" }],
      rows: [
        { time: "2026-01-01T00:00:00.000Z", values: { atr: 1.5 } },
        { time: "2026-01-01T00:01:00.000Z", values: { atr: 2 } },
      ],
    },
  });
  // Only on the chart, or only stored: the chart does not have it as the state lists it.
  assert.deepEqual(surface.indicatorValues("chart_only", null, null), {
    ok: false,
    code: "unknown_indicator",
  });
  assert.deepEqual(surface.indicatorValues("removed_1", null, null), {
    ok: false,
    code: "unknown_indicator",
  });
});
