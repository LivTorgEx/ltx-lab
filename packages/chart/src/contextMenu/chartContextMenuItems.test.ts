import assert from "node:assert/strict";
import { test } from "node:test";
import { Settings } from "lucide-react";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { DrawingSelection } from "../drawings/drawingController";
import { DEFAULT_BOT_PNL_SETTINGS } from "../indicators/pnlSeries";
import type { PnlSeriesPane } from "../indicators/pnlSeries";
import type { CopiedIndicator } from "../indicators/indicatorOperations";
import type { KLineChartNotice } from "../types/client/notice";
import {
  PRICE_COPIED,
  PRICE_NOT_COPIED,
  chartContextMenuItems,
  copiedPriceText,
  copyPrice,
  seriesMenuHandlers,
  storedDrawingMenuIds,
  transientDrawingMenuItems,
  type ChartMenuActions,
  type ChartMenuState,
  type SeriesMenuActions,
  type SeriesMenuInput,
} from "./chartContextMenuItems";

const STATE: ChartMenuState = {
  priceText: "64,250.50",
  pasteAvailable: false,
  cursorLocked: false,
  cursorLockAvailable: true,
  indicatorCount: 0,
  drawingCount: 0,
  shortcut: () => undefined,
};

/** Actions that record the rows run. */
function recorder(): { ran: string[]; actions: ChartMenuActions } {
  const ran: string[] = [];
  const run = (name: string) => () => {
    ran.push(name);
  };
  return {
    ran,
    actions: {
      resetView: run("reset"),
      copyPrice: run("copy"),
      paste: run("paste"),
      setCursorLocked: (locked) => ran.push(`locked ${String(locked)}`),
      tableView: run("table"),
      removeIndicators: run("remove indicators"),
      removeDrawings: run("remove drawings"),
    },
  };
}

function entry(
  entries: readonly ActionMenuEntry[],
  id: string
): ActionMenuEntry | undefined {
  return entries.find((item) => item.id === id);
}

/** Runs the action row `id`. */
function select(entries: readonly ActionMenuEntry[], id: string) {
  const row = entry(entries, id);
  assert.ok(row !== undefined && row.kind === "action", `no action ${id}`);
  assert.notEqual(row.disabled, true, `${id} is disabled`);
  row.onSelect();
}

function labelOf(entries: readonly ActionMenuEntry[], id: string): string {
  const row = entry(entries, id);
  assert.ok(row !== undefined && row.kind !== "separator", `no row ${id}`);
  return typeof row.label === "string" ? row.label : "(element)";
}

test("the alert row needs onCreateAlert and a price under the pointer", () => {
  const { actions } = recorder();
  assert.equal(
    entry(chartContextMenuItems(STATE, actions), "add_alert"),
    undefined
  );

  const asked: string[] = [];
  const withAlert = { ...actions, createAlert: () => asked.push("alert") };
  const entries = chartContextMenuItems(STATE, withAlert);
  assert.equal(labelOf(entries, "add_alert"), "Add alert at 64,250.50…");
  select(entries, "add_alert");
  assert.deepEqual(asked, ["alert"]);

  // Off the price pane there is no price: neither Copy price nor the alert row.
  const offPrice = chartContextMenuItems(
    { ...STATE, priceText: null },
    withAlert
  );
  assert.equal(entry(offPrice, "add_alert"), undefined);
  assert.equal(entry(offPrice, "copy_price"), undefined);
});

test("Copy price shows the price and copies it", () => {
  const { ran, actions } = recorder();
  const entries = chartContextMenuItems(STATE, actions);
  assert.equal(labelOf(entries, "copy_price"), "Copy price 64,250.50");
  select(entries, "copy_price");
  assert.deepEqual(ran, ["copy"]);
});

test("the remove rows show only while their count is above 0", () => {
  const { ran, actions } = recorder();
  const none = chartContextMenuItems(STATE, actions);
  assert.equal(entry(none, "remove_indicators"), undefined);
  assert.equal(entry(none, "remove_drawings"), undefined);

  const indicators = chartContextMenuItems(
    { ...STATE, indicatorCount: 2 },
    actions
  );
  assert.equal(labelOf(indicators, "remove_indicators"), "Remove 2 indicators");
  assert.equal(entry(indicators, "remove_drawings"), undefined);

  const both = chartContextMenuItems(
    { ...STATE, indicatorCount: 1, drawingCount: 3 },
    actions
  );
  assert.equal(labelOf(both, "remove_indicators"), "Remove 1 indicator");
  assert.equal(labelOf(both, "remove_drawings"), "Remove 3 drawings");
  select(both, "remove_drawings");
  select(both, "remove_indicators");
  assert.deepEqual(ran, ["remove drawings", "remove indicators"]);
});

test("Paste is disabled while nothing is copied", () => {
  const { ran, actions } = recorder();
  const empty = entry(chartContextMenuItems(STATE, actions), "paste");
  assert.ok(empty !== undefined && empty.kind === "action");
  assert.equal(empty.disabled, true);

  const copied = chartContextMenuItems(
    { ...STATE, pasteAvailable: true },
    actions
  );
  select(copied, "paste");
  assert.deepEqual(ran, ["paste"]);
});

test("Lock vertical cursor line needs a bar time to lock, and unlocks anywhere", () => {
  const { ran, actions } = recorder();
  const lockRow = (state: ChartMenuState) => {
    const row = entry(
      chartContextMenuItems(state, actions),
      "lock_cursor_line"
    );
    assert.ok(row !== undefined && row.kind === "checkbox");
    return row;
  };
  const unlocked = lockRow(STATE);
  assert.equal(unlocked.checked, false);
  assert.equal(unlocked.disabled, false);
  unlocked.onCheckedChange(true);

  // Before bars load there is no time to lock at.
  assert.equal(
    lockRow({ ...STATE, cursorLockAvailable: false }).disabled,
    true
  );

  const locked = lockRow({
    ...STATE,
    cursorLocked: true,
    cursorLockAvailable: false,
  });
  assert.equal(locked.checked, true);
  assert.equal(locked.disabled, false);
  locked.onCheckedChange(false);
  assert.deepEqual(ran, ["locked true", "locked false"]);
});

test("Reset chart view, Table view and Settings… run their actions", () => {
  const { ran, actions } = recorder();
  const without = chartContextMenuItems(STATE, actions);
  assert.equal(entry(without, "settings"), undefined);
  select(without, "reset_view");
  select(without, "table_view");

  const withSettings = chartContextMenuItems(STATE, {
    ...actions,
    settings: () => ran.push("settings"),
  });
  select(withSettings, "settings");
  assert.deepEqual(ran, ["reset", "table", "settings"]);
});

test("the menu never starts, ends or doubles a separator", () => {
  const { actions } = recorder();
  const entries = chartContextMenuItems(
    { ...STATE, priceText: null, indicatorCount: 0, drawingCount: 0 },
    actions
  );
  assert.notEqual(entries[0]?.kind, "separator");
  assert.notEqual(entries[entries.length - 1]?.kind, "separator");
  entries.forEach((item, index) => {
    if (item.kind === "separator") {
      assert.notEqual(entries[index + 1]?.kind, "separator");
    }
  });
});

test("copyPrice writes the price and tells the app how it went", async () => {
  const notices: KLineChartNotice[] = [];
  const written: string[] = [];
  await copyPrice(
    "64250.50",
    (text) => {
      written.push(text);
      return Promise.resolve();
    },
    (notice) => notices.push(notice)
  );
  assert.deepEqual(written, ["64250.50"]);
  assert.deepEqual(notices, [{ kind: "done", message: PRICE_COPIED }]);

  await copyPrice(
    "64250.50",
    () => Promise.reject(new Error("Clipboard blocked")),
    (notice) => notices.push(notice)
  );
  assert.deepEqual(notices[1], {
    kind: "failed",
    message: PRICE_NOT_COPIED,
    error: "Clipboard blocked",
  });

  // A write that throws at once fails the same way.
  await copyPrice(
    "1",
    () => {
      throw new Error("No clipboard");
    },
    (notice) => notices.push(notice)
  );
  assert.deepEqual(notices[2], {
    kind: "failed",
    message: PRICE_NOT_COPIED,
    error: "No clipboard",
  });
});

test("the copied price has the symbol's decimals", () => {
  assert.equal(copiedPriceText(64_250.5, 2), "64250.50");
  assert.equal(copiedPriceText(0.000_123_4, 6), "0.000123");
  assert.equal(copiedPriceText(101.7, 0), "102");
});

test("a right-click on a selected drawing is for the whole selection", () => {
  const selection: DrawingSelection = { kind: "stored", ids: ["a", "b"] };
  assert.deepEqual(storedDrawingMenuIds("b", selection), ["a", "b"]);
  assert.deepEqual(storedDrawingMenuIds("c", selection), ["c"]);
  assert.deepEqual(storedDrawingMenuIds("a", null), ["a"]);
  assert.deepEqual(
    storedDrawingMenuIds("a", { kind: "transient", id: "forecast" }),
    ["a"]
  );
});

test("a transient drawing's menu has Settings… and Remove only", () => {
  const ran: string[] = [];
  const actions = {
    settings: () => ran.push("settings"),
    remove: () => ran.push("remove"),
  };
  const entries = transientDrawingMenuItems(
    { menuItems: ["remove", "settings"] },
    actions,
    "Del"
  );
  assert.deepEqual(
    entries.map((item) => (item.kind === "separator" ? "—" : item.label)),
    ["Settings…", "Remove"]
  );
  const remove = entry(entries, "remove");
  assert.ok(remove !== undefined && remove.kind === "action");
  assert.equal(remove.shortcut, "Del");
  select(entries, "settings");
  select(entries, "remove");
  assert.deepEqual(ran, ["settings", "remove"]);

  // Only the rows the registration offers.
  const removeOnly = transientDrawingMenuItems(
    { menuItems: ["remove"] },
    actions
  );
  assert.deepEqual(
    removeOnly.map(({ id }) => id),
    ["remove"]
  );
});

test("a transient drawing's owner rows sit between Settings… and Remove, read when the menu opens", () => {
  const ran: string[] = [];
  let reads = 0;
  const entries = transientDrawingMenuItems(
    {
      menuItems: ["settings", "remove"],
      menuActions: () => {
        reads += 1;
        return [
          {
            id: "continue_drawing",
            label: "Continue drawing",
            icon: Settings,
            disabledReason: null,
            onSelect: () => ran.push("continue"),
          },
          {
            id: "remove_point",
            label: "Remove point",
            icon: Settings,
            disabledReason: "The forecast has only one point",
            onSelect: () => ran.push("remove point"),
          },
        ];
      },
    },
    {
      settings: () => ran.push("settings"),
      remove: () => ran.push("remove"),
    }
  );
  assert.equal(reads, 1);
  assert.deepEqual(
    entries.map(({ id }) => id),
    ["settings", "continue_drawing", "remove_point", "remove"]
  );
  select(entries, "continue_drawing");
  assert.deepEqual(ran, ["continue"]);
  // A row its owner cannot run now is disabled, with the reason under its label.
  const disabled = entry(entries, "remove_point");
  assert.ok(disabled !== undefined && disabled.kind === "action");
  assert.equal(disabled.disabled, true);
  assert.equal(disabled.description, "The forecast has only one point");
});

// ---------------------------------------------------------------------------------------------
// Series menu
// ---------------------------------------------------------------------------------------------

const COPIED: CopiedIndicator = {
  item: { indicator: { name: "MA" }, isStack: false },
  pane: "candle",
};

/** Operations that record their calls. */
function operations(): { calls: string[]; actions: SeriesMenuActions } {
  const calls: string[] = [];
  return {
    calls,
    actions: {
      operations: {
        moveToPane: (id, move) => calls.push(`move ${id} ${move}`) > 0,
        pinToScale: (id, pin) => calls.push(`pin ${id} ${pin}`) > 0,
        setVisualOrder: (id, order) => calls.push(`order ${id} ${order}`) > 0,
        copy: (id) => {
          calls.push(`copy ${id}`);
          return COPIED;
        },
        setPaneState: (paneId, state) => {
          calls.push(`pane ${paneId} ${state}`);
        },
        setHidden: (id, hidden) =>
          calls.push(`hidden ${id} ${String(hidden)}`) > 0,
        remove: (ids) => calls.push(`remove ${ids.join(",")}`) > 0,
      },
    },
  };
}

const SAVED: SeriesMenuInput = {
  indicatorId: "ma_1",
  kind: "saved",
  paneId: "candle_pane",
  hidden: false,
  pin: "pane_default",
  paneState: "normal",
  locked: false,
  seriesEntry: undefined,
};

test("the series menu of a stored indicator runs the indicator operations", () => {
  const { calls, actions } = operations();
  const settings: string[] = [];
  const copied: CopiedIndicator[] = [];
  const handlers = seriesMenuHandlers(SAVED, {
    ...actions,
    onIndicatorSettings: (id) => settings.push(id),
    onCopyIndicator: (copy) => copied.push(copy),
  });
  handlers.onMoveTo("new_pane_below");
  handlers.onPin("left");
  handlers.onVisualOrder("front");
  handlers.onPaneState("maximize");
  handlers.onToggleHidden();
  handlers.onCopy?.();
  handlers.onSettings?.();
  handlers.onRemove?.();
  assert.deepEqual(calls, [
    "move ma_1 new_pane_below",
    "pin ma_1 left",
    "order ma_1 front",
    "pane candle_pane maximize",
    "hidden ma_1 true",
    "copy ma_1",
    "remove ma_1",
  ]);
  assert.deepEqual(settings, ["ma_1"]);
  assert.deepEqual(copied, [COPIED]);
  assert.equal(handlers.pin, "pane_default");
  assert.equal(handlers.botPnlPane, null);
});

test("Lock indicators takes Settings… and Remove out of the series menu", () => {
  const { actions } = operations();
  const handlers = seriesMenuHandlers(
    { ...SAVED, locked: true },
    { ...actions, onIndicatorSettings: () => undefined }
  );
  assert.equal(handlers.onSettings, null);
  assert.equal(handlers.onRemove, null);
  // Without a chart clipboard there is no Copy, and without a dialog no Settings….
  const plain = seriesMenuHandlers(SAVED, actions);
  assert.equal(plain.onCopy, null);
  assert.equal(plain.onSettings, null);
});

test("a PnL series is removed by the app and moves by its pane setting", () => {
  const { calls, actions } = operations();
  const removed: string[] = [];
  const panes: PnlSeriesPane[] = [];
  const series: SeriesMenuInput = {
    ...SAVED,
    indicatorId: "bot_pnl",
    kind: "series",
    seriesEntry: {
      kind: "report",
      name: "Bot PnL",
      settings: DEFAULT_BOT_PNL_SETTINGS,
      onChange: () => undefined,
      pane: "shared",
      onPaneChange: (pane) => panes.push(pane),
    },
  };
  const handlers = seriesMenuHandlers(series, {
    ...actions,
    onRemoveSeries: (id) => removed.push(id),
  });
  handlers.onRemove?.();
  handlers.botPnlPane?.onChange("own");
  assert.deepEqual(removed, ["bot_pnl"]);
  assert.deepEqual(panes, ["own"]);
  assert.equal(handlers.botPnlPane?.pane, "shared");
  assert.deepEqual(calls, []);

  // Without the app's remove there is no Remove row for it.
  assert.equal(seriesMenuHandlers(series, actions).onRemove, null);
});
