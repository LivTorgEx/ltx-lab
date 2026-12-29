import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_SETTINGS_DF } from "../utils/chart";
import type { ChartSettings } from "../types/client/chart";
import {
  DISPLAY_ITEMS,
  EMPTY_DISPLAY_REGISTRY,
  TRADING_HIDDEN_REASON,
  displayItem,
  displayRows,
  registerDisplayItem,
  unregisterDisplayItem,
  type DisplayItemState,
  type DisplayRow,
} from "./displayItems";

const ENABLED: DisplayItemState = { disabledReason: null, disabledOptions: [] };

function row(rows: readonly DisplayRow[], id: string): DisplayRow | undefined {
  return rows.find((entry) => entry.item.id === id);
}

test("without a registry every row is shown in catalogue order", () => {
  const rows = displayRows(null, CHART_SETTINGS_DF);

  assert.deepEqual(
    rows.map((entry) => entry.item.id),
    DISPLAY_ITEMS.map((item) => item.id)
  );
});

test("with a registry only the rows of mounted layers are shown", () => {
  let registry = registerDisplayItem(
    EMPTY_DISPLAY_REGISTRY,
    "open_orders",
    "orders-layer",
    ENABLED
  );
  registry = registerDisplayItem(
    registry,
    "price_alerts",
    "alerts-layer",
    ENABLED
  );

  assert.deepEqual(
    displayRows(registry, CHART_SETTINGS_DF).map((entry) => entry.item.id),
    ["open_orders", "price_alerts"]
  );

  registry = unregisterDisplayItem(registry, "open_orders", "orders-layer");
  assert.deepEqual(
    displayRows(registry, CHART_SETTINGS_DF).map((entry) => entry.item.id),
    ["price_alerts"]
  );
  assert.deepEqual(displayRows(EMPTY_DISPLAY_REGISTRY, CHART_SETTINGS_DF), []);
});

test("a row toggle writes its setting and the layer reads the new value", () => {
  const registry = registerDisplayItem(
    EMPTY_DISPLAY_REGISTRY,
    "historical_positions",
    "positions-layer",
    ENABLED
  );
  const before = row(
    displayRows(registry, CHART_SETTINGS_DF),
    "historical_positions"
  );
  assert.equal(before?.kind, "toggle");
  if (before?.kind !== "toggle") {
    return;
  }
  assert.equal(before.checked, false);

  const settings: ChartSettings = {
    ...CHART_SETTINGS_DF,
    ...before.item.write(CHART_SETTINGS_DF, true),
  };
  // The finished-positions layer reads the existing key.
  assert.equal(settings.position.showFinished, true);
  const after = row(displayRows(registry, settings), "historical_positions");
  assert.equal(after?.kind === "toggle" && after.checked, true);
});

test("a choice row writes the chosen value and keeps the other display fields", () => {
  const item = displayItem("tp_sl");
  assert.equal(item.kind, "choice");
  if (item.kind !== "choice") {
    return;
  }
  const ticks = item.options.find((option) => option.value === "ticks");
  assert.ok(ticks);

  const settings: ChartSettings = {
    ...CHART_SETTINGS_DF,
    display: { ...CHART_SETTINGS_DF.display, openOrders: false },
  };
  const next: ChartSettings = { ...settings, ...ticks.write(settings) };

  assert.equal(next.display.tpSlLabel, "ticks");
  assert.equal(next.display.openOrders, false);
  assert.equal(item.read(next), "ticks");
});

test("trading rows are disabled while positions and orders are hidden", () => {
  const settings: ChartSettings = {
    ...CHART_SETTINGS_DF,
    drawings: { ...CHART_SETTINGS_DF.drawings, tradingVisible: false },
  };
  const rows = displayRows(null, settings);

  assert.equal(row(rows, "open_orders")?.disabledReason, TRADING_HIDDEN_REASON);
  assert.equal(row(rows, "tp_sl")?.disabledReason, TRADING_HIDDEN_REASON);
  assert.equal(row(rows, "price_alerts")?.disabledReason, null);
  assert.equal(row(rows, "y_axis")?.disabledReason, null);
});

test("a row is disabled only when every layer that draws it is", () => {
  const paused: DisplayItemState = {
    disabledReason: "Paused during replay",
    disabledOptions: [{ value: "ticks", reason: "No tick size" }],
  };
  let registry = registerDisplayItem(
    EMPTY_DISPLAY_REGISTRY,
    "tp_sl",
    "live",
    paused
  );

  const only = row(displayRows(registry, CHART_SETTINGS_DF), "tp_sl");
  assert.equal(only?.disabledReason, "Paused during replay");
  assert.equal(
    only?.kind === "choice" &&
      only.options.find((option) => option.value === "ticks")?.disabledReason,
    "No tick size"
  );

  registry = registerDisplayItem(registry, "tp_sl", "preview", ENABLED);
  const both = row(displayRows(registry, CHART_SETTINGS_DF), "tp_sl");
  assert.equal(both?.disabledReason, null);
  assert.equal(
    both?.kind === "choice" &&
      both.options.find((option) => option.value === "ticks")?.disabledReason,
    null
  );
});

test("registering an equal state again keeps the registry", () => {
  const registry = registerDisplayItem(
    EMPTY_DISPLAY_REGISTRY,
    "tp_sl",
    "live",
    {
      disabledReason: null,
      disabledOptions: [{ value: "ticks", reason: "No tick size" }],
    }
  );
  const again = registerDisplayItem(registry, "tp_sl", "live", {
    disabledReason: null,
    disabledOptions: [{ value: "ticks", reason: "No tick size" }],
  });
  const changed = registerDisplayItem(registry, "tp_sl", "live", ENABLED);

  assert.equal(again, registry);
  assert.notEqual(changed, registry);
  assert.equal(
    unregisterDisplayItem(registry, "open_orders", "live"),
    registry
  );
});
