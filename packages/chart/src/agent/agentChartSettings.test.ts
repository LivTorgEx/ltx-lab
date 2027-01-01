import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_FEATURES_FULL } from "../types/client/features";
import type { ChartSettings } from "../types/client/chart";
import type { JsonObject } from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import type { SymbolType } from "../types/client/symbol";
import type { UndoEntry } from "../undo/undoStack";
import { parseChartSettings } from "../utils/chart";
import type { SettingsTemplates } from "../settings/settingsTemplateStorage";
import { agentSettings, type AgentSettingsContext } from "./agentChartSettings";

const CHART_KEY = "okx_btc_usdt_swap";
const SYMBOLS: readonly SymbolType[] = [
  { id: 1, symbol: "BTC-USDT", symbol_key: CHART_KEY },
  { id: 2, symbol: "ETH-USDT", symbol_key: "okx_eth_usdt_swap" },
];

type Harness = {
  context: AgentSettingsContext;
  settings: () => ChartSettings;
  writes: () => number;
  entries: UndoEntry[];
  templates: () => SettingsTemplates;
  notices: KLineChartNotice[];
  remembered: string[];
};

/** The settings commands over settings kept in memory, with the given chart parts. */
function harness(parts: Partial<AgentSettingsContext> = {}): Harness {
  let settings = parseChartSettings(null);
  let writes = 0;
  let saved: SettingsTemplates = [];
  const entries: UndoEntry[] = [];
  const notices: KLineChartNotice[] = [];
  const remembered: string[] = [];
  const context: AgentSettingsContext = {
    store: {
      read: () => settings,
      write: (update) => {
        writes += 1;
        settings = { ...settings, ...update(settings) };
      },
      push: (entry) => entries.push(entry),
    },
    features: CHART_FEATURES_FULL,
    intervals: {
      supported: [60, 300, 3600],
      canAggregate: (seconds) => seconds === 120,
      isTimeframeAllowed: undefined,
    },
    chartTypes: { priceTickSize: 0.1, replay: false },
    drawings: null,
    templates: {
      get templates() {
        return saved;
      },
      update: (change) => {
        saved = change(saved);
        return true;
      },
    },
    compare: {
      symbols: SYMBOLS,
      chartSymbolKey: CHART_KEY,
      remember: (key) => remembered.push(key),
    },
    onNotice: (notice) => notices.push(notice),
    ...parts,
  };
  return {
    context,
    settings: () => settings,
    writes: () => writes,
    entries,
    templates: () => saved,
    notices,
    remembered,
  };
}

test("the Settings dialog's Ok writes the patched value as one undo entry", () => {
  const { context, settings, entries } = harness();
  const before = settings().canvas;

  assert.deepEqual(
    agentSettings(context, {
      kind: "dialog",
      patch: { canvas: { gridVertical: false } },
    }),
    { ok: true, value: {} }
  );
  assert.deepEqual(settings().canvas, { ...before, gridVertical: false });
  assert.deepEqual(
    entries.map(({ label }) => label),
    ["Change chart settings"]
  );

  entries[0]?.undo();
  assert.deepEqual(settings().canvas, before);
});

test("a dialog patch the settings refuse writes nothing", () => {
  const { context, writes, entries } = harness();
  const refused: JsonObject[] = [
    { canvas: { glow: true } },
    { canvas: { crosshairStyle: "wavy" } },
    { drawings: { visible: false } },
    { display: { openOrders: false } },
    { scale: { visible: false } },
  ];

  refused.forEach((patch) =>
    assert.deepEqual(agentSettings(context, { kind: "dialog", patch }), {
      ok: false,
      code: "unknown_field",
    })
  );
  assert.equal(writes(), 0);
  assert.deepEqual(entries, []);
});

test("the dialog's Alert lines row is its only Display value", () => {
  const { context, settings } = harness();
  agentSettings(context, {
    kind: "dialog",
    patch: { display: { priceAlerts: false } },
  });

  assert.equal(settings().display.priceAlerts, false);
});

test("the interval menu picks a listed interval and adds one the bars build", () => {
  const { context, settings } = harness();

  agentSettings(context, { kind: "timeframe", seconds: 300 });
  assert.equal(settings().timeframe, 300);

  agentSettings(context, { kind: "timeframe", seconds: 120 });
  assert.equal(settings().timeframe, 120);
  assert.ok(settings().customTimeframes.includes(120));
});

test("an interval the bars cannot build, or a locked interval, is not offered", () => {
  const free = harness();
  assert.deepEqual(
    agentSettings(free.context, { kind: "timeframe", seconds: 7200 }),
    { ok: false, code: "not_available" }
  );
  assert.deepEqual(
    agentSettings(free.context, { kind: "timeframe", seconds: 30 }),
    { ok: false, code: "not_available" }
  );

  const locked = harness({ intervals: null });
  assert.deepEqual(
    agentSettings(locked.context, { kind: "timeframe", seconds: 300 }),
    { ok: false, code: "not_available" }
  );
  assert.equal(free.writes() + locked.writes(), 0);
});

test("the chart type menu changes the type as one undo entry", () => {
  const { context, settings, entries } = harness();

  agentSettings(context, { kind: "chart_type", chartType: "line" });

  assert.equal(settings().chartType, "line");
  assert.deepEqual(
    entries.map(({ label }) => label),
    ["Change chart type"]
  );
});

test("a chart without the chart type menu keeps its type", () => {
  const { context, settings } = harness({
    features: { ...CHART_FEATURES_FULL, chartType: false },
  });
  const before = settings().chartType;

  assert.deepEqual(
    agentSettings(context, { kind: "chart_type", chartType: "line" }),
    { ok: false, code: "not_available" }
  );
  assert.equal(settings().chartType, before);
});

test("Compare adds a listed symbol and remembers it; not the chart's own", () => {
  const { context, settings, remembered } = harness();

  assert.deepEqual(
    agentSettings(context, {
      kind: "compare",
      change: { kind: "add", symbolKey: CHART_KEY, mode: "same_percent" },
    }),
    { ok: false, code: "not_available" }
  );
  assert.deepEqual(
    agentSettings(context, {
      kind: "compare",
      change: {
        kind: "add",
        symbolKey: "okx_sol_usdt_swap",
        mode: "same_percent",
      },
    }),
    { ok: false, code: "not_available" }
  );
  agentSettings(context, {
    kind: "compare",
    change: {
      kind: "add",
      symbolKey: "okx_eth_usdt_swap",
      mode: "same_percent",
    },
  });

  assert.deepEqual(
    settings().compare.map(({ symbolKey }) => symbolKey),
    ["okx_eth_usdt_swap"]
  );
  assert.deepEqual(remembered, ["okx_eth_usdt_swap"]);
});

test("Save as keeps the chart's look under its name and says so", () => {
  const { context, templates, notices } = harness();

  assert.deepEqual(
    agentSettings(context, { kind: "save_template", name: "  " }),
    { ok: false, code: "unknown_field" }
  );
  agentSettings(context, { kind: "save_template", name: " Night " });

  assert.deepEqual(
    templates().map(({ name }) => name),
    ["Night"]
  );
  assert.deepEqual(notices, [{ kind: "done", message: "Template saved" }]);
});

test("a template the chart does not have is not offered", () => {
  const { context, writes } = harness();

  assert.deepEqual(
    agentSettings(context, { kind: "template", name: "Night" }),
    { ok: false, code: "not_available" }
  );
  assert.equal(writes(), 0);
});

test("the magnet needs saved drawings", () => {
  const { context } = harness();

  assert.deepEqual(
    agentSettings(context, { kind: "magnet", magnet: "strong_magnet" }),
    { ok: false, code: "drawings_off" }
  );
});
