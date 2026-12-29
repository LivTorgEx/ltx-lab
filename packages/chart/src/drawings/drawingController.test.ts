import assert from "node:assert/strict";
import { test } from "node:test";
import {
  utils,
  type ActionCallback,
  type ActionType,
  type ConvertFilter,
  type Coordinate,
  type IndicatorFilter,
  type KLineData,
  type OverlayFilter,
  type Point,
} from "klinecharts";

import type { CopiedIndicator } from "../indicators/indicatorOperations";
import type { ChartSettingsDrawings } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";
import type { UndoEntry } from "../undo/undoStack";
import { createChartClipboard, type ChartClipboard } from "./drawingClipboard";
import {
  createDrawingController,
  hideOptionPatch,
  lockOptionPatch,
  nextTableCell,
  NOTHING_TO_PASTE,
  removeObjectsLabel,
  ZOOM_OVERLAY_NAME,
  ZOOM_PRESS_OVERLAY_NAME,
  type DrawingControllerCallbacks,
  type DrawingControllerChart,
  type DrawingControllerEvent,
  type DrawingControllerIndicator,
  type DrawingControllerOptions,
  type DrawingControllerOverlay,
} from "./drawingController";
import { DRAWING_DEFAULTS } from "./drawingDefaults";
import { drawingCommandLabel } from "./drawingHistory";
import { DEFAULT_DRAWINGS } from "./drawingSettings";
import { DRAWING_TOOL_DEFINITIONS } from "./drawingTools";
import { barsPatternWithSnapshot } from "./geometry/forecasting";
import {
  intervalVisibilityPreset,
  timeframeVisibilityInterval,
} from "./intervalVisibility";
import type { ModifierKeyState } from "./modifierKeys";
import {
  drawingOverlayData,
  drawingShape,
  newDrawing,
  newDrawingBase,
} from "./serialize";
import { ANNOTATION_FIELD_TABLES } from "./settings/annotationsFields";
import {
  commitDrawingSettings,
  drawingWithTool,
  placedDrawingSettingsTab,
  previewDrawingSettings,
  type DrawingFieldTable,
} from "./settings/fieldTypes";
import { LINE_FIELD_TABLES } from "./settings/linesFields";
import {
  createTransientDrawingRegistry,
  type TransientDrawingRegistry,
} from "./transientDrawings";
import type {
  ChartDrawingPoint,
  Drawing,
  DrawingBase,
  DrawingStorage,
  DrawingTool,
  GlyphTool,
} from "./types";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const OTHER_SYMBOL = "EXCHANGE#OTHER-QUOTE#SWAP";
const MINUTE = 60_000;
/** Fake pixel scale: 10 px per bar, 1 px per price unit (y grows downwards). */
const BAR_PX = 10;
const TOP = 1000;

type FakeOverlay = {
  options: DrawingControllerOverlay;
  paneId: string;
  currentStep: number;
  points: Array<Partial<Point>>;
};

function matches(overlay: FakeOverlay, filter: OverlayFilter = {}): boolean {
  const { id, groupId, name } = overlay.options;
  return (
    (filter.id === undefined || filter.id === id) &&
    (filter.groupId === undefined || filter.groupId === groupId) &&
    (filter.name === undefined || filter.name === name) &&
    (filter.paneId === undefined || filter.paneId === overlay.paneId)
  );
}

function barIndex(point: Partial<Point>): number {
  return point.dataIndex ?? (point.timestamp ?? Number.NaN) / MINUTE;
}

type DragOptions = {
  /** The figure pressed: a point handle, a derived handle or the body (none). */
  figure?: string;
  /** Bars and price the pointer moves. */
  bars: number;
  value: number;
};

/** The klinecharts behaviour the drawings rely on, without a canvas. */
class FakeChart implements DrawingControllerChart {
  readonly id = "chart_a";
  readonly overlays = new Map<string, FakeOverlay>();
  readonly removed: string[] = [];
  indicators: DrawingControllerIndicator[] = [];
  barSpace = 10;
  readonly scrolledTo: number[] = [];
  private data: KLineData[] = [];
  /** The clicked overlay's id; the engine keeps it through a removal and matches it by id. */
  private clickedId: string | null = null;
  private hoveredId: string | null = null;
  private readonly actions = new Map<ActionType, Set<ActionCallback>>();

  getOverlays(filter?: OverlayFilter) {
    return [...this.overlays.values()]
      .filter((overlay) => matches(overlay, filter))
      .map(({ options, currentStep }) => ({
        id: options.id ?? "",
        currentStep,
        needDefaultPointFigure: options.needDefaultPointFigure ?? false,
        needDefaultXAxisFigure: options.needDefaultXAxisFigure ?? false,
        needDefaultYAxisFigure: options.needDefaultYAxisFigure ?? false,
      }));
  }

  createOverlay(value: DrawingControllerOverlay) {
    const id = value.id ?? `overlay_${this.overlays.size}`;
    if (this.overlays.has(id)) {
      return null;
    }
    const points = value.points ?? [];
    // The engine keeps its own copy of the options (klinecharts `OverlayImp.override`); the
    // templates here turn on the point handles and both axis labels, as the line templates do.
    const options: DrawingControllerOverlay = {
      name: value.name,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
    };
    utils.merge(options, { ...value, id });
    this.overlays.set(id, {
      options,
      paneId: value.paneId ?? "candle_pane",
      // Without points the user draws it: in progress until the last click.
      currentStep: points.length > 0 ? -1 : 1,
      points: [...points],
    });
    return id;
  }

  /**
   * As the engine: the options merge into the overlay's own in place, objects key by key and
   * arrays index by index; points replace the old ones and end the drawing (klinecharts
   * `OverlayImp.override`).
   */
  overrideOverlay(override: Partial<DrawingControllerOverlay>) {
    const { id, groupId, points, styles, ...change } = override;
    const targets = [...this.overlays.values()].filter((overlay) =>
      matches(overlay, { id, groupId })
    );
    targets.forEach((overlay) => {
      utils.merge(overlay.options, change);
      if (styles !== undefined && styles !== null) {
        overlay.options.styles = overlay.options.styles ?? {};
        utils.merge(overlay.options.styles, styles);
      }
      if (points !== undefined && points.length > 0) {
        overlay.points = [...points];
        overlay.currentStep = -1;
      }
    });
    return targets.length > 0;
  }

  removeOverlay(filter?: OverlayFilter) {
    const targets = [...this.overlays.values()].filter((overlay) =>
      matches(overlay, filter)
    );
    targets.forEach((overlay) => {
      const id = overlay.options.id ?? "";
      this.overlays.delete(id);
      this.removed.push(id);
      overlay.options.onRemoved?.({ overlay: this.event(overlay).overlay });
    });
    return targets.length > 0;
  }

  getDataList() {
    return this.data;
  }

  subscribeAction(type: ActionType, callback: ActionCallback) {
    const callbacks = this.actions.get(type) ?? new Set<ActionCallback>();
    callbacks.add(callback);
    this.actions.set(type, callbacks);
  }

  unsubscribeAction(type: ActionType, callback?: ActionCallback) {
    if (callback === undefined) {
      this.actions.delete(type);
    } else {
      this.actions.get(type)?.delete(callback);
    }
  }

  getIndicators(filter: IndicatorFilter = {}) {
    return this.indicators.filter(
      (indicator) =>
        (filter.id === undefined || filter.id === indicator.id) &&
        (filter.paneId === undefined || filter.paneId === indicator.paneId)
    );
  }

  convertToPixel(points: Array<Partial<Point>>, _filter?: ConvertFilter) {
    return points.map((point) => ({
      x: barIndex(point) * BAR_PX,
      y: TOP - (point.value ?? Number.NaN),
    }));
  }

  convertFromPixel(
    coordinates: Array<Partial<Coordinate>>,
    _filter?: ConvertFilter
  ) {
    return coordinates.map(({ x = Number.NaN, y = Number.NaN }) => ({
      dataIndex: Math.round(x / BAR_PX),
      timestamp: (x / BAR_PX) * MINUTE,
      value: TOP - y,
    }));
  }

  getSymbol() {
    return { pricePrecision: 2 };
  }

  getBarSpace() {
    return { bar: this.barSpace };
  }

  setBarSpace(space: number) {
    this.barSpace = space;
  }

  getVisibleRange() {
    return { from: 0, to: this.data.length };
  }

  scrollToTimestamp(timestamp: number) {
    this.scrolledTo.push(timestamp);
  }

  getSize() {
    return { width: 800, height: 600 };
  }

  // Test helpers: what the user does on the canvas.

  setBars(count: number) {
    this.data = Array.from({ length: count }, (_, index) => ({
      timestamp: index * MINUTE,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
    }));
    this.actions.get("onVisibleRangeChange")?.forEach((callback) => callback());
  }

  get(id: string): FakeOverlay {
    const overlay = this.overlays.get(id);
    assert.ok(overlay, `overlay ${id} exists`);
    return overlay;
  }

  inProgress(): string[] {
    return this.getOverlays()
      .filter(({ currentStep }) => currentStep !== -1)
      .map(({ id }) => id);
  }

  /**
   * The pointer moves while the overlay is drawn at `step` (one past the clicks made, the
   * points' count by default): the point of that step follows it.
   */
  drawing(
    id: string,
    points: Array<Partial<Point>>,
    paneId?: string,
    step = points.length
  ) {
    const overlay = this.get(id);
    if (paneId !== undefined) {
      overlay.paneId = paneId;
    }
    overlay.points = points;
    overlay.currentStep = step;
    const moving = points[step - 1];
    overlay.options.onDrawing?.({
      ...this.event(overlay),
      y: TOP - (moving?.value ?? Number.NaN),
    });
  }

  /**
   * A click while the overlay is drawn, as the engine runs it: the point of the step goes to
   * the click, `onDrawing` sees it, then the drawing goes on to the next step.
   */
  clickPoint(id: string, at: Partial<Point>) {
    const overlay = this.get(id);
    overlay.points[overlay.currentStep - 1] = at;
    overlay.options.onDrawing?.({
      ...this.event(overlay),
      y: TOP - (at.value ?? Number.NaN),
    });
    overlay.currentStep += 1;
  }

  draw(id: string, points: Array<Partial<Point>>, paneId?: string) {
    const overlay = this.get(id);
    if (paneId !== undefined) {
      overlay.paneId = paneId;
    }
    overlay.points = points;
    overlay.currentStep = -1;
    overlay.options.onDrawEnd?.(this.event(overlay));
  }

  move(id: string, points: Array<Partial<Point>>) {
    const overlay = this.get(id);
    overlay.points = points;
    overlay.options.onPressedMoveEnd?.(this.event(overlay));
  }

  /** A press and drag as the engine runs it; locked overlays get no press. */
  drag(id: string, { figure, bars, value }: DragOptions) {
    const overlay = this.get(id);
    if (overlay.options.lock === true) {
      return;
    }
    const start = overlay.points.map((point) => ({ ...point }));
    const figureKey = figure ?? "body";
    overlay.options.onPressedMoveStart?.({
      ...this.event(overlay),
      figure: { key: figureKey },
    });
    const shift = (point: Partial<Point>): Partial<Point> => ({
      dataIndex: barIndex(point) + bars,
      timestamp: (barIndex(point) + bars) * MINUTE,
      value: (point.value ?? 0) + value,
    });
    const pointIndex = figureKey.startsWith("overlay_figure_point_")
      ? Number(figureKey.slice("overlay_figure_point_".length))
      : null;
    overlay.points =
      pointIndex === null
        ? start.map(shift)
        : start.map((point, index) =>
            index === pointIndex ? shift(point) : point
          );
    const pressed = pointIndex === null ? start[0] : start[pointIndex];
    const pointer = pressed === undefined ? undefined : shift(pressed);
    overlay.options.onPressedMoving?.({
      ...this.event(overlay),
      figure: { key: figureKey },
      x: pointer === undefined ? undefined : barIndex(pointer) * BAR_PX,
      y: pointer === undefined ? undefined : TOP - (pointer.value ?? 0),
    });
    overlay.options.onPressedMoveEnd?.(this.event(overlay));
  }

  /** A click: `onClick`, then the engine's deselect of the last clicked and select. */
  click(id: string, at?: Coordinate) {
    const overlay = this.get(id);
    overlay.options.onClick?.({ ...this.event(overlay), ...at });
    if (this.clickedId !== id) {
      const previous =
        this.clickedId === null ? undefined : this.overlays.get(this.clickedId);
      previous?.options.onDeselected?.(this.event(previous));
      this.clickedId = id;
      overlay.options.onSelected?.(this.event(overlay));
    }
  }

  /** A click on the chart outside every overlay. */
  clickChart() {
    const previous =
      this.clickedId === null ? undefined : this.overlays.get(this.clickedId);
    this.clickedId = null;
    previous?.options.onDeselected?.(this.event(previous));
  }

  doubleClick(id: string) {
    const overlay = this.get(id);
    overlay.options.onDoubleClick?.(this.event(overlay));
  }

  hover(id: string) {
    const overlay = this.get(id);
    this.hoveredId = id;
    overlay.options.onMouseEnter?.(this.event(overlay));
  }

  leave(id: string) {
    const overlay = this.get(id);
    if (this.hoveredId === id) {
      this.hoveredId = null;
    }
    overlay.options.onMouseLeave?.(this.event(overlay));
  }

  /**
   * The pointer moves on the chart: onto the overlay `id`, or (`null`) off every overlay. As the
   * engine: a move off the hovered overlay ends its hover and a move onto another one starts
   * that one's; a move on the hovered overlay runs only its `onMouseMove`. The engine keeps its
   * hover while the pointer is off the chart and while the overlay is hidden, and matches it by
   * id (klinecharts `StoreImp.setHoverOverlayInfo`).
   */
  pointerMove(id: string | null) {
    if (id !== null && id === this.hoveredId) {
      const overlay = this.get(id);
      overlay.options.onMouseMove?.(this.event(overlay));
      return;
    }
    const previous =
      this.hoveredId === null ? undefined : this.overlays.get(this.hoveredId);
    this.hoveredId = null;
    previous?.options.onMouseLeave?.(this.event(previous));
    if (id !== null) {
      this.hover(id);
    }
  }

  /**
   * What the engine draws itself for the overlay: its point handles while it is hovered or
   * clicked, its axis labels while it is clicked (klinecharts `OverlayView.drawDefaultFigures`,
   * `OverlayYAxisView.getDefaultFigures`); nothing while it is not visible.
   */
  engineLook(id: string): { handles: boolean; axisLabels: boolean } {
    const { options } = this.get(id);
    const shown = options.visible !== false;
    const clicked = this.clickedId === id;
    return {
      handles:
        shown &&
        options.needDefaultPointFigure === true &&
        (clicked || this.hoveredId === id),
      axisLabels:
        shown &&
        clicked &&
        (options.needDefaultXAxisFigure === true ||
          options.needDefaultYAxisFigure === true),
    };
  }

  /** Klinecharts removes the overlay unless the handler prevents it. */
  rightClick(id: string): boolean {
    const overlay = this.get(id);
    let prevented = false;
    overlay.options.onRightClick?.({
      ...this.event(overlay),
      preventDefault: () => {
        prevented = true;
      },
    });
    if (!prevented) {
      this.removeOverlay({ id });
    }
    return prevented;
  }

  private event(overlay: FakeOverlay): DrawingControllerEvent {
    return {
      overlay: {
        id: overlay.options.id ?? "",
        paneId: overlay.paneId,
        points: overlay.points,
        currentStep: overlay.currentStep,
      },
    };
  }
}

/** Storage in memory: records writes and can hold a load back. */
class MemoryStorage implements DrawingStorage {
  drawings: Drawing[];
  loads = 0;
  readonly upserts: Drawing[] = [];
  readonly removals: string[][] = [];
  private readonly listeners = new Set<() => void>();
  private held: Array<() => void> | null = null;

  constructor(drawings: Drawing[] = []) {
    this.drawings = drawings;
  }

  /** Loads wait until `release`. */
  hold() {
    this.held = [];
  }

  release() {
    const held = this.held ?? [];
    this.held = null;
    held.forEach((resolve) => resolve());
  }

  async load(): Promise<readonly Drawing[]> {
    this.loads += 1;
    const snapshot = [...this.drawings];
    const held = this.held;
    if (held !== null) {
      await new Promise<void>((resolve) => held.push(resolve));
    }
    return snapshot;
  }

  async upsert(_symbolKey: string, drawing: Drawing) {
    this.upserts.push(drawing);
    this.drawings = [
      ...this.drawings.filter(({ id }) => id !== drawing.id),
      drawing,
    ];
  }

  async remove(_symbolKey: string, ids: readonly string[]) {
    this.removals.push([...ids]);
    this.drawings = this.drawings.filter(({ id }) => !ids.includes(id));
  }

  subscribe(_symbolKey: string, onChange: () => void) {
    this.listeners.add(onChange);
    return () => {
      this.listeners.delete(onChange);
    };
  }

  /** Another tab wrote the drawings. */
  changeElsewhere(drawings: Drawing[]) {
    this.drawings = drawings;
    this.listeners.forEach((listener) => listener());
  }

  /** The stored drawings, by id, as JSON. */
  snapshot(): string {
    return JSON.stringify(
      [...this.drawings].sort((left, right) => left.id.localeCompare(right.id))
    );
  }

  byId(id: string): Drawing {
    const drawing = this.drawings.find((stored) => stored.id === id);
    assert.ok(drawing, `drawing ${id} is stored`);
    return drawing;
  }
}

function point(bar: number, value: number): ChartDrawingPoint {
  return { timestamp: bar * MINUTE, value };
}

function drawingOf(
  tool: DrawingTool,
  id: string,
  points: ChartDrawingPoint[],
  base: Partial<DrawingBase> = {}
): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1, ...base }),
    tool,
    points
  );
  assert.ok(drawing, `${tool} drawing fits`);
  return drawing;
}

function ray(
  id: string,
  from: number,
  to: number,
  value = 100,
  base: Partial<DrawingBase> = {}
): Drawing {
  return drawingOf("ray", id, [point(from, value), point(to, value + 1)], base);
}

/** Lets pending loads and saves finish. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

type SetUp = {
  chart: FakeChart;
  controller: ReturnType<typeof createDrawingController>;
  state: () => ReturnType<
    ReturnType<typeof createDrawingController>["getState"]
  >;
  saved: () => number;
  entries: UndoEntry[];
  held: ModifierKeyState;
  clipboard: ChartClipboard;
  transients: TransientDrawingRegistry;
};

function setUp(
  storage: DrawingStorage,
  options: Partial<DrawingControllerOptions> = {},
  chart = new FakeChart()
): SetUp & { stateCount: () => number } {
  let changes = 0;
  let saved = 0;
  let nextId = 0;
  const entries: UndoEntry[] = [];
  const held: ModifierKeyState = { shift: false, alt: false, mod: false };
  const clipboard = options.clipboard ?? createChartClipboard();
  const transients = options.transients ?? createTransientDrawingRegistry();
  const controller = createDrawingController({
    chart,
    symbolKey: SYMBOL,
    storage,
    drawingsEnabled: true,
    target: { chartId: "chart_settings", layoutId: null },
    settings: DEFAULT_DRAWINGS,
    magnet: "normal",
    timeframe: null,
    hideAfter: null,
    styles: () => ({}),
    modifiers: { get: () => held },
    clipboard,
    transients,
    push: (entry) => entries.push(entry),
    onChange: () => {
      changes += 1;
    },
    onSaved: () => {
      saved += 1;
    },
    now: () => 5_000,
    createId: () => `drawing_${(nextId += 1)}`,
    ...options,
  });
  return {
    chart,
    controller,
    state: () => controller.getState(),
    stateCount: () => changes,
    saved: () => saved,
    entries,
    held,
    clipboard,
    transients,
  };
}

async function ready(
  storage: DrawingStorage,
  options: Partial<DrawingControllerOptions> = {},
  chart = new FakeChart()
) {
  const setup = setUp(storage, options, chart);
  setup.chart.setBars(10);
  await settle();
  return setup;
}

function settings(
  patch: Partial<ChartSettingsDrawings>
): ChartSettingsDrawings {
  return { ...DEFAULT_DRAWINGS, ...patch };
}

// ---------------------------------------------------------------------------------------------
// Today's behaviour
// ---------------------------------------------------------------------------------------------

test("saved drawings are restored once the chart has bars", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, state } = setUp(storage);

  await settle();
  assert.equal(storage.loads, 0);
  assert.equal(chart.overlays.size, 0);

  chart.setBars(10);
  chart.setBars(20);
  await settle();

  assert.equal(storage.loads, 1);
  assert.deepEqual([...chart.overlays.keys()], ["a", "b"]);
  const restored = chart.get("a");
  assert.equal(restored.options.groupId, "ltx-drawings");
  assert.equal(restored.options.name, "ltxRay");
  assert.equal(restored.paneId, "candle_pane");
  assert.deepEqual(restored.points, [
    { timestamp: MINUTE, value: 100 },
    { timestamp: 2 * MINUTE, value: 101 },
  ]);
  assert.equal(state().drawingCount, 2);
});

test("a load that finishes after the chart or symbol changed draws nothing", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  storage.hold();
  const { chart, controller } = setUp(storage);
  chart.setBars(10);
  await settle();

  controller.dispose();
  storage.release();
  await settle();

  assert.equal(chart.overlays.size, 0);
});

test("only the latest of two loads is drawn", async () => {
  const storage = new MemoryStorage([ray("old", 1, 2)]);
  storage.hold();
  const { chart, controller } = setUp(storage);
  chart.setBars(10);
  await settle();

  storage.release();
  storage.drawings = [ray("new", 3, 4)];
  storage.hold();
  controller.reload();
  await settle();
  storage.release();
  await settle();

  assert.deepEqual([...chart.overlays.keys()], ["new"]);
});

test("arming removes the overlay in progress of any tool, so tools exclude each other", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = setUp(storage);
  chart.setBars(10);
  let forecastRemoved = false;
  chart.createOverlay({
    id: "forecast_path",
    name: "ltxForecastPath",
    groupId: "ltx-forecast",
    onRemoved: () => {
      forecastRemoved = true;
    },
  });
  chart.createOverlay({
    id: "position_line",
    name: "priceLine",
    points: [{ timestamp: MINUTE, value: 100 }],
  });

  controller.armTool({ kind: "drawing", tool: "trendLine" });

  assert.equal(forecastRemoved, true);
  assert.ok(chart.overlays.has("position_line"));
  assert.deepEqual(chart.inProgress(), ["drawing_1"]);
  assert.equal(chart.get("drawing_1").options.name, "ltxTrendLine");
  assert.deepEqual(state().armed, { kind: "drawing", tool: "trendLine" });

  controller.armTool({ kind: "forecast" });

  assert.deepEqual(chart.inProgress(), []);
  assert.deepEqual(state().armed, { kind: "forecast" });

  controller.armTool({ kind: "measure" });

  assert.deepEqual(chart.inProgress(), ["drawing_2"]);
  assert.equal(chart.get("drawing_2").options.groupId, "ltx-measure");
  await settle();
  assert.equal(storage.upserts.length, 0);
});

test("Esc cancels the drawing in progress without saving", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = setUp(storage);
  chart.setBars(10);
  controller.armTool({ kind: "drawing", tool: "rectangle" });

  controller.disarm();
  await settle();

  assert.equal(chart.overlays.size, 0);
  assert.equal(state().armed, null);
  assert.equal(storage.upserts.length, 0);
});

test("a finished drawing is saved once with its pane and sync; a move is saved only when the points changed", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state, saved } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "fibRetracement" });

  const drawn = [
    { dataIndex: 1, timestamp: MINUTE, value: 100 },
    { dataIndex: 5, timestamp: 5 * MINUTE, value: 120 },
  ];
  chart.draw("drawing_1", drawn);
  await settle();

  assert.equal(storage.upserts.length, 1);
  const created = storage.byId("drawing_1");
  assert.equal(created.tool, "fibRetracement");
  assert.deepEqual(created.points, [point(1, 100), point(5, 120)]);
  assert.deepEqual(created.pane, { kind: "candle" });
  assert.deepEqual(created.sync, { kind: "global" });
  assert.equal(created.locked, false);
  assert.equal(created.updatedAt, 5_000);
  assert.equal(saved(), 1);
  assert.equal(state().armed, null);
  assert.equal(state().drawingCount, 1);

  // A click on the drawing also ends a press.
  chart.move("drawing_1", drawn);
  await settle();
  assert.equal(storage.upserts.length, 1);

  chart.move("drawing_1", [
    { dataIndex: 2, timestamp: 2 * MINUTE, value: 101 },
    { dataIndex: 6, timestamp: 6 * MINUTE, value: 121 },
  ]);
  await settle();
  assert.equal(storage.upserts.length, 2);
  assert.deepEqual(storage.upserts[1]?.points, [point(2, 101), point(6, 121)]);
  assert.equal(saved(), 2);
});

test("a drawing with a point that has no time is dropped", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "trendLine" });

  chart.draw("drawing_1", [{ timestamp: MINUTE, value: 1 }, { value: 2 }]);
  await settle();

  assert.equal(chart.overlays.size, 0);
  assert.equal(storage.upserts.length, 0);
  assert.equal(state().armed, null);
});

test("right-click cancels a drawing in progress and selects a finished one", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);

  controller.armTool({ kind: "drawing", tool: "horizontalRay" });
  assert.equal(chart.rightClick("drawing_1"), false);
  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.equal(state().armed, null);

  assert.equal(chart.rightClick("a"), true);
  assert.ok(chart.overlays.has("a"));
  assert.deepEqual(state().selected, { id: "a", tool: "ray", locked: false });
  await settle();
  assert.equal(storage.removals.length, 0);
});

test("a change from another tab is applied by id and keeps the drawing in progress", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "verticalLine" });

  storage.changeElsewhere([ray("a", 5, 6), ray("c", 7, 8)]);
  await settle();

  assert.deepEqual(chart.removed, ["b"]);
  assert.deepEqual(chart.inProgress(), ["drawing_1"]);
  assert.deepEqual(chart.get("a").points, [
    { timestamp: 5 * MINUTE, value: 100 },
    { timestamp: 6 * MINUTE, value: 101 },
  ]);
  assert.ok(chart.overlays.has("c"));
});

test("a new text note asks for its text: cancel removes it, save stores it", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);

  controller.armTool({ kind: "drawing", tool: "textNote" });
  chart.draw("drawing_1", [{ timestamp: 3 * MINUTE, value: 105 }]);
  await settle();
  const edit = state().textEdit;
  assert.ok(edit !== null && edit.isNew);
  assert.deepEqual(
    { id: edit.id, text: edit.text },
    { id: "drawing_1", text: "" }
  );
  // The Settings dialog edits the unsaved note on its tabs: its point, pane and default
  // style, no text yet.
  const { draft } = edit;
  assert.equal(draft.id, "drawing_1");
  assert.deepEqual(draft.points, [point(3, 105)]);
  assert.deepEqual(draft.pane, { kind: "candle" });
  assert.deepEqual(
    draft.tool === "textNote" ? draft.properties : null,
    drawingShape("textNote", [point(3, 105)], DRAWING_DEFAULTS)?.properties
  );
  assert.equal(storage.upserts.length, 0);

  controller.cancelText();
  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.equal(state().textEdit, null);

  controller.armTool({ kind: "drawing", tool: "textNote" });
  chart.draw("drawing_2", [{ timestamp: 4 * MINUTE, value: 106 }]);
  controller.saveText("  Range\nhigh ");
  await settle();

  const note = storage.byId("drawing_2");
  assert.equal(note.tool, "textNote");
  assert.deepEqual(note.points, [point(4, 106)]);
  assert.equal(
    note.tool === "textNote" ? note.properties.text.content : null,
    "Range high"
  );
  const data = chart.get("drawing_2").options.extendData;
  assert.ok(typeof data === "object" && data !== null && "text" in data);
  assert.equal(data.text, "Range high");
  assert.equal(state().textEdit, null);
  assert.equal(state().drawingCount, 1);

  controller.editText("drawing_2");
  assert.deepEqual(state().textEdit, {
    id: "drawing_2",
    text: "Range high",
    isNew: false,
  });
  controller.saveText("Low");
  await settle();
  const edited = storage.byId("drawing_2");
  assert.equal(
    edited.tool === "textNote" ? edited.properties.text.content : null,
    "Low"
  );
});

test("lock and delete of the selected drawing are saved", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);
  chart.rightClick("a");

  controller.setLocked(["a"], true);
  await settle();
  assert.equal(chart.get("a").options.lock, true);
  assert.equal(storage.upserts[0]?.locked, true);
  assert.deepEqual(state().selected, { id: "a", tool: "ray", locked: true });

  controller.removeDrawings(["a"]);
  await settle();
  assert.equal(chart.overlays.has("a"), false);
  assert.deepEqual(storage.removals, [["a"]]);
  assert.equal(state().selected, null);
  assert.equal(state().drawingCount, 0);
});

test("remove all removes saved drawings only; measure and the forecast path stay", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller, state } = await ready(storage);
  chart.createOverlay({
    id: "forecast_path",
    name: "ltxForecastPath",
    groupId: "ltx-forecast",
    points: [{ timestamp: MINUTE, value: 100 }],
  });
  controller.armTool({ kind: "measure" });

  controller.removeAllDrawings();
  await settle();

  assert.deepEqual([...chart.overlays.keys()], ["forecast_path", "drawing_1"]);
  assert.deepEqual(storage.removals, [["a", "b"]]);
  assert.equal(state().drawingCount, 0);
});

test("the replay cursor hides drawings with a later point; Hide drawings hides every drawing", async () => {
  const storage = new MemoryStorage([ray("early", 1, 2), ray("late", 1, 8)]);
  const { chart, controller } = await ready(storage, { hideAfter: 4 * MINUTE });

  assert.equal(chart.get("early").options.visible, true);
  assert.equal(chart.get("late").options.visible, false);

  controller.setHideAfter(9 * MINUTE);
  assert.equal(chart.get("late").options.visible, true);

  controller.setHideAfter(null);
  controller.setSettings(settings({ visible: false }));
  assert.equal(chart.get("early").options.visible, false);
  assert.equal(chart.get("late").options.visible, false);
});

test("the magnet applies to the drawing group only", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller } = await ready(storage);
  chart.createOverlay({
    id: "position_line",
    name: "priceLine",
    mode: "normal",
    points: [{ timestamp: MINUTE, value: 100 }],
  });

  controller.setMagnet("strong_magnet");
  controller.armTool({ kind: "drawing", tool: "trendLine" });

  assert.equal(chart.get("a").options.mode, "strong_magnet");
  assert.equal(chart.get("drawing_1").options.mode, "strong_magnet");
  assert.equal(chart.get("position_line").options.mode, "normal");
});

test("without saved drawings, drawing tools stay off while measure and the forecast tool arm", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = setUp(storage, {
    drawingsEnabled: false,
  });
  chart.setBars(10);
  await settle();
  chart.createOverlay({ id: "forecast_path", name: "ltxForecastPath" });

  controller.armTool({ kind: "drawing", tool: "trendLine" });
  controller.armTool({ kind: "eraser" });
  assert.equal(state().armed, null);
  assert.deepEqual(chart.inProgress(), ["forecast_path"]);

  controller.armTool({ kind: "measure" });
  assert.deepEqual(chart.inProgress(), ["drawing_1"]);
  assert.equal(storage.loads, 0);
});

test("dispose removes this chart's overlays and ignores later events and undo", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, stateCount, entries } = await ready(storage);
  controller.setHidden(["a"], true);
  await settle();
  chart.createOverlay({
    id: "position_line",
    name: "priceLine",
    points: [{ timestamp: MINUTE, value: 100 }],
  });
  controller.armTool({ kind: "drawing", tool: "ray" });
  const before = stateCount();
  const upserts = storage.upserts.length;

  controller.dispose();
  storage.changeElsewhere([ray("b", 3, 4)]);
  entries[0]?.undo();
  await settle();

  assert.deepEqual([...chart.overlays.keys()], ["position_line"]);
  assert.equal(stateCount(), before);
  assert.equal(storage.upserts.length, upserts);
  assert.equal(storage.removals.length, 0);
});

// ---------------------------------------------------------------------------------------------
// Panes
// ---------------------------------------------------------------------------------------------

function rsi(paneId: string, values: number[]): DrawingControllerIndicator {
  return {
    id: "rsi_1",
    paneId,
    result: values.map((value) => ({ rsi: value })),
    figures: [{ key: "rsi" }],
  };
}

test("a drawing saves the indicator of its pane and is restored to that indicator's current pane", async () => {
  const storage = new MemoryStorage();
  const chart = new FakeChart();
  chart.indicators = [rsi("pane_rsi", [])];
  const { controller } = await ready(storage, {}, chart);
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  chart.draw("drawing_1", [point(1, 40), point(3, 60)], "pane_rsi");
  await settle();

  assert.deepEqual(storage.byId("drawing_1").pane, {
    kind: "indicator",
    indicatorId: "rsi_1",
  });
  controller.dispose();

  // Panes are rebuilt (another order, another id): the drawing follows the indicator.
  const next = new FakeChart();
  next.indicators = [rsi("pane_7", [])];
  await ready(storage, {}, next);
  assert.equal(next.get("drawing_1").paneId, "pane_7");
});

test("a drawing of a missing indicator stays stored and is not drawn until the indicator is back", async () => {
  const stored = ray("a", 1, 2, 50, {
    pane: { kind: "indicator", indicatorId: "rsi_1" },
  });
  const storage = new MemoryStorage([stored, ray("b", 3, 4)]);
  const chart = new FakeChart();
  const { controller, state } = await ready(storage, {}, chart);

  assert.equal(chart.overlays.has("a"), false);
  assert.ok(chart.overlays.has("b"));
  assert.equal(state().drawingCount, 1);

  controller.removeAllDrawings();
  await settle();
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["a"]
  );

  chart.indicators = [rsi("pane_rsi", [])];
  controller.refreshPanes();
  assert.equal(chart.get("a").paneId, "pane_rsi");

  chart.indicators = [];
  controller.refreshPanes();
  assert.equal(chart.overlays.has("a"), false);
  await settle();
  assert.ok(storage.drawings.some(({ id }) => id === "a"));
});

test("a drawing synced to one chart shows on that chart only", async () => {
  const storage = new MemoryStorage([
    ray("mine", 1, 2, 100, {
      sync: { kind: "chart", chartId: "chart_settings" },
    }),
    ray("theirs", 1, 2, 100, { sync: { kind: "chart", chartId: "other" } }),
    ray("layout", 1, 2, 100, { sync: { kind: "layout", layoutId: "grid" } }),
  ]);
  const { chart } = await ready(storage);
  assert.deepEqual([...chart.overlays.keys()], ["mine"]);
});

// ---------------------------------------------------------------------------------------------
// Utilities: keep drawing, lock, hide and remove options
// ---------------------------------------------------------------------------------------------

test("Keep drawing arms the same tool again after a drawing ends", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage, {
    settings: settings({ keepDrawing: true }),
  });
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  chart.draw("drawing_1", [point(1, 100), point(3, 110)]);
  await settle();

  assert.deepEqual(state().armed, { kind: "drawing", tool: "trendLine" });
  assert.deepEqual(chart.inProgress(), ["drawing_2"]);
  assert.equal(state().selection, null);
  // The click that finished the first one does not select it while the tool draws again.
  chart.click("drawing_1");
  assert.equal(state().selection, null);
  assert.equal(storage.upserts.length, 1);
});

test("Keep drawing never arms the forecast, measure or zoom tool again", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage, {
    settings: settings({ keepDrawing: true }),
  });

  controller.armTool({ kind: "forecast" });
  // The forecast tool finished its path.
  controller.disarm();
  assert.equal(state().armed, null);

  controller.armTool({ kind: "measure" });
  chart.draw("drawing_1", [point(1, 100), point(3, 110)]);
  assert.equal(state().armed, null);
  assert.deepEqual(chart.inProgress(), []);
});

test("Lock drawings blocks moves of unlocked drawings; their own lock stays", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller } = await ready(storage);
  controller.select(["a"]);

  controller.setSettings(settings({ lockDrawings: true }));
  assert.equal(chart.get("a").options.lock, true);
  chart.drag("a", { bars: 2, value: 5 });
  assert.equal(controller.nudge("right"), false);
  await settle();
  assert.equal(storage.upserts.length, 0);

  controller.setSettings(settings({ lockDrawings: false }));
  assert.equal(chart.get("a").options.lock, false);
  chart.drag("a", { bars: 2, value: 5 });
  await settle();
  assert.deepEqual(storage.byId("a").points, [point(3, 105), point(4, 106)]);
  assert.equal(storage.byId("a").locked, false);
});

test("Hide options toggle the chosen layer; Hide all hides and shows all three", () => {
  const shown = DEFAULT_DRAWINGS;
  assert.deepEqual(hideOptionPatch(shown, "drawings"), {
    hideOption: "drawings",
    visible: false,
  });
  assert.deepEqual(hideOptionPatch(shown, "indicators"), {
    hideOption: "indicators",
    indicatorsVisible: false,
  });
  assert.deepEqual(hideOptionPatch(shown, "trading"), {
    hideOption: "trading",
    tradingVisible: false,
  });
  assert.deepEqual(hideOptionPatch(settings({ visible: false }), "all"), {
    hideOption: "all",
    visible: false,
    indicatorsVisible: false,
    tradingVisible: false,
  });
  assert.deepEqual(
    hideOptionPatch(
      settings({
        visible: false,
        indicatorsVisible: false,
        tradingVisible: false,
      }),
      "all"
    ),
    {
      hideOption: "all",
      visible: true,
      indicatorsVisible: true,
      tradingVisible: true,
    }
  );
});

test("Lock options toggle drawings, indicators or both", () => {
  assert.deepEqual(lockOptionPatch(DEFAULT_DRAWINGS, "drawings"), {
    lockOption: "drawings",
    lockDrawings: true,
  });
  assert.deepEqual(lockOptionPatch(DEFAULT_DRAWINGS, "indicators"), {
    lockOption: "indicators",
    lockIndicators: true,
  });
  assert.deepEqual(lockOptionPatch(settings({ lockDrawings: true }), "all"), {
    lockOption: "all",
    lockDrawings: true,
    lockIndicators: true,
  });
  assert.deepEqual(
    lockOptionPatch(
      settings({ lockDrawings: true, lockIndicators: true }),
      "all"
    ),
    { lockOption: "all", lockDrawings: false, lockIndicators: false }
  );
});

test("hiding the drawings disarms a drawing tool and clears the selection", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);
  controller.select(["a"]);
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  controller.select(["a"]);

  controller.setSettings(settings({ visible: false }));

  assert.equal(state().armed, null);
  assert.equal(state().selection, null);
  assert.deepEqual(chart.inProgress(), []);
});

test("a selected drawing that is hidden, off on the new interval or after the replay cursor leaves the selection", async () => {
  const oneMinute = {
    interval: timeframeVisibilityInterval(60),
    barMs: MINUTE,
  };
  const fiveMinutes = {
    interval: timeframeVisibilityInterval(300),
    barMs: 5 * MINUTE,
  };
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 1, 2, 110)]);
  const { chart, controller, entries, state } = await ready(storage, {
    timeframe: oneMinute,
  });

  // Hide: the drawing leaves the selection; the other selected one stays.
  controller.select(["a", "b"]);
  controller.setHidden(["a"], true);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["b"] });

  // Undo shows it again, not selected; redo hides it and drops it from the selection again.
  const hide = entries[entries.length - 1];
  assert.ok(hide);
  hide.undo();
  await settle();
  assert.equal(chart.get("a").options.visible, true);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["b"] });
  controller.select(["a"]);
  hide.redo();
  await settle();
  assert.equal(chart.get("a").options.visible, false);
  assert.equal(state().selection, null);
  assert.equal(state().selected, null);

  // Current interval only: shown and selected on 1m, not drawn and not selected on 5m.
  controller.setHidden(["a"], false);
  controller.select(["a"]);
  controller.setIntervalVisibility(
    ["a"],
    intervalVisibilityPreset("current_only", oneMinute.interval)
  );
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  controller.setTimeframe(fiveMinutes);
  assert.equal(chart.get("a").options.visible, false);
  assert.equal(state().selection, null);
  controller.setTimeframe(oneMinute);
  assert.equal(chart.get("a").options.visible, true);
  assert.equal(state().selection, null);

  // The replay cursor before the drawing's last point.
  controller.select(["a"]);
  controller.setHideAfter(MINUTE);
  assert.equal(chart.get("a").options.visible, false);
  assert.equal(state().selection, null);
  controller.setHideAfter(null);

  // Hidden on another chart of the symbol.
  controller.select(["a"]);
  await settle();
  storage.changeElsewhere([
    { ...storage.byId("a"), hidden: true },
    storage.byId("b"),
  ]);
  await settle();
  assert.equal(chart.get("a").options.visible, false);
  assert.equal(state().selection, null);
});

test("Remove drawings skips locked drawings unless Always remove locked drawings is on", async () => {
  const storage = new MemoryStorage([
    ray("a", 1, 2),
    ray("b", 3, 4, 100, { locked: true }),
  ]);
  const { controller, state } = await ready(storage);
  assert.equal(state().removableCount, 1);

  controller.removeAllDrawings();
  await settle();
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["b"]
  );

  controller.setSettings(settings({ alwaysRemoveLocked: true }));
  assert.equal(state().removableCount, 1);
  controller.removeAllDrawings();
  await settle();
  assert.deepEqual(storage.drawings, []);
});

test("Remove objects labels count drawings and indicators", () => {
  assert.equal(removeObjectsLabel("drawings", 3, 0), "Remove 3 drawings");
  assert.equal(removeObjectsLabel("indicators", 0, 1), "Remove 1 indicator");
  assert.equal(
    removeObjectsLabel("all", 1, 2),
    "Remove 1 drawing & 2 indicators"
  );
});

// ---------------------------------------------------------------------------------------------
// Eraser
// ---------------------------------------------------------------------------------------------

test("the eraser removes the clicked drawing, undoably, and stays armed", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller, state, entries } = await ready(storage);
  controller.armTool({ kind: "eraser" });
  assert.equal(chart.get("a").options.lock, true);

  chart.click("a");
  await settle();
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["b"]
  );
  assert.equal(state().selection, null);
  assert.deepEqual(state().armed, { kind: "eraser" });
  assert.equal(entries[entries.length - 1]?.label, "Erase Ray");

  entries[entries.length - 1]?.undo();
  await settle();
  assert.ok(chart.overlays.has("a"));
  assert.ok(storage.drawings.some(({ id }) => id === "a"));

  controller.disarm();
  assert.equal(chart.get("a").options.lock, false);
});

test("Ctrl+Eraser erases the touched part of a stroke and splits it", async () => {
  const brush = drawingOf("brush", "stroke", [
    point(1, 100),
    point(2, 100),
    point(3, 100),
    point(4, 100),
    point(5, 100),
  ]);
  const storage = new MemoryStorage([brush]);
  const { chart, controller, held, entries } = await ready(storage);
  controller.armTool({ kind: "eraser" });
  held.mod = true;

  // On the middle vertex (bar 3 at price 100).
  chart.click("stroke", { x: 30, y: TOP - 100 });
  await settle();

  assert.equal(storage.drawings.length, 2);
  assert.deepEqual(storage.byId("stroke").points, [
    point(1, 100),
    point(2, 100),
  ]);
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(4, 100),
    point(5, 100),
  ]);
  assert.equal(storage.byId("drawing_1").tool, "brush");

  entries[entries.length - 1]?.undo();
  await settle();
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["stroke"]
  );
  assert.equal(storage.byId("stroke").points.length, 5);
});

// ---------------------------------------------------------------------------------------------
// Selection, moves, clone, copy and paste
// ---------------------------------------------------------------------------------------------

test("Ctrl+click adds to the selection; a click on the chart clears it", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, state, held } = await ready(storage);

  chart.click("a");
  held.mod = true;
  chart.click("b");
  await settle();
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a", "b"] });
  assert.deepEqual(state().selected?.id, "b");
  const data = chart.get("a").options.extendData;
  assert.ok(typeof data === "object" && data !== null && "selected" in data);
  assert.equal(data.selected, true);

  chart.click("a");
  await settle();
  assert.deepEqual(state().selection, { kind: "stored", ids: ["b"] });

  held.mod = false;
  chart.clickChart();
  assert.equal(state().selection, null);
});

test("dragging one of several selected drawings moves them all in one undo step", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2, 100), ray("b", 3, 4, 110)]);
  const { chart, controller, entries } = await ready(storage);
  controller.select(["a", "b"]);

  chart.drag("a", { bars: 2, value: 5 });
  await settle();

  assert.deepEqual(storage.byId("a").points, [point(3, 105), point(4, 106)]);
  assert.deepEqual(storage.byId("b").points, [point(5, 115), point(6, 116)]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.label, "Move drawings");

  entries[0]?.undo();
  await settle();
  assert.deepEqual(storage.byId("a").points, [point(1, 100), point(2, 101)]);
  assert.deepEqual(storage.byId("b").points, [point(3, 110), point(4, 111)]);
});

test("Shift+drag moves a drawing only horizontally or vertically", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2, 100)]);
  const { chart, held } = await ready(storage);
  held.shift = true;

  chart.drag("a", { bars: 3, value: 1 });
  await settle();

  assert.deepEqual(storage.byId("a").points, [point(4, 100), point(5, 101)]);
});

test("a drawing the chart adds is one Create entry, on top, selected and saved; undo removes it", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2, 100, { zIndex: 3 })]);
  const { chart, controller, state, entries } = await ready(storage);
  const line = drawingShape(
    "horizontalLine",
    [point(9, 120)],
    DRAWING_DEFAULTS
  );
  assert.ok(line !== null);

  assert.deepEqual(controller.addDrawings([line]), ["drawing_1"]);
  await settle();

  const added = storage.byId("drawing_1");
  assert.equal(added.tool, "horizontalLine");
  assert.deepEqual(added.points, [point(9, 120)]);
  assert.deepEqual(added.pane, { kind: "candle" });
  assert.equal(added.zIndex, 4);
  assert.equal(added.updatedAt, 5_000);
  assert.equal(added.locked, false);
  assert.equal(chart.get("drawing_1").options.name, "ltxHorizontalLine");
  assert.deepEqual(chart.get("drawing_1").points, [point(9, 120)]);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.equal(state().drawingCount, 2);
  assert.deepEqual(
    entries.map(({ label }) => label),
    ["Create Horizontal line"]
  );

  entries[0]?.undo();
  await settle();
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["a"]
  );
  assert.equal(chart.overlays.has("drawing_1"), false);

  entries[0]?.redo();
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [point(9, 120)]);
  assert.ok(chart.overlays.has("drawing_1"));
});

test("added drawings take the new-drawing sync and their pane; contentless ones and saved drawings off add nothing", async () => {
  const storage = new MemoryStorage();
  const { controller, entries } = await ready(storage, {
    target: { chartId: "chart_settings", layoutId: "layout_1" },
    settings: settings({ newDrawingSync: "layout" }),
  });
  const line = drawingShape("horizontalLine", [point(2, 50)], DRAWING_DEFAULTS);
  // A text note with the tool's defaults has no text: storage would drop it.
  const note = drawingShape("textNote", [point(3, 60)], DRAWING_DEFAULTS);
  assert.ok(line !== null && note !== null);

  const ids = controller.addDrawings([
    { ...line, pane: { kind: "indicator", indicatorId: "rsi_1" } },
    note,
  ]);
  await settle();

  assert.deepEqual(ids, ["drawing_1"]);
  assert.deepEqual(
    storage.drawings.map(({ id }) => id),
    ["drawing_1"]
  );
  assert.deepEqual(storage.byId("drawing_1").sync, {
    kind: "layout",
    layoutId: "layout_1",
  });
  assert.deepEqual(storage.byId("drawing_1").pane, {
    kind: "indicator",
    indicatorId: "rsi_1",
  });
  assert.equal(entries.length, 1);
  assert.deepEqual(controller.addDrawings([note]), []);
  assert.equal(entries.length, 1);

  const off = new MemoryStorage();
  const disabled = await ready(off, { drawingsEnabled: false });
  assert.deepEqual(disabled.controller.addDrawings([line]), []);
  await settle();
  assert.equal(off.upserts.length, 0);
  assert.equal(disabled.entries.length, 0);
});

test("Ctrl+drag clones the drawing: the copy takes the new place and is selected", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2, 100)]);
  const { chart, state, held, entries } = await ready(storage);
  held.mod = true;

  chart.drag("a", { bars: 2, value: 5 });
  await settle();

  assert.deepEqual(storage.byId("a").points, [point(1, 100), point(2, 101)]);
  assert.deepEqual(chart.get("a").points, [
    { timestamp: MINUTE, value: 100 },
    { timestamp: 2 * MINUTE, value: 101 },
  ]);
  const clone = storage.byId("drawing_1");
  assert.deepEqual(clone.points, [point(3, 105), point(4, 106)]);
  assert.equal(clone.zIndex, 1);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.equal(entries[entries.length - 1]?.label, "Clone Ray");
});

test("copy and paste give new ids at the same times and prices on another symbol", async () => {
  const clipboard = createChartClipboard();
  const source = new MemoryStorage([ray("a", 1, 2, 100), ray("b", 3, 4, 110)]);
  const first = await ready(source, { clipboard });
  first.controller.select(["a", "b"]);
  assert.equal(first.controller.copySelection(), true);

  const other = new MemoryStorage([ray("c", 1, 2, 90)]);
  const second = await ready(other, { clipboard, symbolKey: OTHER_SYMBOL });
  assert.equal(second.controller.paste(), true);
  await settle();

  assert.deepEqual(
    other.drawings.map(({ id }) => id),
    ["c", "drawing_1", "drawing_2"]
  );
  assert.deepEqual(other.byId("drawing_1").points, [
    point(1, 100),
    point(2, 101),
  ]);
  assert.deepEqual(other.byId("drawing_2").points, [
    point(3, 110),
    point(4, 111),
  ]);
  assert.equal(other.byId("drawing_1").zIndex, 1);
  assert.deepEqual(second.state().selection, {
    kind: "stored",
    ids: ["drawing_1", "drawing_2"],
  });
  assert.deepEqual(
    source.drawings.map(({ id }) => id),
    ["a", "b"]
  );
});

test("a copied indicator pastes as an indicator, copied drawings as drawings", async () => {
  const clipboard = createChartClipboard();
  const pasted: CopiedIndicator[] = [];
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { controller } = await ready(storage, {
    clipboard,
    onPasteIndicator: (indicator) => {
      pasted.push(indicator);
      return true;
    },
  });
  const copied: CopiedIndicator = {
    item: { indicator: { name: "RSI" }, isStack: false },
    pane: "own",
  };

  clipboard.copyIndicator(copied);
  assert.equal(controller.paste(), true);
  await settle();
  assert.deepEqual(pasted, [copied]);
  assert.equal(storage.upserts.length, 0);

  controller.select(["a"]);
  controller.copySelection();
  assert.equal(controller.paste(), true);
  await settle();
  assert.equal(pasted.length, 1);
  assert.equal(storage.drawings.length, 2);
  assert.equal(storage.byId("drawing_1").tool, "ray");
});

test("Paste with an empty clipboard tells the app there is nothing to paste", async () => {
  const notices: KLineChartNotice[] = [];
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { controller, entries } = await ready(storage, {
    clipboard: createChartClipboard(),
    onNotice: (notice) => notices.push(notice),
  });

  assert.equal(controller.paste(), false);
  await settle();
  assert.deepEqual(notices, [
    { kind: "failed", message: NOTHING_TO_PASTE, error: null },
  ]);
  assert.equal(NOTHING_TO_PASTE, "Nothing to paste");
  assert.equal(storage.drawings.length, 1);
  assert.equal(entries.length, 0);

  controller.select(["a"]);
  controller.copySelection();
  assert.equal(controller.paste(), true);
  assert.equal(notices.length, 1);
});

test("a pasted drawing of an indicator this chart lacks goes on the candle pane", async () => {
  const clipboard = createChartClipboard();
  clipboard.copyDrawings([
    ray("a", 1, 2, 50, { pane: { kind: "indicator", indicatorId: "rsi_1" } }),
  ]);
  const storage = new MemoryStorage();
  const { controller, chart } = await ready(storage, { clipboard });

  controller.paste();
  await settle();
  assert.deepEqual(storage.byId("drawing_1").pane, { kind: "candle" });
  assert.equal(chart.get("drawing_1").paneId, "candle_pane");
});

test("arrow keys move the selection one bar or one price tick", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2, 100)]);
  const { controller } = await ready(storage, { tickSize: () => 0.5 });
  controller.select(["a"]);

  assert.equal(controller.nudge("right"), true);
  assert.equal(controller.nudge("up"), true);
  await settle();
  assert.deepEqual(storage.byId("a").points, [
    point(2, 100.5),
    point(3, 101.5),
  ]);

  controller.deselect();
  assert.equal(controller.nudge("left"), false);
});

test("double-click opens the settings; a text tool opens its Text tab", async () => {
  const storage = new MemoryStorage([
    ray("a", 1, 2),
    drawingOf("callout", "c", [point(1, 100), point(2, 110)]),
  ]);
  const { chart, controller, state } = await ready(storage);

  chart.doubleClick("a");
  assert.deepEqual(state().settingsRequest, {
    kind: "stored",
    ids: ["a"],
    tab: null,
  });
  chart.doubleClick("c");
  assert.deepEqual(state().settingsRequest, {
    kind: "stored",
    ids: ["c"],
    tab: "text",
  });

  controller.select(["a", "c"]);
  controller.requestSettings();
  assert.deepEqual(state().settingsRequest, {
    kind: "stored",
    ids: ["a", "c"],
    tab: "visibility",
  });
  controller.closeSettings();
  assert.equal(state().settingsRequest, null);
});

test("wheel click removes the drawing under the pointer; Shift+click arms measure", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);

  assert.equal(
    controller.pointerDown({ button: 0, shift: true, mod: false, x: 0, y: 0 }),
    true
  );
  assert.deepEqual(state().armed, { kind: "measure" });
  controller.disarm();

  chart.hover("a");
  assert.equal(
    controller.pointerDown({ button: 0, shift: true, mod: false, x: 0, y: 0 }),
    false
  );
  assert.equal(
    controller.pointerDown({ button: 1, shift: false, mod: false, x: 0, y: 0 }),
    true
  );
  await settle();
  assert.deepEqual(storage.drawings, []);
});

test("the session lists the drawings on top first and reorders, hides and groups them", async () => {
  const storage = new MemoryStorage([
    ray("a", 1, 2, 100, { zIndex: 0 }),
    ray("b", 1, 2, 100, { zIndex: 1 }),
    ray("c", 1, 2, 100, { zIndex: 2 }),
  ]);
  const { chart, controller, state } = await ready(storage);
  assert.deepEqual(
    state().summaries.map(({ id }) => id),
    ["c", "b", "a"]
  );

  controller.reorder(["a"], "front");
  assert.deepEqual(
    state().summaries.map(({ id }) => id),
    ["a", "c", "b"]
  );
  assert.equal(chart.get("a").options.zLevel, 2);

  controller.reorder(["b"], "forward");
  assert.deepEqual(
    state().summaries.map(({ id }) => id),
    ["a", "b", "c"]
  );

  controller.setHidden(["c"], true);
  assert.equal(chart.get("c").options.visible, false);
  assert.equal(state().summaries[2]?.hidden, true);

  controller.setGroup(["a", "b"], { id: "g1", name: "Group 1" });
  await settle();
  assert.deepEqual(storage.byId("a").group, { id: "g1", name: "Group 1" });
  assert.deepEqual(state().summaries[0]?.group, { id: "g1", name: "Group 1" });
});

test("a selected transient drawing: Delete calls onRemove; copy, remove objects, hide and lock leave it; no undo", async () => {
  const transients = createTransientDrawingRegistry();
  const clipboard = createChartClipboard();
  let removed = 0;
  transients.register({
    id: "forecast_path",
    kind: "forecast",
    label: "Forecast",
    fields: { seed: "1" },
    onFieldChange: () => undefined,
    onRemove: () => {
      removed += 1;
    },
    menuItems: ["settings", "remove"],
    undoable: false,
  });
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state, entries } = await ready(storage, {
    transients,
    clipboard,
  });
  const callbacks: DrawingControllerCallbacks =
    controller.transientCallbacks("forecast_path");
  chart.createOverlay({
    id: "forecast_path",
    name: "ltxForecastPath",
    groupId: "ltx-forecast",
    lock: false,
    visible: true,
    points: [point(1, 100), point(2, 101)],
    ...callbacks,
  });

  chart.click("forecast_path");
  assert.deepEqual(state().selection, {
    kind: "transient",
    id: "forecast_path",
  });
  assert.equal(state().selected, null);
  assert.equal(
    state().summaries.some(({ id }) => id === "forecast_path"),
    false
  );

  assert.equal(controller.copySelection(), false);
  assert.equal(clipboard.read(), null);

  controller.removeAllDrawings();
  controller.setSettings(settings({ visible: false, lockDrawings: true }));
  assert.equal(chart.get("forecast_path").options.visible, true);
  assert.equal(chart.get("forecast_path").options.lock, false);
  assert.equal(removed, 0);
  const pushed = entries.length;

  assert.equal(controller.removeSelection(), true);
  assert.equal(removed, 1);
  chart.hover("forecast_path");
  assert.equal(
    controller.pointerDown({ button: 1, shift: false, mod: false, x: 0, y: 0 }),
    true
  );
  assert.equal(removed, 2);
  assert.equal(entries.length, pushed);

  controller.requestSettings();
  assert.deepEqual(state().settingsRequest, {
    kind: "transient",
    id: "forecast_path",
  });
});

test("a transient drawing that unregisters leaves the selection", async () => {
  const transients = createTransientDrawingRegistry();
  const unregister = transients.register({
    id: "forecast_path",
    kind: "forecast",
    label: "Forecast",
    fields: {},
    onFieldChange: () => undefined,
    onRemove: () => undefined,
    menuItems: ["remove"],
    undoable: false,
  });
  const { controller, state } = await ready(new MemoryStorage(), {
    transients,
  });
  controller.selectTransient("forecast_path");
  assert.deepEqual(state().selection, {
    kind: "transient",
    id: "forecast_path",
  });

  unregister();
  assert.equal(state().selection, null);
});

// ---------------------------------------------------------------------------------------------
// Undo and redo
// ---------------------------------------------------------------------------------------------

test("every command undoes and redoes to the same stored state", async () => {
  const brush = drawingOf("brush", "stroke", [
    point(1, 200),
    point(2, 200),
    point(3, 200),
    point(4, 200),
  ]);
  const storage = new MemoryStorage([
    ray("a", 1, 2, 100, { zIndex: 0 }),
    ray("b", 3, 4, 110, { zIndex: 1 }),
    brush,
  ]);
  // In a multi-chart layout, so the sync choice changes the saved sync.
  const { chart, controller, entries, held } = await ready(storage, {
    target: { chartId: "chart_settings", layoutId: "grid" },
  });

  const commands: Array<[string, () => void]> = [
    [
      "create",
      () => {
        controller.armTool({ kind: "drawing", tool: "trendLine" });
        chart.draw("drawing_1", [point(1, 90), point(5, 95)]);
      },
    ],
    ["move", () => chart.drag("a", { bars: 1, value: 2 })],
    [
      "nudge",
      () => {
        controller.select(["b"]);
        controller.nudge("down");
      },
    ],
    ["lock", () => controller.setLocked(["a", "b"], true)],
    ["unlock", () => controller.setLocked(["a"], false)],
    ["hide", () => controller.setHidden(["b"], true)],
    ["reorder", () => controller.reorder(["a"], "front")],
    ["group", () => controller.setGroup(["a", "b"], { id: "g", name: "G" })],
    ["sync", () => controller.setSync(["a"], "chart")],
    [
      "visibility",
      () =>
        controller.setIntervalVisibility(["a"], {
          ...storage.byId("a").visibility,
          minutes: { enabled: false, from: 1, to: 59 },
        }),
    ],
    [
      "replace",
      () => {
        const current = storage.byId("a");
        if (current.tool === "ray") {
          controller.replaceDrawings("style", [
            {
              ...current,
              properties: {
                ...current.properties,
                stroke: { ...current.properties.stroke, width: 4 },
              },
            },
          ]);
        }
      },
    ],
    ["clone", () => controller.cloneDrawings(["a"])],
    [
      "copy and paste",
      () => {
        controller.select(["b"]);
        controller.copySelection();
        controller.paste();
      },
    ],
    [
      "erase",
      () => {
        controller.armTool({ kind: "eraser" });
        held.mod = true;
        chart.click("stroke", { x: 25, y: TOP - 200 });
        held.mod = false;
        controller.disarm();
      },
    ],
    ["remove", () => controller.removeDrawings(["b"])],
    [
      "remove all",
      () => {
        controller.setSettings(settings({ alwaysRemoveLocked: true }));
        controller.removeAllDrawings();
      },
    ],
  ];

  for (const [name, run] of commands) {
    const before = storage.snapshot();
    const pushed = entries.length;
    run();
    await settle();
    const after = storage.snapshot();
    assert.notEqual(after, before, `${name} changes the drawings`);
    assert.equal(entries.length, pushed + 1, `${name} pushes one entry`);
    const entry = entries[entries.length - 1];
    assert.ok(entry);

    entry.undo();
    await settle();
    assert.equal(storage.snapshot(), before, `${name} undoes`);
    entry.redo();
    await settle();
    assert.equal(storage.snapshot(), after, `${name} redoes`);
  }
});

// ---------------------------------------------------------------------------------------------
// Shift constraints, magnets and handles
// ---------------------------------------------------------------------------------------------

test("Shift draws a trend line at 0 or 45 degrees", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, held } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  held.shift = true;

  const nearlyFlat = [point(1, 100), { dataIndex: 5, ...point(5, 103) }];
  chart.drawing("drawing_1", nearlyFlat);
  assert.equal(nearlyFlat[1]?.value, 100);
  assert.equal(nearlyFlat[1]?.timestamp, 5 * MINUTE);

  const steep = [point(1, 100), { dataIndex: 5, ...point(5, 135) }];
  chart.drawing("drawing_1", steep);
  const end = steep[1];
  assert.ok(end?.value !== undefined && end.timestamp !== undefined);
  // 45 degrees: as many pixels up as to the right of the first point.
  assert.ok(
    Math.abs(end.value - 100 - (end.timestamp / MINUTE - 1) * BAR_PX) < 1e-9
  );

  held.shift = false;
  const free = [point(1, 100), { dataIndex: 5, ...point(5, 103) }];
  chart.drawing("drawing_1", free);
  assert.equal(free[1]?.value, 103);
});

test("Shift draws a square rectangle and a circle ellipse", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, held } = await ready(storage);
  held.shift = true;

  controller.armTool({ kind: "drawing", tool: "rectangle" });
  const box = [point(1, 100), { dataIndex: 5, ...point(5, 120) }];
  chart.drawing("drawing_1", box);
  assert.equal(box[1]?.value, 140);

  controller.armTool({ kind: "drawing", tool: "ellipse" });
  const ellipse = [
    point(1, 100),
    point(5, 100),
    { dataIndex: 3, ...point(3, 150) },
  ];
  chart.drawing("drawing_2", ellipse);
  assert.equal(ellipse[2]?.value, 120);
  assert.equal(ellipse[2]?.timestamp, 3 * MINUTE);
});

test("Shift keeps a dragged trend line point at 45 degrees", async () => {
  const storage = new MemoryStorage([
    drawingOf("trendLine", "t", [point(1, 100), point(5, 100)]),
  ]);
  const { chart, held } = await ready(storage);
  held.shift = true;

  chart.drag("t", { figure: "overlay_figure_point_1", bars: 0, value: 3 });
  await settle();
  assert.deepEqual(storage.byId("t").points, [point(1, 100), point(5, 100)]);
});

test("snap to indicators picks the nearest value within 8 px, only with the magnet on", async () => {
  const storage = new MemoryStorage();
  const chart = new FakeChart();
  chart.indicators = [
    rsi("pane_rsi", [50, 50, 50, 50, 50, 50, 50, 50, 50, 50]),
  ];
  const { controller } = await ready(
    storage,
    {
      magnet: "weak_magnet",
      settings: settings({ snapToIndicators: true }),
    },
    chart
  );
  controller.armTool({ kind: "drawing", tool: "trendLine" });

  const near = [point(1, 40), { dataIndex: 3, ...point(3, 55) }];
  chart.drawing("drawing_1", near, "pane_rsi");
  assert.equal(near[1]?.value, 50);

  const far = [point(1, 40), { dataIndex: 3, ...point(3, 70) }];
  chart.drawing("drawing_1", far, "pane_rsi");
  assert.equal(far[1]?.value, 70);

  controller.setMagnet("normal");
  const off = [point(1, 40), { dataIndex: 3, ...point(3, 55) }];
  chart.drawing("drawing_1", off, "pane_rsi");
  assert.equal(off[1]?.value, 55);

  controller.setSettings(settings({ snapToIndicators: false }));
  controller.setMagnet("weak_magnet");
  const unticked = [point(1, 40), { dataIndex: 3, ...point(3, 55) }];
  chart.drawing("drawing_1", unticked, "pane_rsi");
  assert.equal(unticked[1]?.value, 55);
});

test("Ctrl while moving a point turns the magnet on for that move", async () => {
  const storage = new MemoryStorage([
    drawingOf("trendLine", "t", [point(1, 100), point(5, 100)]),
  ]);
  const modes: Array<string | undefined> = [];
  const chart = new FakeChart();
  const { held } = await ready(storage, {}, chart);
  const original = chart.overrideOverlay.bind(chart);
  chart.overrideOverlay = (override) => {
    if (override.mode !== undefined && override.id === "t") {
      modes.push(override.mode);
    }
    return original(override);
  };
  held.mod = true;

  chart.drag("t", { figure: "overlay_figure_point_1", bars: 1, value: 0 });

  assert.deepEqual(modes, ["weak_magnet", "normal"]);
});

test("a rectangle edge handle moves that edge only", async () => {
  const storage = new MemoryStorage([
    drawingOf("rectangle", "r", [point(1, 100), point(5, 120)]),
  ]);
  const { chart } = await ready(storage);

  chart.drag("r", { figure: "handle:right", bars: 2, value: 7 });
  await settle();
  // The right edge goes to the pointer's bar; the prices stay.
  assert.deepEqual(storage.byId("r").points, [point(1, 100), point(3, 120)]);
});

test("a parallel channel's third point is kept at the start of its parallel line, at the first point's time", async () => {
  const storage = new MemoryStorage();
  const { chart, controller } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "parallelChannel" });

  // The third click right of the base line: 140 is the base line's price at bar 9.
  chart.clickPoint("drawing_1", at(1, 100));
  chart.clickPoint("drawing_1", at(5, 120));
  chart.clickPoint("drawing_1", at(9, 90));
  assert.deepEqual(chart.get("drawing_1").points[2], at(1, 50));
  chart.draw("drawing_1", [...chart.get("drawing_1").points]);
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(1, 100),
    point(5, 120),
    point(1, 50),
  ]);

  // The third point's handle: the parallel line passes the pointer (bar 7, 60; base 130).
  chart.drag("drawing_1", {
    figure: "overlay_figure_point_2",
    bars: 6,
    value: 10,
  });
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(1, 100),
    point(5, 120),
    point(1, 30),
  ]);

  // The first point: the parallel line still passes where the third point was (bar 1, 30).
  chart.drag("drawing_1", {
    figure: "overlay_figure_point_0",
    bars: 2,
    value: 10,
  });
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(3, 110),
    point(5, 120),
    point(3, 40),
  ]);
});

test("a saved parallel channel's third point off its lines goes to their start when a base point moves", async () => {
  const storage = new MemoryStorage([
    drawingOf("parallelChannel", "p", [
      point(1, 100),
      point(5, 120),
      point(9, 90),
    ]),
  ]);
  const { chart } = await ready(storage);

  // The new base line has 6 per bar, 148 at bar 9: the parallel line still passes bar 9, 90.
  chart.drag("p", { figure: "overlay_figure_point_1", bars: 0, value: 4 });
  await settle();
  assert.deepEqual(storage.byId("p").points, [
    point(1, 100),
    point(5, 124),
    point(1, 42),
  ]);
});

test("a fib channel's third point is kept one width from its base line, at the first point's time", async () => {
  const storage = new MemoryStorage();
  const { chart, controller } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "fibChannel" });

  // The third click right of the base line: 140 is the base line's price at bar 9.
  chart.clickPoint("drawing_1", at(1, 100));
  chart.clickPoint("drawing_1", at(5, 120));
  chart.clickPoint("drawing_1", at(9, 90));
  assert.deepEqual(chart.get("drawing_1").points[2], at(1, 50));
  chart.draw("drawing_1", [...chart.get("drawing_1").points]);
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(1, 100),
    point(5, 120),
    point(1, 50),
  ]);

  // The third point's handle: the width is the pointer's distance (bar 7, 60; base 130).
  chart.drag("drawing_1", {
    figure: "overlay_figure_point_2",
    bars: 6,
    value: 10,
  });
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(1, 100),
    point(5, 120),
    point(1, 30),
  ]);

  // The first point: the width line still passes where the third point was (bar 1, 30).
  chart.drag("drawing_1", {
    figure: "overlay_figure_point_0",
    bars: 2,
    value: 10,
  });
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(3, 110),
    point(5, 120),
    point(3, 40),
  ]);
});

test("a saved fib channel's third point off its levels goes onto them when a base point moves", async () => {
  const storage = new MemoryStorage([
    drawingOf("fibChannel", "f", [point(1, 100), point(5, 120), point(9, 90)]),
  ]);
  const { chart } = await ready(storage);

  // The new base line has 6 per bar, 148 at bar 9: the width stays C's distance there, -58.
  chart.drag("f", { figure: "overlay_figure_point_1", bars: 0, value: 4 });
  await settle();
  assert.deepEqual(storage.byId("f").points, [
    point(1, 100),
    point(5, 124),
    point(1, 42),
  ]);
});

// ---------------------------------------------------------------------------------------------
// Zoom tool, table cells, legacy storage
// ---------------------------------------------------------------------------------------------

test("the zoom tool zooms to the dragged range; Zoom out restores the view", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  controller.armTool({ kind: "zoom" });
  chart.draw("drawing_1", [point(2, 100), point(5, 100)]);

  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.equal(state().armed, null);
  assert.equal(state().zoomed, true);
  assert.equal(chart.barSpace, 800 / 4);
  assert.deepEqual(chart.scrolledTo, [5 * MINUTE]);

  assert.equal(controller.zoomOut(), true);
  assert.equal(chart.barSpace, 10);
  assert.deepEqual(chart.scrolledTo, [5 * MINUTE, 9 * MINUTE]);
  assert.equal(state().zoomed, false);
  assert.equal(controller.zoomOut(), false);
});

/** A point of the zoom tool's press: the library's continuous mode keeps it between bars. */
function pressPoint(bar: number, value: number): Partial<Point> {
  return { dataIndex: bar, timestamp: Math.round(bar * MINUTE), value };
}

test("a drag of the zoom tool zooms to the bars under its press and its release", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  controller.armTool({ kind: "zoom" });
  assert.equal(chart.get("drawing_1").options.name, ZOOM_PRESS_OVERLAY_NAME);
  // Dragged right, then back left of the press: the range ends at the release.
  chart.draw("drawing_1", [
    pressPoint(6.5, 100),
    pressPoint(8.2, 100),
    pressPoint(3.1, 100),
  ]);

  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.equal(state().armed, null);
  assert.equal(state().zoomed, true);
  // Bars 3 to 6.
  assert.equal(chart.barSpace, 800 / 4);
  assert.deepEqual(chart.scrolledTo, [6 * MINUTE]);
});

test("a click of the zoom tool goes on to the range of two clicks", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  controller.armTool({ kind: "zoom" });
  chart.draw("drawing_1", [pressPoint(2.4, 100)]);

  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.deepEqual(state().armed, { kind: "zoom" });
  assert.equal(state().zoomed, false);
  assert.deepEqual(chart.scrolledTo, []);
  assert.equal(chart.get("drawing_2").options.name, ZOOM_OVERLAY_NAME);
  assert.deepEqual(chart.inProgress(), ["drawing_2"]);

  chart.draw("drawing_2", [point(2, 100), point(5, 100)]);

  assert.equal(chart.overlays.has("drawing_2"), false);
  assert.equal(state().armed, null);
  assert.equal(state().zoomed, true);
  assert.equal(chart.barSpace, 800 / 4);
  assert.deepEqual(chart.scrolledTo, [5 * MINUTE]);
});

test("Esc after the zoom tool's first click ends the tool", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  controller.armTool({ kind: "zoom" });
  chart.draw("drawing_1", [pressPoint(2.4, 100)]);
  controller.disarm();

  assert.deepEqual(chart.inProgress(), []);
  assert.equal(chart.overlays.has("drawing_2"), false);
  assert.equal(state().armed, null);
  assert.equal(state().zoomed, false);
});

test("Tab moves along a table's cells and wraps", async () => {
  assert.deepEqual(nextTableCell(2, 3, { row: 0, column: 2 }, false), {
    row: 1,
    column: 0,
  });
  assert.deepEqual(nextTableCell(2, 3, { row: 0, column: 0 }, true), {
    row: 1,
    column: 2,
  });
  const storage = new MemoryStorage([drawingOf("table", "t", [point(1, 100)])]);
  const { controller, state } = await ready(storage);
  controller.setTableCell({ id: "t", row: 0, column: 0 });
  assert.equal(controller.moveTableCell(false), true);
  assert.deepEqual(state().tableCell, { id: "t", row: 0, column: 1 });
});

// ---------------------------------------------------------------------------------------------
// Tool switch, overlay data, placement and the clicks around a drawing
// ---------------------------------------------------------------------------------------------

/** A pointer point (px follow the bar and the price) of the chart's bar `bar`. */
function at(bar: number, value: number): Partial<Point> {
  return { dataIndex: bar, timestamp: bar * MINUTE, value };
}

/** A flag of a saved drawing's overlay data (`selected`, `hovered`). */
function overlayFlag(
  chart: FakeChart,
  id: string,
  flag: "selected" | "hovered" | "timeLabels"
): boolean {
  const data = chart.get(id).options.extendData;
  if (typeof data !== "object" || data === null) {
    return false;
  }
  switch (flag) {
    case "selected":
      return "selected" in data && data.selected === true;
    case "hovered":
      return "hovered" in data && data.hovered === true;
    case "timeLabels":
      return "timeLabels" in data && data.timeLabels === true;
  }
}

/** A press and release on the chart (px) without Shift or Ctrl. */
function pressAndRelease(
  controller: SetUp["controller"],
  from: Coordinate,
  to: Coordinate = from
): boolean {
  controller.pointerDown({ button: 0, shift: false, mod: false, ...from });
  return controller.pointerUp({ button: 0, ...to });
}

test("a pitchfork switched to a Schiff pitchfork is made again with that template: preview, Cancel, Ok, undo, redo, reload", async () => {
  const pitchfork = drawingOf("pitchfork", "p", [
    point(1, 100),
    point(3, 120),
    point(5, 90),
  ]);
  const storage = new MemoryStorage([pitchfork]);
  const { chart, controller, entries, state } = await ready(storage);
  controller.select(["p"]);
  assert.equal(chart.get("p").options.name, "ltxPitchfork");
  const schiff = drawingWithTool(pitchfork, "schiffPitchfork");
  assert.ok(schiff);

  // The Settings dialog shows the Style change at once.
  previewDrawingSettings(controller, [schiff]);
  assert.equal(chart.get("p").options.name, "ltxSchiffPitchfork");
  assert.equal(chart.overlays.size, 1);
  assert.equal(overlayFlag(chart, "p", "selected"), true);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["p"] });

  // Cancel shows the stored drawing again; nothing is saved.
  controller.previewDrawings(null);
  assert.equal(chart.get("p").options.name, "ltxPitchfork");
  await settle();
  assert.equal(storage.upserts.length, 0);
  assert.equal(entries.length, 0);

  // Ok saves the switch as one Style entry.
  previewDrawingSettings(controller, [schiff]);
  assert.equal(commitDrawingSettings(controller, [pitchfork], [schiff]), true);
  await settle();
  assert.equal(storage.byId("p").tool, "schiffPitchfork");
  assert.equal(chart.get("p").options.name, "ltxSchiffPitchfork");
  assert.equal(chart.overlays.size, 1);
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.ok(entry);
  assert.equal(
    entry.label,
    drawingCommandLabel("style", [DRAWING_TOOL_DEFINITIONS.pitchfork.label])
  );
  assert.equal(state().drawingCount, 1);

  entry.undo();
  await settle();
  assert.equal(storage.byId("p").tool, "pitchfork");
  assert.equal(chart.get("p").options.name, "ltxPitchfork");
  entry.redo();
  await settle();
  assert.equal(storage.byId("p").tool, "schiffPitchfork");
  assert.equal(chart.get("p").options.name, "ltxSchiffPitchfork");

  // Another chart switched it back: the reload makes the overlay again.
  storage.changeElsewhere([{ ...pitchfork, updatedAt: 9_000 }]);
  await settle();
  assert.equal(chart.get("p").options.name, "ltxPitchfork");
  assert.equal(chart.overlays.size, 1);
  assert.equal(state().drawingCount, 1);
});

test("a changed drawing's overlay gets its whole new data, never a merge with the old", async () => {
  const fib = drawingOf("fibRetracement", "f", [point(1, 100), point(5, 120)]);
  const storage = new MemoryStorage([fib]);
  const { chart, controller } = await ready(storage);
  const first = chart.get("f").options.extendData;
  assert.ok(fib.tool === "fibRetracement");
  assert.ok(fib.properties.levels.length > 2);

  // Fewer levels: the engine merges arrays index by index, so the old tail would stay.
  const fewer: Drawing = {
    ...fib,
    properties: {
      ...fib.properties,
      levels: fib.properties.levels.slice(0, 2),
    },
  };
  controller.replaceDrawings("style", [fewer]);
  const second = chart.get("f").options.extendData;
  assert.notEqual(second, first);
  assert.deepEqual(second, {
    ...drawingOverlayData(fewer),
    selected: false,
    hovered: false,
    timeLabels: false,
  });

  // A selection change sends the whole data too.
  controller.select(["f"]);
  assert.notEqual(chart.get("f").options.extendData, second);
  assert.deepEqual(chart.get("f").options.extendData, {
    ...drawingOverlayData(fewer),
    selected: true,
    hovered: false,
    timeLabels: false,
  });
});

test("the hover of a saved drawing shows on its overlay, so a note can show its text", async () => {
  const storage = new MemoryStorage([
    drawingOf("note", "n", [point(1, 100)]),
    ray("r", 3, 4),
  ]);
  const { chart, controller } = await ready(storage);
  assert.equal(overlayFlag(chart, "n", "hovered"), false);

  chart.hover("n");
  assert.equal(overlayFlag(chart, "n", "hovered"), true);
  assert.equal(overlayFlag(chart, "r", "hovered"), false);
  assert.deepEqual(controller.getHovered(), { kind: "stored", id: "n" });

  chart.leave("n");
  assert.equal(overlayFlag(chart, "n", "hovered"), false);
  assert.equal(controller.getHovered(), null);
});

test("what a placed drawing takes from the chart is part of its creation: one undo entry", async () => {
  const storage = new MemoryStorage();
  const chart = new FakeChart();
  const { controller, entries } = await ready(
    storage,
    {
      completeDrawing: (drawing) =>
        barsPatternWithSnapshot(drawing, chart.getDataList(), 60) ?? drawing,
    },
    chart
  );
  controller.armTool({ kind: "drawing", tool: "barsPattern" });
  chart.draw("drawing_1", [at(2, 130), at(5, 90)]);
  await settle();

  assert.equal(storage.upserts.length, 1);
  const created = storage.byId("drawing_1");
  assert.ok(created.tool === "barsPattern");
  assert.notEqual(created.properties.snapshot, null);
  // The copy starts on the source: its first open and its last close.
  assert.deepEqual(created.points, [point(2, 100), point(5, 100)]);
  assert.equal(entries.length, 1);
  assert.equal(
    entries[0]?.label,
    drawingCommandLabel("create", [DRAWING_TOOL_DEFINITIONS.barsPattern.label])
  );

  entries[0]?.undo();
  await settle();
  assert.deepEqual(storage.drawings, []);
  entries[0]?.redo();
  await settle();
  assert.equal(storage.byId("drawing_1").points[0]?.value, 100);
});

test("a click on a polyline's first vertex closes it there; the pointer passing over it does not", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state, entries } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "polyline" });
  chart.clickPoint("drawing_1", at(1, 100));
  chart.clickPoint("drawing_1", at(4, 130));
  chart.clickPoint("drawing_1", at(7, 100));

  chart.drawing("drawing_1", [
    ...chart.get("drawing_1").points.slice(0, 3),
    at(1, 100),
  ]);
  await settle();
  assert.deepEqual(chart.inProgress(), ["drawing_1"]);
  assert.equal(storage.upserts.length, 0);

  // Within the closing distance of the first vertex.
  chart.clickPoint("drawing_1", at(1, 101));
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(1, 100),
    point(4, 130),
    point(7, 100),
  ]);
  assert.deepEqual(chart.inProgress(), []);
  assert.equal(chart.get("drawing_1").points.length, 3);
  assert.equal(state().armed, null);
  assert.equal(entries.length, 1);
  assert.equal(state().drawingCount, 1);
});

test("a double-click's trailing point is dropped from a path, a polyline and a ghost feed; a stroke keeps its points", async () => {
  const storage = new MemoryStorage();
  const { chart, controller } = await ready(storage);
  // The double-click's first click places a point; the pointer is still on it at the second.
  const clicked = [at(1, 100), at(4, 130), at(7, 100), at(7, 100)];
  const kept = [point(1, 100), point(4, 130), point(7, 100)];

  controller.armTool({ kind: "drawing", tool: "path" });
  chart.draw("drawing_1", clicked);
  controller.armTool({ kind: "drawing", tool: "polyline" });
  chart.draw("drawing_2", clicked);
  controller.armTool({ kind: "drawing", tool: "ghostFeed" });
  chart.draw("drawing_3", clicked);
  controller.armTool({ kind: "drawing", tool: "brush" });
  chart.draw("drawing_4", clicked);
  await settle();

  assert.deepEqual(storage.byId("drawing_1").points, kept);
  assert.deepEqual(storage.byId("drawing_2").points, kept);
  assert.deepEqual(storage.byId("drawing_3").points, kept);
  assert.equal(storage.byId("drawing_4").points.length, 4);
  // The kept overlay shows the saved points.
  assert.equal(chart.get("drawing_1").points.length, 3);
});

/** The chart's field tables of the Annotation tools and the lines (`drawings/settings`). */
const PLACED_TABLES: Partial<Record<DrawingTool, DrawingFieldTable>> = {
  ...ANNOTATION_FIELD_TABLES,
  ...LINE_FIELD_TABLES,
};

test("a placed Annotation tool opens its Settings where its content is entered; one with nothing to enter and a line do not", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state, entries } = await ready(storage, {
    placedSettingsTab: (tool) =>
      placedDrawingSettingsTab(tool, PLACED_TABLES[tool] ?? null),
  });
  const clicks = [at(1, 100), at(3, 110)];
  let placed = 0;
  /** Places a `tool` drawing (the overlays are numbered as they are armed). */
  const place = (tool: Exclude<DrawingTool, GlyphTool>) => {
    placed += 1;
    const id = `drawing_${placed}`;
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    const count = rule.kind === "fixed" ? rule.count : rule.min;
    controller.armTool({ kind: "drawing", tool });
    chart.draw(id, clicks.slice(0, count));
    const request = state().settingsRequest;
    controller.closeSettings();
    return { id, request };
  };

  // The text tools open on their Text tab: the texts, a table's cells, a signpost's label.
  const texts: readonly Exclude<DrawingTool, GlyphTool>[] = [
    "note",
    "pin",
    "table",
    "callout",
    "comment",
    "signpost",
  ];
  texts.forEach((tool) => {
    const { id, request } = place(tool);
    assert.deepEqual(request, { kind: "stored", ids: [id], tab: "text" }, tool);
  });
  // The Image opens on its Style tab, where its file is picked.
  const image = place("image");
  assert.deepEqual(image.request, {
    kind: "stored",
    ids: [image.id],
    tab: "style",
  });
  // The price labels and the flag have nothing to enter; a line's Text tab is not asked for.
  const silent: readonly Exclude<DrawingTool, GlyphTool>[] = [
    "priceNote",
    "priceLabel",
    "flagMark",
    "trendLine",
  ];
  silent.forEach((tool) => {
    assert.equal(place(tool).request, null, tool);
  });

  await settle();
  // Each is saved as placed, with one undo entry.
  assert.equal(storage.byId("drawing_4").tool, "callout");
  assert.equal(storage.byId(image.id).tool, "image");
  assert.equal(entries.length, texts.length + 1 + silent.length);

  // The Text tool is not saved before it has text: its text edit carries the unsaved note,
  // which the Settings dialog opens on (its Text tab), and nothing is saved or undoable yet.
  controller.armTool({ kind: "drawing", tool: "textNote" });
  const note = `drawing_${placed + 1}`;
  chart.draw(note, clicks.slice(0, 1));
  assert.equal(state().settingsRequest, null);
  const edit = state().textEdit;
  assert.ok(edit !== null && edit.isNew);
  assert.deepEqual(
    { id: edit.id, text: edit.text, draft: edit.draft.id },
    { id: note, text: "", draft: note }
  );
  assert.equal(edit.draft.tool, "textNote");
  assert.equal(entries.length, texts.length + 1 + silent.length);
});

test("a finished measure stays until a further click, Esc or another tool", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  const from = { x: 100, y: 100 };

  controller.armTool({ kind: "measure" });
  // The click that ends the measure does not remove it.
  controller.pointerDown({ button: 0, shift: false, mod: false, ...from });
  chart.draw("drawing_1", [at(1, 100), at(3, 110)]);
  assert.equal(controller.pointerUp({ button: 0, ...from }), false);
  assert.ok(chart.overlays.has("drawing_1"));
  assert.equal(state().measureShown, true);
  assert.equal(state().armed, null);

  // A drag of the chart keeps it; a click removes it.
  assert.equal(pressAndRelease(controller, from, { x: 140, y: 100 }), false);
  assert.ok(chart.overlays.has("drawing_1"));
  assert.equal(pressAndRelease(controller, from, { x: 102, y: 101 }), true);
  assert.equal(chart.overlays.has("drawing_1"), false);
  assert.equal(state().measureShown, false);

  // Esc removes it.
  controller.armTool({ kind: "measure" });
  chart.draw("drawing_2", [at(1, 100), at(3, 110)]);
  assert.equal(state().measureShown, true);
  controller.disarm();
  assert.equal(chart.overlays.has("drawing_2"), false);
  assert.equal(state().measureShown, false);

  // Another tool removes it.
  controller.armTool({ kind: "measure" });
  chart.draw("drawing_3", [at(1, 100), at(3, 110)]);
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  assert.equal(chart.overlays.has("drawing_3"), false);
  assert.equal(state().measureShown, false);
  await settle();
  assert.equal(storage.upserts.length, 0);
});

test("the point at the engine's step follows the pointer and snaps, not the last point", async () => {
  const storage = new MemoryStorage();
  const chart = new FakeChart();
  chart.indicators = [
    rsi("pane_rsi", [50, 50, 50, 50, 50, 50, 50, 50, 50, 50]),
  ];
  const { controller } = await ready(
    storage,
    {
      magnet: "weak_magnet",
      settings: settings({ snapToIndicators: true }),
    },
    chart
  );
  controller.armTool({ kind: "drawing", tool: "trendLine" });

  // The first point is placed while a later one is already there.
  const placing = [at(3, 55), at(6, 58)];
  chart.drawing("drawing_1", placing, "pane_rsi", 1);
  assert.equal(placing[0]?.value, 50);
  assert.equal(placing[1]?.value, 58);
});

test("a tap places a position with its profit and stop levels; a move keeps the template's", async () => {
  const storage = new MemoryStorage();
  const { chart, controller } = await ready(storage);
  controller.armTool({ kind: "drawing", tool: "longPosition" });

  // A tap: the template never drew the overlay, so it placed no levels.
  chart.clickPoint("drawing_1", at(2, 100));
  const placed = chart.get("drawing_1").points;
  // 20 bars on (past the bars at the bar spacing); a tenth of the 600 px pane's prices away.
  assert.deepEqual(placed, [
    at(2, 100),
    { dataIndex: 22, timestamp: 22 * MINUTE, value: 160 },
    { dataIndex: 22, timestamp: 22 * MINUTE, value: 40 },
  ]);
  chart.draw("drawing_1", [...placed]);
  await settle();
  assert.deepEqual(storage.byId("drawing_1").points, [
    point(2, 100),
    point(22, 160),
    point(22, 40),
  ]);

  controller.armTool({ kind: "drawing", tool: "shortPosition" });
  const moved = [at(2, 100), at(9, 90), at(9, 110)];
  chart.drawing("drawing_2", moved, undefined, 1);
  assert.deepEqual(moved, [at(2, 100), at(9, 90), at(9, 110)]);
});

test("an emoji's size corner and rotation handle change it in one Style entry each", async () => {
  const storage = new MemoryStorage([drawingOf("emoji", "e", [point(3, 500)])]);
  const { chart, entries } = await ready(storage);
  const before = storage.byId("e");
  assert.ok(before.tool === "emoji");
  const label = drawingCommandLabel("style", [
    DRAWING_TOOL_DEFINITIONS.emoji.label,
  ]);

  // The corner goes 40 px right and 20 px down of the centre.
  chart.drag("e", { figure: "handle:size", bars: 4, value: -20 });
  await settle();
  const sized = storage.byId("e");
  assert.ok(sized.tool === "emoji");
  assert.equal(sized.properties.size, 60);
  assert.equal(sized.properties.angle, before.properties.angle);
  assert.deepEqual(sized.points, before.points);
  assert.deepEqual(chart.get("e").points, [
    { timestamp: 3 * MINUTE, value: 500 },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.label, label);

  // The rotation handle goes right of the centre: a quarter turn.
  chart.drag("e", { figure: "handle:rotation", bars: 3, value: 0 });
  await settle();
  const turned = storage.byId("e");
  assert.ok(turned.tool === "emoji");
  assert.equal(turned.properties.angle, 90);
  assert.equal(turned.properties.size, 60);
  assert.equal(entries.length, 2);

  entries[1]?.undo();
  entries[0]?.undo();
  await settle();
  assert.equal(storage.snapshot(), JSON.stringify([before]));
});

test("a click on the empty chart clears a selection select made; a drag or a click on a drawing does not", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller, state } = await ready(storage);
  const from = { x: 100, y: 100 };
  controller.select(["a"]);

  assert.equal(pressAndRelease(controller, from, { x: 130, y: 120 }), false);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });

  // The press on a drawing leaves the selection to that drawing's click.
  chart.hover("b");
  assert.equal(pressAndRelease(controller, from, { x: 101, y: 100 }), false);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  chart.leave("b");

  // The right button opens the context menu: no click either.
  controller.pointerDown({ button: 2, shift: false, mod: false, ...from });
  assert.equal(controller.pointerUp({ button: 2, ...from }), false);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });

  assert.equal(pressAndRelease(controller, from, { x: 102, y: 102 }), true);
  assert.equal(state().selection, null);
  assert.equal(overlayFlag(chart, "a", "selected"), false);
});

/** The default figures the overlay `id` has now (its template's, or the controller's). */
function defaultFigures(chart: FakeChart, id: string) {
  const [overlay] = chart.getOverlays({ id });
  assert.ok(overlay, `overlay ${id} exists`);
  return {
    point: overlay.needDefaultPointFigure,
    xAxis: overlay.needDefaultXAxisFigure,
    yAxis: overlay.needDefaultYAxisFigure,
  };
}

const NO_ENGINE_LOOK = { handles: false, axisLabels: false };
const CLICKED_LOOK = { handles: true, axisLabels: true };
const TEMPLATE_FIGURES = { point: true, xAxis: true, yAxis: true };

test("Esc deselects the clicked drawing completely: no handles or axis labels; hover shows its handles; a click selects it again", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);
  chart.click("a");
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  assert.deepEqual(chart.engineLook("a"), CLICKED_LOOK);

  controller.deselect();
  assert.equal(state().selection, null);
  assert.equal(overlayFlag(chart, "a", "selected"), false);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // Under the pointer it shows its handles, as any drawing does; no axis labels.
  chart.hover("a");
  assert.deepEqual(chart.engineLook("a"), {
    handles: true,
    axisLabels: false,
  });
  chart.leave("a");
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  chart.click("a");
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  assert.deepEqual(chart.engineLook("a"), CLICKED_LOOK);

  // Once the engine's click is elsewhere, the drawing has its template's figures again.
  controller.deselect();
  chart.clickChart();
  assert.deepEqual(defaultFigures(chart, "a"), TEMPLATE_FIGURES);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);
});

test("a selection made without a click leaves the clicked drawing without its selected look", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller, state, held } = await ready(storage);
  chart.click("a");

  controller.select(["b"]);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);
  controller.select(["b", "a"]);
  assert.deepEqual(chart.engineLook("a"), CLICKED_LOOK);

  // Ctrl+click takes it out of the selection.
  held.mod = true;
  chart.click("a");
  held.mod = false;
  assert.deepEqual(state().selection, { kind: "stored", ids: ["b"] });
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // Clone selects the copy only.
  chart.click("a");
  controller.cloneDrawings(["a"]);
  await settle();
  const clone = state().selected?.id;
  assert.ok(clone !== undefined && clone !== "a");
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);
  controller.removeSelection();
  await settle();
  assert.equal(state().selection, null);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // Another drawing clicked: the engine's click moves and "a" has its template's figures.
  chart.click("b");
  assert.deepEqual(defaultFigures(chart, "a"), TEMPLATE_FIGURES);
  assert.deepEqual(chart.engineLook("b"), CLICKED_LOOK);
});

test("the clicked drawing in the selection shows its time labels: they follow the engine's click and the selection", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4)]);
  const { chart, controller, state, held } = await ready(storage);
  const labelled = () =>
    [...chart.overlays.keys()].filter((id) =>
      overlayFlag(chart, id, "timeLabels")
    );
  assert.deepEqual(labelled(), []);

  chart.click("a");
  await settle();
  assert.deepEqual(labelled(), ["a"]);
  chart.click("b");
  await settle();
  assert.deepEqual(labelled(), ["b"]);

  // Ctrl+click adds "a": the engine holds "a" as clicked now, so "a" shows them, "b" not.
  held.mod = true;
  chart.click("a");
  await settle();
  held.mod = false;
  assert.deepEqual(state().selection, { kind: "stored", ids: ["b", "a"] });
  assert.deepEqual(labelled(), ["a"]);

  // A selection made without a click: with the clicked drawing out of it, none shows them.
  controller.select(["b"]);
  assert.deepEqual(labelled(), []);
  controller.select(["b", "a"]);
  assert.deepEqual(labelled(), ["a"]);

  // Esc, then a click on the chart after a click on "b".
  controller.deselect();
  assert.deepEqual(labelled(), []);
  chart.click("b");
  await settle();
  assert.deepEqual(labelled(), ["b"]);
  chart.clickChart();
  assert.equal(state().selection, null);
  assert.deepEqual(labelled(), []);

  // A new drawing: its last click makes the engine hold it as clicked and selects it.
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  chart.draw("drawing_1", [
    { dataIndex: 5, timestamp: 5 * MINUTE, value: 100 },
    { dataIndex: 7, timestamp: 7 * MINUTE, value: 110 },
  ]);
  chart.click("drawing_1");
  await settle();
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.deepEqual(labelled(), ["drawing_1"]);
});

test("a removed drawing that undo brings back does not look selected", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state, entries } = await ready(storage);
  chart.click("a");
  assert.equal(controller.removeSelection(), true);
  await settle();
  assert.equal(chart.overlays.has("a"), false);

  entries[entries.length - 1]?.undo();
  await settle();
  assert.equal(chart.overlays.has("a"), true);
  assert.equal(state().selection, null);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  chart.clickChart();
  assert.deepEqual(defaultFigures(chart, "a"), TEMPLATE_FIGURES);
  chart.click("a");
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  assert.deepEqual(chart.engineLook("a"), CLICKED_LOOK);
});

test("after Clone, a drag and a Delete of the copy leave the original without its selected look", async () => {
  const storage = new MemoryStorage([ray("a", 1, 2)]);
  const { chart, controller, state } = await ready(storage);
  chart.hover("a");
  chart.click("a");
  // The pointer goes to the floating toolbar: More → Clone.
  chart.leave("a");
  controller.cloneDrawings(["a"]);
  await settle();
  const clone = state().selected?.id;
  assert.ok(clone !== undefined && clone !== "a");
  assert.deepEqual(state().selection, { kind: "stored", ids: [clone] });
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // The copy lies on the original, on top: the press drags the copy up. A drag is no click,
  // so the engine still holds the original as clicked.
  chart.hover(clone);
  chart.drag(clone, { bars: 0, value: 6 });
  await settle();
  assert.equal(controller.drawing(clone)?.points[0]?.value, 106);
  assert.equal(controller.drawing("a")?.points[0]?.value, 100);
  assert.deepEqual(state().selection, { kind: "stored", ids: [clone] });
  assert.equal(overlayFlag(chart, clone, "selected"), true);
  assert.equal(overlayFlag(chart, "a", "selected"), false);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // Delete removes the copy: nothing looks selected.
  assert.equal(controller.removeSelection(), true);
  await settle();
  assert.equal(chart.overlays.has(clone), false);
  assert.equal(state().selection, null);
  assert.equal(overlayFlag(chart, "a", "selected"), false);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);
});

test("a drawn Trendline removed from its toolbar and brought back by Undo looks and acts unselected", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state, entries } = await ready(storage);
  // The Trendline tool and two clicks: the engine ends the drawing, then runs the last click
  // on it, so the drawing is selected and the engine holds it as clicked.
  controller.armTool({ kind: "drawing", tool: "trendLine" });
  chart.draw("drawing_1", [
    { dataIndex: 1, timestamp: MINUTE, value: 100 },
    { dataIndex: 5, timestamp: 5 * MINUTE, value: 120 },
  ]);
  chart.click("drawing_1");
  chart.hover("drawing_1");
  await settle();
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.deepEqual(chart.engineLook("drawing_1"), CLICKED_LOOK);

  // The pointer goes to the floating toolbar: Remove.
  chart.leave("drawing_1");
  assert.equal(controller.removeSelection(), true);
  await settle();
  assert.equal(chart.overlays.has("drawing_1"), false);

  // Top toolbar: Undo "Remove Trendline".
  const removal = entries[entries.length - 1];
  assert.equal(removal?.label, "Remove Trendline");
  removal?.undo();
  await settle();
  assert.equal(chart.overlays.has("drawing_1"), true);
  assert.equal(state().selection, null);
  assert.equal(overlayFlag(chart, "drawing_1", "selected"), false);
  assert.deepEqual(chart.engineLook("drawing_1"), NO_ENGINE_LOOK);

  // The pointer passes over the line: its handles only while on it. Delete removes nothing.
  chart.hover("drawing_1");
  assert.deepEqual(chart.engineLook("drawing_1"), {
    handles: true,
    axisLabels: false,
  });
  chart.leave("drawing_1");
  assert.deepEqual(chart.engineLook("drawing_1"), NO_ENGINE_LOOK);
  assert.equal(controller.removeSelection(), false);
  await settle();
  assert.equal(chart.overlays.has("drawing_1"), true);
  assert.equal(controller.drawing("drawing_1")?.tool, "trendLine");

  // A click selects it again, with the whole selected look.
  chart.hover("drawing_1");
  chart.click("drawing_1");
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.deepEqual(chart.engineLook("drawing_1"), CLICKED_LOOK);
});

test("a Text placed with a click and saved with Ok is selected: its floating toolbar, not a handle alone", async () => {
  const storage = new MemoryStorage();
  const { chart, controller, state } = await ready(storage);
  // The Text tool and one click: the engine ends the drawing, then runs the click on it, so it
  // holds the text as clicked while the text dialog is open; the text is not stored yet.
  controller.armTool({ kind: "drawing", tool: "textNote" });
  chart.draw("drawing_1", [{ timestamp: 3 * MINUTE, value: 105 }]);
  chart.click("drawing_1");
  assert.equal(state().selection, null);
  assert.equal(state().textEdit?.id, "drawing_1");

  // Ok in the dialog: the stored text is the selected drawing (its floating toolbar shows).
  controller.saveText("Second text");
  await settle();
  assert.equal(storage.byId("drawing_1").tool, "textNote");
  assert.deepEqual(state().selection, { kind: "stored", ids: ["drawing_1"] });
  assert.deepEqual(state().selected, {
    id: "drawing_1",
    tool: "textNote",
    locked: false,
  });
  assert.equal(overlayFlag(chart, "drawing_1", "selected"), true);
  assert.deepEqual(chart.engineLook("drawing_1"), CLICKED_LOOK);

  // Esc deselects it completely: no handle stays.
  controller.deselect();
  assert.equal(state().selection, null);
  assert.equal(overlayFlag(chart, "drawing_1", "selected"), false);
  assert.deepEqual(chart.engineLook("drawing_1"), NO_ENGINE_LOOK);

  // A text whose placing click the engine no longer holds (a click elsewhere) stays unselected
  // and without the engine's handle.
  controller.armTool({ kind: "drawing", tool: "textNote" });
  chart.draw("drawing_2", [{ timestamp: 4 * MINUTE, value: 106 }]);
  chart.click("drawing_2");
  chart.clickChart();
  controller.saveText("Third text");
  await settle();
  assert.equal(storage.byId("drawing_2").tool, "textNote");
  assert.equal(state().selection, null);
  assert.deepEqual(chart.engineLook("drawing_2"), NO_ENGINE_LOOK);
});

test("a drawing shown again after a Hide, its interval or a removal under the pointer has no handles until the pointer is on it", async () => {
  const oneMinute = {
    interval: timeframeVisibilityInterval(60),
    barMs: MINUTE,
  };
  const fiveMinutes = {
    interval: timeframeVisibilityInterval(300),
    barMs: 5 * MINUTE,
  };
  const storage = new MemoryStorage([ray("a", 1, 2), ray("b", 3, 4, 110)]);
  const { chart, controller, entries, state } = await ready(storage, {
    timeframe: oneMinute,
  });
  const HOVERED_LOOK = { handles: true, axisLabels: false };

  // A click selects the line; the pointer leaves the chart straight onto its floating toolbar,
  // so the engine keeps its hover. More → Hide.
  chart.pointerMove("a");
  chart.click("a");
  assert.deepEqual(chart.engineLook("a"), CLICKED_LOOK);
  controller.setHidden(["a"], true);
  assert.equal(state().selection, null);
  assert.equal(controller.getHovered(), null);

  // Undo of Hide from the top toolbar, the pointer still off the chart: no handles.
  const hide = entries[entries.length - 1];
  assert.ok(hide);
  hide.undo();
  await settle();
  assert.equal(chart.get("a").options.visible, true);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);
  assert.equal(overlayFlag(chart, "a", "hovered"), false);

  // Back on the chart straight onto the line: the engine sends only its move. The handles show
  // under the pointer, with no axis labels, and go once it is off the line.
  chart.pointerMove("a");
  assert.deepEqual(chart.engineLook("a"), HOVERED_LOOK);
  assert.deepEqual(controller.getHovered(), { kind: "stored", id: "a" });
  chart.pointerMove(null);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // A right-click on the line (the engine's click is on the empty chart), Current interval only
  // from its menu, 5m, then 1m from the interval dialog, the pointer off the chart: no handles.
  chart.clickChart();
  chart.pointerMove("a");
  assert.equal(chart.rightClick("a"), true);
  assert.deepEqual(state().selection, { kind: "stored", ids: ["a"] });
  controller.setIntervalVisibility(
    ["a"],
    intervalVisibilityPreset("current_only", oneMinute.interval)
  );
  controller.setTimeframe(fiveMinutes);
  assert.equal(chart.get("a").options.visible, false);
  assert.equal(state().selection, null);
  controller.setTimeframe(oneMinute);
  assert.equal(chart.get("a").options.visible, true);
  assert.deepEqual(chart.engineLook("a"), NO_ENGINE_LOOK);

  // A move on the empty chart ends the engine's hover: the template's figures are back, and the
  // pointer on the line shows its handles.
  chart.pointerMove(null);
  assert.deepEqual(defaultFigures(chart, "a"), TEMPLATE_FIGURES);
  chart.pointerMove("a");
  assert.deepEqual(chart.engineLook("a"), HOVERED_LOOK);
  chart.pointerMove(null);

  // Hide all drawings and show them again, the pointer off the chart.
  chart.pointerMove("b");
  controller.setSettings(settings({ visible: false }));
  controller.setSettings(settings({ visible: true }));
  assert.equal(chart.get("b").options.visible, true);
  assert.deepEqual(chart.engineLook("b"), NO_ENGINE_LOOK);
  chart.pointerMove(null);
  assert.deepEqual(defaultFigures(chart, "b"), TEMPLATE_FIGURES);

  // Remove from the right-click menu, then Undo: no handles until the pointer is on it.
  chart.pointerMove("b");
  assert.equal(chart.rightClick("b"), true);
  assert.equal(controller.removeSelection(), true);
  await settle();
  assert.equal(chart.overlays.has("b"), false);
  entries[entries.length - 1]?.undo();
  await settle();
  assert.equal(chart.overlays.has("b"), true);
  assert.equal(state().selection, null);
  assert.deepEqual(chart.engineLook("b"), NO_ENGINE_LOOK);
  chart.pointerMove("b");
  assert.deepEqual(chart.engineLook("b"), HOVERED_LOOK);
  chart.pointerMove(null);
  assert.deepEqual(chart.engineLook("b"), NO_ENGINE_LOOK);
  assert.deepEqual(defaultFigures(chart, "b"), TEMPLATE_FIGURES);
});
