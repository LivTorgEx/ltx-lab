import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor } from "../display/chartColor";
import type { DrawingStorageArea } from "../drawings/browserDrawingStorage";
import type { ChartSettings } from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import { CHART_SETTINGS_DF } from "../utils/chart";
import {
  DEFAULT_SETTINGS_APPEARANCE,
  SETTINGS_TEMPLATES_KEY,
  SETTINGS_TEMPLATES_LOAD_FAILED,
  SETTINGS_TEMPLATES_SAVE_FAILED,
  decodeSettingsTemplates,
  encodeSettingsTemplates,
  loadSettingsTemplates,
  saveSettingsTemplates,
  settingsAppearance,
  withSettingsTemplate,
  withoutSettingsTemplate,
  type SettingsTemplates,
} from "./settingsTemplateStorage";

function memoryArea() {
  const items = new Map<string, string>();
  const area: DrawingStorageArea = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
  return { area, items };
}

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** A chart whose user changed several tabs of the Settings dialog. */
const CUSTOM: ChartSettings = {
  ...CHART_SETTINGS_DF,
  priceScale: "log",
  canvas: {
    ...CHART_SETTINGS_DF.canvas,
    gridVertical: false,
    crosshairStyle: "dotted",
    watermark: true,
    marginTop: 30,
    marginRightBars: 12,
    paneSeparatorColor: paletteColor("#ff8800", 0.5),
  },
  statusLine: {
    ...CHART_SETTINGS_DF.statusLine,
    titleFormat: "ticker",
    backgroundOpacity: 25,
  },
  timeScale: {
    ...CHART_SETTINGS_DF.timeScale,
    dateFormat: "yyyy-MM-dd",
    hours: "12",
  },
  symbol: { precision: 3 },
};

const TEMPLATES: SettingsTemplates = [
  { name: "Clean", appearance: settingsAppearance(CUSTOM) },
  { name: "Default", appearance: DEFAULT_SETTINGS_APPEARANCE },
];

test("saved templates load back with every appearance field", () => {
  const { area, items } = memoryArea();
  const told: (string | null)[] = [];

  assert.equal(
    saveSettingsTemplates(area, TEMPLATES, "chart-1", {
      notify: (sourceId) => told.push(sourceId),
    }),
    true
  );

  assert.ok(items.has(SETTINGS_TEMPLATES_KEY));
  assert.deepEqual(told, ["chart-1"]);
  assert.deepEqual(loadSettingsTemplates(area), TEMPLATES);
  const stored: JsonValue = JSON.parse(
    items.get(SETTINGS_TEMPLATES_KEY) ?? "null"
  );
  assert.equal(jsonObject(stored)?.["schemaVersion"], 1);
});

test("a template holds the appearance only, not the chart's data or alerts", () => {
  const appearance = settingsAppearance({
    ...CUSTOM,
    timeframe: 60,
    alerts: { activeOnly: true },
  });
  const stored: JsonValue = JSON.parse(
    encodeSettingsTemplates([{ name: "Look", appearance }])
  );
  const templates = jsonObject(stored)?.["templates"];
  const first = Array.isArray(templates) ? templates[0] : undefined;
  const keys = Object.keys(
    jsonObject(jsonObject(first)?.["appearance"]) ?? {}
  ).sort();
  assert.deepEqual(keys, [
    "canvas",
    "chartStyles",
    "priceScale",
    "scale",
    "statusLine",
    "symbol",
    "timeScale",
  ]);
});

test("Save as… with a saved name replaces it in place; remove drops one", () => {
  const replaced = withSettingsTemplate(TEMPLATES, {
    name: "Clean",
    appearance: DEFAULT_SETTINGS_APPEARANCE,
  });
  assert.deepEqual(
    replaced.map((template) => template.name),
    ["Clean", "Default"]
  );
  assert.deepEqual(replaced[0]?.appearance, DEFAULT_SETTINGS_APPEARANCE);

  const added = withSettingsTemplate(TEMPLATES, {
    name: "Wide",
    appearance: DEFAULT_SETTINGS_APPEARANCE,
  });
  assert.deepEqual(
    added.map((template) => template.name),
    ["Clean", "Default", "Wide"]
  );
  assert.deepEqual(
    withoutSettingsTemplate(added, "Default").map((template) => template.name),
    ["Clean", "Wide"]
  );
});

test("missing, corrupt or other-version documents give no templates", () => {
  assert.deepEqual(decodeSettingsTemplates(null), []);
  assert.deepEqual(decodeSettingsTemplates("{not json"), []);
  assert.deepEqual(decodeSettingsTemplates("[1,2]"), []);
  assert.deepEqual(
    decodeSettingsTemplates(
      JSON.stringify({
        schemaVersion: 2,
        templates: [{ name: "Clean", appearance: {} }],
      })
    ),
    []
  );
});

test("decode drops invalid and repeated templates and defaults invalid fields", () => {
  const templates = decodeSettingsTemplates(
    JSON.stringify({
      schemaVersion: 1,
      templates: [
        {
          name: "Partial",
          appearance: {
            canvas: { watermark: true, marginTop: 500, crosshairStyle: "wavy" },
          },
        },
        { name: "Partial", appearance: {} },
        { name: "  ", appearance: {} },
        { name: "No appearance", appearance: "dark" },
        { appearance: {} },
        "not a template",
      ],
    })
  );

  assert.deepEqual(
    templates.map((template) => template.name),
    ["Partial"]
  );
  const canvas = templates[0]?.appearance.canvas;
  assert.equal(canvas?.watermark, true);
  assert.equal(canvas?.marginTop, CHART_SETTINGS_DF.canvas.marginTop);
  assert.equal(canvas?.crosshairStyle, CHART_SETTINGS_DF.canvas.crosshairStyle);
  assert.deepEqual(
    templates[0]?.appearance.statusLine,
    CHART_SETTINGS_DF.statusLine
  );
});

test("a blocked read gives no templates and a notice", () => {
  const { area } = memoryArea();
  const blocked: DrawingStorageArea = {
    ...area,
    getItem: () => {
      throw namedError("SecurityError", "The operation is insecure.");
    },
  };
  const notices: KLineChartNotice[] = [];

  assert.deepEqual(
    loadSettingsTemplates(blocked, {
      onNotice: (notice) => notices.push(notice),
    }),
    []
  );
  assert.deepEqual(notices, [
    {
      kind: "failed",
      message: SETTINGS_TEMPLATES_LOAD_FAILED,
      error: "The operation is insecure.",
    },
  ]);
});

test("a full storage keeps the stored templates, says so and tells nobody", () => {
  const { area, items } = memoryArea();
  saveSettingsTemplates(area, TEMPLATES, null, { notify: () => undefined });
  const before = items.get(SETTINGS_TEMPLATES_KEY);
  const full: DrawingStorageArea = {
    ...area,
    setItem: () => {
      throw namedError("QuotaExceededError", "quota exceeded");
    },
  };
  const notices: KLineChartNotice[] = [];
  const told: (string | null)[] = [];

  const saved = saveSettingsTemplates(full, [], "chart-1", {
    onNotice: (notice) => notices.push(notice),
    notify: (sourceId) => told.push(sourceId),
  });

  assert.equal(saved, false);
  assert.equal(items.get(SETTINGS_TEMPLATES_KEY), before);
  assert.deepEqual(told, []);
  assert.deepEqual(notices, [
    {
      kind: "failed",
      message: `${SETTINGS_TEMPLATES_SAVE_FAILED}: browser storage is full`,
      error: "quota exceeded",
    },
  ]);
});
