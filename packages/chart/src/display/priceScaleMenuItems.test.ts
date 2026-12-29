import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import { resolveShortcut, type ShortcutKeyEvent } from "../constants/shortcuts";
import {
  EMPTY_UNDO_STACK,
  pushUndo,
  redoStep,
  undoStep,
  type UndoEntry,
  type UndoStack,
} from "../undo/undoStack";
import { COMPARE_PERCENT_REASON } from "./priceScale";
import {
  BID_ASK_REASON,
  EXTENDED_HOURS_REASON,
  INVERT_SCALE_UNDO_LABEL,
  PREVIOUS_CLOSE_REASON,
  SCALE_MODE_UNDO_LABEL,
  changePriceScale,
  formatLockRatio,
  paneScaleMenuItems,
  priceScaleHotkeyChange,
  priceScaleHotkeyOf,
  priceScaleMenuItems,
  type PriceScaleChange,
  type PriceScaleMenuActions,
  type PriceScaleMenuState,
  type PriceScaleSettings,
  type PriceScaleStore,
} from "./priceScaleMenuItems";
import { LOCK_RATIO_REASON } from "./priceScaleRange";
import { DEFAULT_SCALE } from "./scaleSettings";

const SETTINGS: PriceScaleSettings = {
  priceScale: "linear",
  scale: DEFAULT_SCALE,
};

function state(fields: Partial<PriceScaleMenuState> = {}): PriceScaleMenuState {
  return {
    settings: SETTINGS,
    compareActive: false,
    auto: true,
    ratio: 0.04735,
    axisCount: 1,
    timeframe: 3_600,
    bidAskAvailable: true,
    countdownReason: null,
    shortcut: (id) =>
      id === "invert_scale"
        ? "Alt+I"
        : id === "percent_scale"
          ? "Alt+P"
          : id === "log_scale"
            ? "Alt+L"
            : undefined,
    ...fields,
  };
}

/** Actions that record what the rows do. */
function recorder(extra: Partial<PriceScaleMenuActions> = {}) {
  const changes: PriceScaleChange[] = [];
  const autos: boolean[] = [];
  const actions: PriceScaleMenuActions = {
    change: (change) => changes.push(change),
    setAuto: (on) => autos.push(on),
    ...extra,
  };
  return { changes, autos, actions };
}

function find(
  entries: readonly ActionMenuEntry[],
  id: string
): ActionMenuEntry {
  const entry = entries.find((item) => item.id === id);
  assert.ok(entry !== undefined, `no row ${id}`);
  return entry;
}

function submenu(
  entries: readonly ActionMenuEntry[],
  id: string
): readonly ActionMenuEntry[] {
  const entry = find(entries, id);
  assert.ok(entry.kind === "submenu");
  return entry.items;
}

function text(entry: ActionMenuEntry): string {
  if (entry.kind === "separator") {
    return "—";
  }
  return typeof entry.label === "string" ? entry.label : "(element)";
}

function row(entries: readonly ActionMenuEntry[], id: string) {
  const entry = find(entries, id);
  assert.ok(
    entry.kind === "checkbox" ||
      entry.kind === "radio" ||
      entry.kind === "action",
    `row ${id} is ${entry.kind}`
  );
  return entry;
}

function check(entries: readonly ActionMenuEntry[], id: string, on: boolean) {
  const entry = find(entries, id);
  assert.ok(entry.kind === "checkbox", `row ${id} is ${entry.kind}`);
  entry.onCheckedChange(on);
}

function select(entries: readonly ActionMenuEntry[], id: string) {
  const entry = find(entries, id);
  assert.ok(
    entry.kind === "radio" || entry.kind === "action",
    `row ${id} is ${entry.kind}`
  );
  entry.onSelect();
}

test("the price-axis menu has TradingView's rows in TradingView's order", () => {
  const { actions } = recorder();
  const entries = priceScaleMenuItems(state(), actions);
  assert.deepEqual(entries.map(text), [
    "Auto (fits data to screen)",
    "Lock price to bar ratio",
    "Scale price chart only",
    "Invert scale",
    "—",
    "Regular",
    "Percent",
    "Indexed to 100",
    "Logarithmic",
    "—",
    "Move scale to left",
    "—",
    "Labels",
    "Lines",
    "Plus button",
  ]);
  assert.equal(row(entries, "invert").shortcut, "Alt+I");
  assert.equal(row(entries, "mode_percent").shortcut, "Alt+P");
  assert.equal(row(entries, "mode_log").shortcut, "Alt+L");
  assert.equal(row(entries, "mode_indexed").shortcut, undefined);

  assert.deepEqual(submenu(entries, "labels").map(text), [
    "Symbol name label",
    "Symbol last price label",
    "Symbol previous day close price label",
    "Pre/post/night market price label",
    "High and low price labels",
    "Bid and ask labels",
    "Indicators and financials name labels",
    "Indicators and financials value labels",
    "Countdown to bar close",
    "—",
    "No overlapping labels",
  ]);
  assert.deepEqual(submenu(entries, "lines").map(text), [
    "Price line",
    "Previous day close price line",
    "Pre/post/night market price line",
    "High and low price lines",
    "Bid and ask lines",
  ]);

  // On the left the row moves it back; More settings… needs its handler.
  const left = priceScaleMenuItems(
    state({
      settings: { ...SETTINGS, scale: { ...DEFAULT_SCALE, position: "left" } },
    }),
    recorder({ onMoreSettings: () => {} }).actions
  );
  assert.equal(text(find(left, "move_scale")), "Move scale to right");
  assert.deepEqual(left.slice(-2).map(text), ["—", "More settings…"]);
});

test("Merge all scales into one shows only with two axes and its handler", () => {
  const merged: string[] = [];
  const onMergeScales = () => merged.push("merge");
  const ids = (entries: readonly ActionMenuEntry[]) =>
    entries.map((entry) => entry.id);

  assert.equal(
    ids(
      priceScaleMenuItems(
        state({ axisCount: 1 }),
        recorder({ onMergeScales }).actions
      )
    ).includes("merge_scales"),
    false
  );
  assert.equal(
    ids(
      priceScaleMenuItems(state({ axisCount: 2 }), recorder().actions)
    ).includes("merge_scales"),
    false
  );
  const entries = priceScaleMenuItems(
    state({ axisCount: 2 }),
    recorder({ onMergeScales }).actions
  );
  const all = ids(entries);
  assert.equal(all.indexOf("merge_scales"), all.indexOf("move_scale") + 1);
  select(entries, "merge_scales");
  assert.deepEqual(merged, ["merge"]);
});

test("a same-% compare forces Percent and disables the other modes with the reason", () => {
  const { actions } = recorder();
  const entries = priceScaleMenuItems(
    state({
      settings: { ...SETTINGS, priceScale: "log" },
      compareActive: true,
    }),
    actions
  );
  const percent = row(entries, "mode_percent");
  assert.ok(percent.kind === "radio");
  assert.equal(percent.checked, true);
  assert.equal(percent.disabled, false);
  for (const id of ["mode_linear", "mode_indexed", "mode_log"]) {
    const mode = row(entries, id);
    assert.ok(mode.kind === "radio");
    assert.equal(mode.checked, false);
    assert.equal(mode.disabled, true);
    assert.equal(mode.description, COMPARE_PERCENT_REASON);
  }
  // Percent has no lock.
  const lock = row(entries, "lock_ratio");
  assert.equal(lock.disabled, true);
  assert.equal(lock.description, LOCK_RATIO_REASON);
});

test("rows the chart cannot show are disabled with their reason", () => {
  const { actions } = recorder();
  const daily = priceScaleMenuItems(
    state({
      timeframe: 86_400,
      bidAskAvailable: false,
      countdownReason: "Not shown on monthly intervals",
      settings: {
        ...SETTINGS,
        scale: {
          ...DEFAULT_SCALE,
          labels: { ...DEFAULT_SCALE.labels, prevDayClose: true, bidAsk: true },
        },
      },
    }),
    actions
  );
  const labels = submenu(daily, "labels");
  const previous = row(labels, "label_prevDayClose");
  assert.ok(previous.kind === "checkbox");
  assert.equal(previous.disabled, true);
  assert.equal(previous.checked, false);
  assert.equal(previous.description, PREVIOUS_CLOSE_REASON);
  assert.equal(row(labels, "label_bidAsk").description, BID_ASK_REASON);
  assert.equal(
    row(labels, "label_extended_hours").description,
    EXTENDED_HOURS_REASON
  );
  assert.equal(
    row(labels, "label_countdown").description,
    "Not shown on monthly intervals"
  );
  const lines = submenu(daily, "lines");
  assert.equal(
    row(lines, "line_prevDayClose").description,
    PREVIOUS_CLOSE_REASON
  );
  assert.equal(row(lines, "line_bidAsk").description, BID_ASK_REASON);
  assert.equal(row(lines, "line_extended_hours").disabled, true);

  // Under 1D with the feed every row can be used.
  const hourly = submenu(priceScaleMenuItems(state(), actions), "labels");
  assert.equal(row(hourly, "label_prevDayClose").disabled, false);
  assert.equal(row(hourly, "label_bidAsk").disabled, false);
});

test("Lock price to bar ratio shows the ratio and Auto turns the lock off", () => {
  const { changes, autos, actions } = recorder();
  const entries = priceScaleMenuItems(state(), actions);
  assert.equal(row(entries, "lock_ratio").description, "0.04735");
  check(entries, "lock_ratio", true);
  assert.deepEqual(changes, [{ kind: "lock_ratio", lockRatio: 0.04735 }]);

  const locked = priceScaleMenuItems(
    state({
      settings: { ...SETTINGS, scale: { ...DEFAULT_SCALE, lockRatio: 0.947 } },
    }),
    actions
  );
  const auto = row(locked, "auto");
  assert.ok(auto.kind === "checkbox");
  assert.equal(auto.checked, false);
  assert.equal(row(locked, "lock_ratio").description, "0.9470");
  check(locked, "auto", true);
  assert.deepEqual(changes.slice(1), [{ kind: "lock_ratio", lockRatio: null }]);
  assert.deepEqual(autos, [true]);

  assert.equal(formatLockRatio(12.5), "12.5000");
  assert.equal(formatLockRatio(0.000012346), "0.00001235");
  assert.equal(formatLockRatio(0), "");
});

/** The stored settings in memory, as `chartPriceScaleStore` keeps them. */
function memoryStore(initial: PriceScaleSettings): PriceScaleStore & {
  current: () => PriceScaleSettings;
} {
  let stored = initial;
  return {
    read: () => stored,
    write: (settings) => {
      stored = settings;
    },
    current: () => stored,
  };
}

/** The chart's undo stack (`UndoProvider`): `push`, then Undo and Redo of the last change. */
function undoStack() {
  let stack: UndoStack = EMPTY_UNDO_STACK;
  return {
    push: (entry: UndoEntry) => {
      stack = pushUndo(stack, entry);
    },
    undo: () => {
      const step = undoStep(stack);
      assert.ok(step !== null, "nothing to undo");
      step.entry.undo();
      stack = step.stack;
      return step.entry.label;
    },
    redo: () => {
      const step = redoStep(stack);
      assert.ok(step !== null, "nothing to redo");
      step.entry.redo();
      stack = step.stack;
    },
    size: () => stack.past.length,
  };
}

test("a scale mode change from the menu, then Undo, restores the mode", () => {
  const store = memoryStore(SETTINGS);
  const undo = undoStack();
  const entries = priceScaleMenuItems(state(), {
    change: (change) => changePriceScale(store, change, undo.push),
    setAuto: () => {},
  });
  select(entries, "mode_log");
  assert.equal(store.current().priceScale, "log");

  // A later change of another field is kept by Undo and has no undo entry.
  changePriceScale(
    store,
    { kind: "label", label: "highLow", on: true },
    undo.push
  );
  assert.equal(undo.size(), 1);

  assert.equal(undo.undo(), SCALE_MODE_UNDO_LABEL);
  assert.equal(store.current().priceScale, "linear");
  assert.equal(store.current().scale.labels.highLow, true);
  undo.redo();
  assert.equal(store.current().priceScale, "log");

  // Choosing the mode in effect changes nothing and is not undone.
  assert.equal(
    changePriceScale(store, { kind: "mode", mode: "log" }, undo.push),
    false
  );
  assert.equal(undo.size(), 1);
});

test("Invert, Percent, Indexed and Log are each one undo entry", () => {
  const store = memoryStore(SETTINGS);
  const undo = undoStack();
  changePriceScale(store, { kind: "invert", invert: true }, undo.push);
  changePriceScale(store, { kind: "mode", mode: "percent" }, undo.push);
  changePriceScale(store, { kind: "mode", mode: "indexed" }, undo.push);
  assert.equal(undo.size(), 3);
  assert.equal(undo.undo(), SCALE_MODE_UNDO_LABEL);
  assert.equal(store.current().priceScale, "percent");
  assert.equal(undo.undo(), SCALE_MODE_UNDO_LABEL);
  assert.equal(store.current().priceScale, "linear");
  assert.equal(store.current().scale.invert, true);
  assert.equal(undo.undo(), INVERT_SCALE_UNDO_LABEL);
  assert.equal(store.current().scale.invert, false);
});

function altKey(letter: string): ShortcutKeyEvent {
  return {
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  };
}

/** What a key does to `settings`: the shortcut it resolves to, then the hotkey's change. */
function pressed(
  letter: string,
  settings: PriceScaleSettings,
  compareActive = false
): PriceScaleChange | null {
  const shortcut = resolveShortcut(altKey(letter), ["chart"], false);
  assert.ok(shortcut !== null, `Alt+${letter} is no chart shortcut`);
  const hotkey = priceScaleHotkeyOf(shortcut.id);
  assert.ok(hotkey !== null, `Alt+${letter} is no price-scale key`);
  return priceScaleHotkeyChange(hotkey, settings, compareActive);
}

test("Alt+I inverts, Alt+P and Alt+L toggle Percent and Logarithmic with Regular", () => {
  assert.deepEqual(pressed("i", SETTINGS), { kind: "invert", invert: true });
  assert.deepEqual(
    pressed("i", { ...SETTINGS, scale: { ...DEFAULT_SCALE, invert: true } }),
    { kind: "invert", invert: false }
  );
  assert.deepEqual(pressed("p", SETTINGS), { kind: "mode", mode: "percent" });
  assert.deepEqual(pressed("p", { ...SETTINGS, priceScale: "percent" }), {
    kind: "mode",
    mode: "linear",
  });
  assert.deepEqual(pressed("l", SETTINGS), { kind: "mode", mode: "log" });
  assert.deepEqual(pressed("l", { ...SETTINGS, priceScale: "log" }), {
    kind: "mode",
    mode: "linear",
  });
  assert.deepEqual(pressed("l", { ...SETTINGS, priceScale: "percent" }), {
    kind: "mode",
    mode: "log",
  });
  // A compare keeps Percent: Alt+P and Alt+L do nothing, Alt+I still inverts.
  assert.equal(pressed("p", SETTINGS, true), null);
  assert.equal(pressed("l", SETTINGS, true), null);
  assert.deepEqual(pressed("i", SETTINGS, true), {
    kind: "invert",
    invert: true,
  });

  assert.equal(priceScaleHotkeyOf("create_alert"), null);
});

test("a sub-pane's axis menu has Auto, Invert scale, Move scale and More settings", () => {
  const autos: boolean[] = [];
  const inverts: boolean[] = [];
  const changes: PriceScaleChange[] = [];
  const entries = paneScaleMenuItems(
    { auto: false, inverted: true, position: "right" },
    {
      setAuto: (on) => autos.push(on),
      setInverted: (on) => inverts.push(on),
      change: (change) => changes.push(change),
      onMoreSettings: () => {},
    }
  );
  assert.deepEqual(entries.map(text), [
    "Auto (fits data to screen)",
    "Invert scale",
    "—",
    "Move scale to left",
    "—",
    "More settings…",
  ]);
  check(entries, "auto", true);
  check(entries, "invert", false);
  select(entries, "move_scale");
  assert.deepEqual(autos, [true]);
  assert.deepEqual(inverts, [false]);
  assert.deepEqual(changes, [{ kind: "position", position: "left" }]);
});
