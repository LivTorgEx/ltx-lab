import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor, themeColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import type { ChartSettings } from "../types/client/chart";
import {
  EMPTY_UNDO_STACK,
  pushUndo,
  redoStep,
  undoStep,
  type UndoEntry,
  type UndoStack,
} from "../undo/undoStack";
import { CHART_SETTINGS_DF } from "../utils/chart";
import {
  SETTINGS_UNDO_LABEL,
  chartColorPickerValue,
  commitSettingsDraft,
  pickedChartColor,
  settingsDialogPreview,
  withSettingsAppearance,
  type SettingsDraftStore,
} from "./useSettingsDraft";
import { DEFAULT_SETTINGS_APPEARANCE } from "./settingsTemplateStorage";

/** Stored settings with a write log and an undo stack, as a chart keeps them. */
function memoryStore(initial: ChartSettings) {
  let stored = initial;
  let undo: UndoStack = EMPTY_UNDO_STACK;
  const writes: Partial<ChartSettings>[] = [];
  const store: SettingsDraftStore = {
    read: () => stored,
    write: (update) => {
      const patch = update(stored);
      writes.push(patch);
      stored = { ...stored, ...patch };
    },
    push: (entry: UndoEntry) => {
      undo = pushUndo(undo, entry);
    },
  };
  return {
    store,
    writes,
    stored: () => stored,
    /** Changes the stored settings outside the dialog (another control). */
    set: (next: ChartSettings) => {
      stored = next;
    },
    entries: () => undo.past,
    undo: () => {
      const step = undoStep(undo);
      assert.ok(step);
      undo = step.stack;
      step.entry.undo();
    },
    redo: () => {
      const step = redoStep(undo);
      assert.ok(step);
      undo = step.stack;
      step.entry.redo();
    },
  };
}

const stored: ChartSettings = {
  ...CHART_SETTINGS_DF,
  timeframe: 3_600,
  canvas: { ...CHART_SETTINGS_DF.canvas, marginTop: 20, watermark: false },
  statusLine: { ...CHART_SETTINGS_DF.statusLine, volume: false },
};

/** The draft after the user switched the watermark on and set the top margin and volume. */
function edited(settings: ChartSettings): ChartSettings {
  return {
    ...settings,
    canvas: { ...settings.canvas, marginTop: 35, watermark: true },
    statusLine: { ...settings.statusLine, volume: true },
  };
}

test("Cancel restores: the preview is the stored settings and nothing is written", () => {
  const memory = memoryStore(stored);
  const draft = edited(memory.stored());

  // While the dialog is open the chart draws the draft.
  const preview = settingsDialogPreview(memory.stored(), draft);
  assert.equal(preview.canvas.marginTop, 35);
  assert.equal(preview.canvas.watermark, true);

  // Cancel drops the draft: the chart draws the stored settings again.
  assert.deepEqual(settingsDialogPreview(memory.stored(), null), stored);
  assert.equal(memory.writes.length, 0);
  assert.equal(memory.entries().length, 0);
  assert.deepEqual(memory.stored(), stored);
});

test("Ok writes once with one partial update and records one undo entry", () => {
  const memory = memoryStore(stored);

  assert.equal(
    commitSettingsDraft(edited(memory.stored()), memory.store),
    true
  );

  assert.equal(memory.writes.length, 1);
  assert.equal(memory.writes[0]?.canvas?.marginTop, 35);
  assert.equal(memory.writes[0]?.statusLine?.volume, true);
  // The partial update holds the dialog's keys only.
  assert.equal("timeframe" in (memory.writes[0] ?? {}), false);
  assert.equal("indicators" in (memory.writes[0] ?? {}), false);
  assert.equal(memory.stored().canvas.watermark, true);
  assert.equal(memory.entries().length, 1);
  assert.equal(memory.entries()[0]?.label, SETTINGS_UNDO_LABEL);
});

test("Ok without a change writes nothing and records nothing", () => {
  const memory = memoryStore(stored);

  assert.equal(commitSettingsDraft(memory.stored(), memory.store), false);

  assert.equal(memory.writes.length, 0);
  assert.equal(memory.entries().length, 0);
});

test("Undo after Ok restores the previous settings; Redo writes the draft again", () => {
  const memory = memoryStore(stored);
  commitSettingsDraft(edited(memory.stored()), memory.store);
  // Another control changes a key the dialog does not edit after Ok.
  memory.set({ ...memory.stored(), timeframe: 900 });

  memory.undo();

  assert.equal(memory.stored().canvas.marginTop, 20);
  assert.equal(memory.stored().canvas.watermark, false);
  assert.equal(memory.stored().statusLine.volume, false);
  assert.equal(memory.stored().timeframe, 900);

  memory.redo();

  assert.equal(memory.stored().canvas.marginTop, 35);
  assert.equal(memory.stored().canvas.watermark, true);
  assert.equal(memory.stored().timeframe, 900);
});

test("Ok keeps the stored values of the rows other controls own", () => {
  const memory = memoryStore(stored);
  const draft = {
    ...edited(memory.stored()),
    display: { ...memory.stored().display, priceAlerts: false },
  };
  // While the dialog was open, the Display menu hid the Y-axis and the open orders, and the
  // legend collapsed.
  memory.set({
    ...memory.stored(),
    scale: { ...memory.stored().scale, visible: false },
    display: { ...memory.stored().display, openOrders: false },
    statusLine: { ...memory.stored().statusLine, collapsed: true },
  });

  commitSettingsDraft(draft, memory.store);

  assert.equal(memory.stored().scale.visible, false);
  assert.equal(memory.stored().display.openOrders, false);
  assert.equal(memory.stored().statusLine.collapsed, true);
  // "Alert lines" is the dialog's.
  assert.equal(memory.stored().display.priceAlerts, false);
  assert.equal(memory.stored().canvas.marginTop, 35);
});

test("Apply defaults replaces the draft's appearance only", () => {
  const draft = {
    ...edited(stored),
    alerts: { activeOnly: true },
    timeframe: 60,
  };

  const applied = withSettingsAppearance(draft, DEFAULT_SETTINGS_APPEARANCE);

  assert.deepEqual(applied.canvas, CHART_SETTINGS_DF.canvas);
  assert.deepEqual(applied.statusLine, CHART_SETTINGS_DF.statusLine);
  assert.deepEqual(applied.alerts, { activeOnly: true });
  assert.equal(applied.timeframe, 60);
});

test("a theme colour shows its hex and keeps its token when only the opacity changes", () => {
  const theme = { ...DEFAULT_CHART_THEME, border: "rgb(31, 41, 55)" };
  const color = themeColor("border", 1);

  const shown = chartColorPickerValue(color, theme);
  assert.deepEqual(shown, { color: "#1f2937", opacity: 1 });

  assert.deepEqual(
    pickedChartColor(color, { color: "#1F2937", opacity: 0.4 }, theme),
    themeColor("border", 0.4)
  );
  assert.deepEqual(
    pickedChartColor(color, { color: "#ff0000", opacity: 0.4 }, theme),
    paletteColor("#ff0000", 0.4)
  );
  // A colour the picker cannot give as hex keeps the previous colour.
  assert.deepEqual(
    pickedChartColor(color, { color: "red", opacity: 1 }, theme),
    color
  );
});
