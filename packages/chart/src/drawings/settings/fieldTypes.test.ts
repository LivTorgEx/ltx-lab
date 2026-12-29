import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ActionCallback,
  ActionType,
  Coordinate,
  KLineData,
  OverlayFilter,
  Point,
} from "klinecharts";

import { paletteColor } from "../../display/chartColor";
import type { JsonObject, JsonValue } from "../../types/client/json";
import type { DrawingStorageError } from "../../types/client/notice";
import type { UndoEntry } from "../../undo/undoStack";
import {
  createDrawingController,
  type DrawingControllerChart,
  type DrawingControllerOverlay,
} from "../drawingController";
import { drawingCommandLabel } from "../drawingHistory";
import { DEFAULT_DRAWINGS } from "../drawingSettings";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import { drawingAtPoints, newDrawing, newDrawingBase } from "../serialize";
import type { Drawing, DrawingStorage, DrawingTool } from "../types";
import {
  applyTransientFields,
  cancelDrawingSettings,
  commitDrawingSettings,
  drawingFieldValues,
  drawingsWithToolbarItem,
  drawingsWithValue,
  drawingSettingsCommand,
  drawingWithFieldValues,
  drawingWithTool,
  drawingWithValue,
  fieldColor,
  fieldFlag,
  fieldImage,
  fieldNumber,
  fieldNumberInput,
  fieldValue,
  NOT_AN_IMAGE_ERROR,
  parseSeed,
  previewDrawingSettings,
  storeDrawingImage,
  withFieldValue,
  type DrawingFieldPath,
  type DrawingFieldTable,
  type DrawingFieldTables,
  type DrawingNumberField,
} from "./fieldTypes";
import { FIBONACCI_FIELD_TABLES } from "./fibonacciFields";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE = 60_000;
const WIDTH: [string, string] = ["stroke", "width"];

function drawingOf(tool: DrawingTool, id: string): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1 }),
    tool,
    [
      { timestamp: 2 * MINUTE, value: 100 },
      { timestamp: 5 * MINUTE, value: 104 },
    ]
  );
  assert.ok(drawing, `a ${tool} fits two points`);
  return drawing;
}

/** A `tool` drawing with as many points as the tool takes (two for an open tool). */
function drawingOfTool(tool: DrawingTool, id: string): Drawing {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1 }),
    tool,
    Array.from({ length: count }, (_, index) => ({
      timestamp: (2 + 3 * index) * MINUTE,
      value: 100 + 2 * index,
    }))
  );
  assert.ok(drawing, `a ${tool} fits ${count} points`);
  return drawing;
}

function widthOf(drawing: Drawing | null): number | null {
  return drawing === null
    ? null
    : fieldNumber(drawingFieldValues(drawing), WIDTH);
}

function withWidth(drawing: Drawing, width: number): Drawing {
  const next = drawingWithValue(drawing, WIDTH, width);
  assert.ok(next, "the edited width decodes");
  return next;
}

// ---------------------------------------------------------------------------------------------
// A chart and a storage without a canvas, for the controller the dialog edits through
// ---------------------------------------------------------------------------------------------

class FakeChart implements DrawingControllerChart {
  readonly id = "chart_a";
  readonly overlays = new Map<string, DrawingControllerOverlay>();
  private data: KLineData[] = [];
  private readonly actions = new Map<ActionType, Set<ActionCallback>>();

  private matching(filter: OverlayFilter = {}) {
    return [...this.overlays.values()].filter(
      ({ id, groupId }) =>
        (filter.id === undefined || filter.id === id) &&
        (filter.groupId === undefined || filter.groupId === groupId)
    );
  }

  getOverlays(filter?: OverlayFilter) {
    return this.matching(filter).map((overlay) => ({
      id: overlay.id ?? "",
      currentStep: -1,
      needDefaultPointFigure: overlay.needDefaultPointFigure ?? false,
      needDefaultXAxisFigure: overlay.needDefaultXAxisFigure ?? false,
      needDefaultYAxisFigure: overlay.needDefaultYAxisFigure ?? false,
    }));
  }

  createOverlay(value: DrawingControllerOverlay) {
    const id = value.id ?? `overlay_${this.overlays.size}`;
    this.overlays.set(id, { ...value, id });
    return id;
  }

  overrideOverlay(override: Partial<DrawingControllerOverlay>) {
    const targets = this.matching({
      id: override.id,
      groupId: override.groupId,
    });
    targets.forEach((overlay) => {
      const id = overlay.id ?? "";
      this.overlays.set(id, { ...overlay, ...override, id });
    });
    return targets.length > 0;
  }

  removeOverlay(filter?: OverlayFilter) {
    const targets = this.matching(filter);
    targets.forEach(({ id }) => this.overlays.delete(id ?? ""));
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

  getIndicators() {
    return [];
  }

  convertToPixel(points: Array<Partial<Point>>) {
    return points.map(() => ({ x: 0, y: 0 }));
  }

  convertFromPixel(coordinates: Array<Partial<Coordinate>>) {
    return coordinates.map(() => ({}));
  }

  getSymbol() {
    return { pricePrecision: 2 };
  }

  getBarSpace() {
    return { bar: 10 };
  }

  setBarSpace() {}

  getVisibleRange() {
    return { from: 0, to: this.data.length };
  }

  scrollToTimestamp() {}

  getSize() {
    return { width: 800, height: 600 };
  }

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

  /** What the overlay of `id` is drawn with (the measure `chartWith` puts in its styles). */
  drawnWidth(id: string): JsonValue | undefined {
    const styles = this.overlays.get(id)?.styles;
    return styles?.line?.size;
  }
}

class MemoryStorage implements DrawingStorage {
  upserts = 0;
  constructor(private drawings: Drawing[]) {}

  async load(): Promise<readonly Drawing[]> {
    return [...this.drawings];
  }

  async upsert(_symbolKey: string, drawing: Drawing) {
    this.upserts += 1;
    this.drawings = [
      ...this.drawings.filter(({ id }) => id !== drawing.id),
      drawing,
    ];
  }

  async remove(_symbolKey: string, ids: readonly string[]) {
    this.drawings = this.drawings.filter(({ id }) => !ids.includes(id));
  }

  stored(id: string): Drawing | null {
    return this.drawings.find((drawing) => drawing.id === id) ?? null;
  }
}

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * A chart showing the saved `drawings`, with its undo entries. The overlays are drawn with
 * `measure` of their drawing (the line width unless a test reads another property).
 */
async function chartWith(
  drawings: Drawing[],
  measure: (drawing: Drawing) => number | null = widthOf
) {
  const chart = new FakeChart();
  const storage = new MemoryStorage(drawings);
  const entries: UndoEntry[] = [];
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
    // The drawn line follows the measured property of the drawing.
    styles: (source) =>
      typeof source === "string"
        ? {}
        : { line: { size: measure(source) ?? 0 } },
    push: (entry) => entries.push(entry),
    onChange: () => undefined,
    onSaved: () => undefined,
    now: () => 5_000,
  });
  chart.setBars(10);
  await settle();
  return { chart, storage, entries, controller };
}

// ---------------------------------------------------------------------------------------------
// Field values
// ---------------------------------------------------------------------------------------------

test("a field edit changes its value only; the drawing keeps everything else", () => {
  const drawing = drawingOf("trendLine", "a");
  const values = drawingFieldValues(drawing);
  const next = drawingWithFieldValues(
    drawing,
    withFieldValue(values, WIDTH, 3)
  );
  assert.ok(next);
  assert.equal(widthOf(next), 3);
  assert.deepEqual(next.points, drawing.points);
  assert.deepEqual(
    withFieldValue(
      drawingFieldValues(next),
      WIDTH,
      fieldNumber(values, WIDTH) ?? 0
    ),
    values
  );
});

test("an edit that does not decode gives no drawing", () => {
  const drawing = drawingOf("trendLine", "a");
  assert.equal(drawingWithValue(drawing, ["stroke", "color"], "red"), null);
});

test("number inputs are kept in the field's range and empty is null only when allowed", () => {
  const bars: DrawingNumberField = {
    kind: "number",
    path: ["bars"],
    label: "Bars",
    min: 1,
    max: 500,
    integer: true,
  };
  assert.deepEqual(fieldNumberInput(bars, "12.6"), {
    kind: "value",
    value: 13,
  });
  assert.deepEqual(fieldNumberInput(bars, "900"), {
    kind: "value",
    value: 500,
  });
  assert.deepEqual(fieldNumberInput(bars, "0"), { kind: "value", value: 1 });
  assert.deepEqual(fieldNumberInput(bars, ""), { kind: "invalid" });
  assert.deepEqual(fieldNumberInput(bars, "abc"), { kind: "invalid" });
  assert.deepEqual(fieldNumberInput({ ...bars, nullable: true }, " "), {
    kind: "value",
    value: null,
  });
});

test("a seed is digits only, up to 4294967295", () => {
  assert.equal(parseSeed("1"), 1);
  assert.equal(parseSeed("4294967295"), 4294967295);
  assert.equal(parseSeed("4294967296"), null);
  assert.equal(parseSeed("-1"), null);
  assert.equal(parseSeed("1.5"), null);
  assert.equal(parseSeed(" 7"), null);
  assert.equal(parseSeed(""), null);
});

test("a transient drawing's edits go to its owner, one call per changed field", () => {
  const changes: [string, JsonValue][] = [];
  const fields: JsonObject = { seed: 1, volatility: "1" };
  applyTransientFields(
    { fields, onFieldChange: (key, value) => changes.push([key, value]) },
    { ...fields, seed: 77 }
  );
  assert.deepEqual(changes, [["seed", 77]]);
});

test("several drawings: a shared toolbar control changes every drawing that has it", () => {
  const lineTable: DrawingFieldTable = {
    inputs: [],
    style: [],
    text: [],
    toolbar: [{ kind: "line_width", path: WIDTH }],
  };
  const tables: DrawingFieldTables = {
    stored: (tool) => (tool === "trendLine" ? lineTable : null),
    transient: () => null,
  };
  const targets = drawingsWithToolbarItem(
    [
      drawingOf("trendLine", "a"),
      drawingOf("rectangle", "b"),
      drawingOf("trendLine", "c"),
    ],
    tables,
    "line_width"
  );
  assert.deepEqual(
    targets.map(({ drawing }) => drawing.id),
    ["a", "c"]
  );
  assert.deepEqual(drawingsWithValue(targets, 4).map(widthOf), [4, 4]);
});

// ---------------------------------------------------------------------------------------------
// Settings dialog: live preview, Cancel and Ok
// ---------------------------------------------------------------------------------------------

test("the dialog's edits show on the chart at once and Cancel restores the drawing", async () => {
  const original = withWidth(drawingOf("trendLine", "a"), 1);
  const { chart, storage, entries, controller } = await chartWith([original]);
  assert.equal(chart.drawnWidth("a"), 1);

  previewDrawingSettings(controller, [withWidth(original, 3)]);
  previewDrawingSettings(controller, [withWidth(original, 4)]);
  assert.equal(chart.drawnWidth("a"), 4);
  assert.equal(widthOf(controller.drawing("a")), 1);

  cancelDrawingSettings(controller);
  await settle();
  assert.equal(chart.drawnWidth("a"), 1);
  assert.equal(widthOf(controller.drawing("a")), 1);
  assert.equal(widthOf(storage.stored("a")), 1);
  assert.equal(storage.upserts, 0);
  assert.equal(entries.length, 0);
});

test("Ok saves the dialog's edits as one undo step", async () => {
  const original = withWidth(drawingOf("trendLine", "a"), 1);
  const { chart, storage, entries, controller } = await chartWith([original]);
  const moved = drawingAtPoints(withWidth(original, 4), [
    { timestamp: 3 * MINUTE, value: 101 },
    { timestamp: 6 * MINUTE, value: 105 },
  ]);
  assert.ok(moved);

  previewDrawingSettings(controller, [withWidth(original, 2)]);
  previewDrawingSettings(controller, [moved]);
  assert.equal(commitDrawingSettings(controller, [original], [moved]), true);
  await settle();

  assert.equal(entries.length, 1);
  assert.equal(chart.drawnWidth("a"), 4);
  assert.equal(widthOf(storage.stored("a")), 4);
  assert.deepEqual(controller.drawing("a")?.points, moved.points);

  const [entry] = entries;
  assert.ok(entry);
  entry.undo();
  await settle();
  assert.equal(widthOf(controller.drawing("a")), 1);
  assert.deepEqual(controller.drawing("a")?.points, original.points);
  assert.equal(chart.drawnWidth("a"), 1);

  entry.redo();
  await settle();
  assert.equal(widthOf(controller.drawing("a")), 4);
});

test("Ok with only new coordinates is a move, and Ok without a change saves nothing", async () => {
  const original = drawingOf("trendLine", "a");
  const { entries, controller } = await chartWith([original]);
  const label = DRAWING_TOOL_DEFINITIONS.trendLine.label;

  assert.equal(
    commitDrawingSettings(controller, [original], [original]),
    false
  );
  assert.equal(entries.length, 0);

  const moved = drawingAtPoints(original, [
    { timestamp: 4 * MINUTE, value: 100 },
    { timestamp: 8 * MINUTE, value: 104 },
  ]);
  assert.ok(moved);
  assert.equal(commitDrawingSettings(controller, [original], [moved]), true);
  assert.deepEqual(
    entries.map((entry) => entry.label),
    [drawingCommandLabel("move", [label])]
  );
});

// ---------------------------------------------------------------------------------------------
// Array items: a number key in a field path
// ---------------------------------------------------------------------------------------------

const BAND_2_ENABLED: DrawingFieldPath = ["inputs", "bands", 1, "enabled"];
const BAND_3_MULTIPLIER: DrawingFieldPath = [
  "inputs",
  "bands",
  2,
  "multiplier",
];

test("a number key reads one band of an Anchored VWAP, and an edit there changes that band only", () => {
  const vwap = drawingOfTool("anchoredVwap", "v");
  const values = drawingFieldValues(vwap);
  assert.equal(fieldFlag(values, BAND_2_ENABLED), false);
  assert.equal(fieldNumber(values, BAND_3_MULTIPLIER), 3);

  const enabled = drawingWithValue(vwap, BAND_2_ENABLED, true);
  assert.ok(enabled, "the band toggle decodes");
  const wider = drawingWithValue(enabled, BAND_3_MULTIPLIER, 2.5);
  assert.ok(wider, "the band multiplier decodes");
  assert.deepEqual(
    wider.tool === "anchoredVwap" ? wider.properties.inputs.bands : null,
    [
      { enabled: true, multiplier: 1 },
      { enabled: true, multiplier: 2 },
      { enabled: false, multiplier: 2.5 },
    ]
  );
  // The edits copied the bands: the drawing before keeps its own.
  assert.equal(fieldFlag(values, BAND_2_ENABLED), false);
  assert.equal(fieldFlag(drawingFieldValues(vwap), BAND_2_ENABLED), false);
});

test("a number key past the end of an array, or on a value that is not an array, finds nothing", () => {
  const values = drawingFieldValues(drawingOfTool("anchoredVwap", "v"));
  assert.equal(
    withFieldValue(values, ["inputs", "bands", 4, "enabled"], true),
    values
  );
  assert.equal(
    fieldValue(values, ["inputs", "bands", 4, "enabled"]),
    undefined
  );
  assert.equal(fieldValue(values, ["inputs", 0]), undefined);
  assert.equal(fieldValue(values, ["inputs", "bands", "0"]), undefined);
});

// ---------------------------------------------------------------------------------------------
// Image: the picked file of the Image tool
// ---------------------------------------------------------------------------------------------

const PNG = new Blob(["png"], { type: "image/png" });
const IMAGE_URL = "https://images.example/drawing.png";
const DATA_URL = "data:image/png;base64,cG5n";

function errorLog() {
  const errors: DrawingStorageError[] = [];
  return { errors, report: (error: DrawingStorageError) => errors.push(error) };
}

function noDataUrl(): Promise<string> {
  return Promise.reject(
    new Error("a storage with storeImage reads no data URL")
  );
}

test("a picked image goes to the storage's storeImage when it has one; the drawing keeps the URL", async () => {
  const stored: Blob[] = [];
  const { errors, report } = errorLog();
  const source = await storeDrawingImage(
    PNG,
    {
      storeImage: async (image) => {
        stored.push(image);
        return IMAGE_URL;
      },
    },
    noDataUrl,
    report,
    SYMBOL
  );
  assert.deepEqual(source, { kind: "url", value: IMAGE_URL });
  assert.deepEqual(stored, [PNG]);
  assert.deepEqual(errors, []);

  assert.ok(source);
  const picked = drawingWithValue(
    drawingOfTool("image", "i"),
    ["source"],
    source
  );
  assert.ok(picked, "the picked image decodes");
  assert.deepEqual(fieldImage(drawingFieldValues(picked), ["source"]), source);
});

test("without storeImage a picked image is kept in the drawing as a data URL", async () => {
  const { errors, report } = errorLog();
  const source = await storeDrawingImage(
    PNG,
    {},
    async () => DATA_URL,
    report,
    SYMBOL
  );
  assert.deepEqual(source, { kind: "dataUrl", value: DATA_URL });
  assert.deepEqual(errors, []);
});

test("a failed image store or read is reported as a storage error and keeps nothing", async () => {
  const { errors, report } = errorLog();
  const refused = await storeDrawingImage(
    PNG,
    { storeImage: () => Promise.reject(new Error("upload refused")) },
    noDataUrl,
    report,
    SYMBOL
  );
  const unread = await storeDrawingImage(
    PNG,
    {},
    () => Promise.reject(new Error("file gone")),
    report,
    SYMBOL
  );
  const empty = await storeDrawingImage(
    PNG,
    { storeImage: async () => "" },
    noDataUrl,
    report,
    SYMBOL
  );
  assert.deepEqual([refused, unread, empty], [null, null, null]);
  assert.deepEqual(
    errors.map(({ operation, symbolKey, message, error }) => ({
      operation,
      symbolKey,
      message,
      error,
    })),
    [
      {
        operation: "image",
        symbolKey: SYMBOL,
        message: "The image could not be saved",
        error: "upload refused",
      },
      {
        operation: "image",
        symbolKey: SYMBOL,
        message: "The image could not be loaded",
        error: "file gone",
      },
      {
        operation: "image",
        symbolKey: SYMBOL,
        message: "The image could not be saved",
        error: null,
      },
    ]
  );
});

test("a picked file that is not an image is neither stored nor read, and is reported", async () => {
  const { errors, report } = errorLog();
  let calls = 0;
  const source = await storeDrawingImage(
    new Blob(["notes"], { type: "text/plain" }),
    {
      storeImage: async () => {
        calls += 1;
        return IMAGE_URL;
      },
    },
    async () => {
      calls += 1;
      return DATA_URL;
    },
    report,
    SYMBOL
  );
  assert.equal(source, null);
  assert.equal(calls, 0);
  assert.deepEqual(
    errors.map(({ operation, error }) => ({ operation, error })),
    [{ operation: "image", error: NOT_AN_IMAGE_ERROR }]
  );
});

// ---------------------------------------------------------------------------------------------
// Tool field: the pitchforks' Style switches the tool in place
// ---------------------------------------------------------------------------------------------

test("a tool switch keeps the drawing's id, points and properties and is a style edit", () => {
  const pitchfork = drawingWithValue(
    drawingOfTool("pitchfork", "p"),
    ["extendLines"],
    true
  );
  assert.ok(pitchfork);
  const schiff = drawingWithTool(pitchfork, "schiffPitchfork");
  assert.ok(schiff, "a Schiff pitchfork fits the pitchfork's points");
  assert.equal(schiff.tool, "schiffPitchfork");
  assert.equal(schiff.id, pitchfork.id);
  assert.deepEqual(schiff.points, pitchfork.points);
  assert.deepEqual(drawingFieldValues(schiff), drawingFieldValues(pitchfork));
  assert.equal(drawingSettingsCommand(pitchfork, schiff), "style");

  assert.equal(drawingWithTool(pitchfork, "pitchfork"), pitchfork);
  assert.equal(
    drawingWithTool(pitchfork, "trendLine"),
    null,
    "a trend line does not take three points"
  );
});

// ---------------------------------------------------------------------------------------------
// Floating toolbar colour: previewed while the picker is open, saved once when it closes
// ---------------------------------------------------------------------------------------------

function lineOpacityOf(drawing: Drawing | null): number | null {
  return drawing === null
    ? null
    : (fieldColor(drawingFieldValues(drawing), ["stroke", "color"])?.opacity ??
        null);
}

test("an opacity drag in the toolbar's colour picker is previewed and saved as one undo step", async () => {
  const original = drawingOfTool("trendLine", "a");
  const before = lineOpacityOf(original);
  const { chart, storage, entries, controller } = await chartWith(
    [original],
    lineOpacityOf
  );
  const picked = (opacity: number) => {
    const next = drawingWithValue(
      original,
      ["stroke", "color"],
      paletteColor("#ef4444", opacity)
    );
    assert.ok(next);
    return next;
  };

  // Three picks while the picker is open: the chart shows each, nothing is saved.
  [0.8, 0.5, 0.3].forEach((opacity) =>
    previewDrawingSettings(controller, [picked(opacity)])
  );
  await settle();
  assert.equal(chart.drawnWidth("a"), 0.3);
  assert.equal(lineOpacityOf(storage.stored("a")), before);
  assert.equal(storage.upserts, 0);
  assert.equal(entries.length, 0);

  // The picker closes: the last pick is saved once.
  assert.equal(
    commitDrawingSettings(controller, [original], [picked(0.3)]),
    true
  );
  await settle();
  assert.equal(entries.length, 1);
  assert.equal(lineOpacityOf(storage.stored("a")), 0.3);
  assert.equal(chart.drawnWidth("a"), 0.3);

  const [entry] = entries;
  assert.ok(entry);
  entry.undo();
  await settle();
  assert.equal(lineOpacityOf(controller.drawing("a")), before);
  assert.equal(chart.drawnWidth("a"), before);
});

// ---------------------------------------------------------------------------------------------
// Font size field
// ---------------------------------------------------------------------------------------------

test("a size picked in a Fibonacci tool's Font size field is kept, also one the menu does not list", () => {
  let checked = 0;
  Object.entries(FIBONACCI_FIELD_TABLES).forEach(([tool, table]) => {
    const definition = Object.values(DRAWING_TOOL_DEFINITIONS).find(
      (entry) => entry.tool === tool
    );
    assert.ok(definition, tool);
    table.style.forEach((field) => {
      if (field.kind !== "font_size") {
        return;
      }
      const drawing = drawingOfTool(definition.tool, tool);
      const sized = drawingWithValue(drawing, field.path, 18);
      assert.ok(sized, `${tool}: the font size decodes`);
      assert.equal(fieldNumber(drawingFieldValues(sized), field.path), 18);
      checked += 1;
    });
  });
  assert.ok(checked > 0, "the Fibonacci tables have Font size fields");
});
