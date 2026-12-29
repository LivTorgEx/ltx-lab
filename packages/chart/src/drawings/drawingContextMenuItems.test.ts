import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { IntervalVisibility } from "../types/client/chart";
import type { DrawingOrder } from "./drawingController";
import {
  drawingContextMenuItems,
  drawingMenuActions,
  type DrawingMenuSession,
  type DrawingMenuState,
  type DrawingMenuTarget,
} from "./drawingContextMenuItems";
import type { DrawingCommand } from "./drawingHistory";
import { DRAWING_SYNC_LABELS, type DrawingSyncChoice } from "./drawingSync";
import { drawingTemplateOf } from "./drawingTemplates";
import {
  INTERVAL_VISIBILITY_PRESET_LABELS,
  intervalVisibilityPreset,
  visibleOnAllIntervals,
  visibleOnInterval,
  type VisibilityInterval,
} from "./intervalVisibility";
import { newDrawing, newDrawingBase } from "./serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldNumber,
  fieldText,
} from "./settings/fieldTypes";
import type { Drawing, DrawingBase } from "./types";

const HOUR: VisibilityInterval = { kind: "time", seconds: 3600 };

/** The session calls the rows make. */
class RecordingSession implements DrawingMenuSession {
  readonly calls: string[] = [];
  readonly settingsIds: (readonly string[] | undefined)[] = [];
  readonly orders: DrawingOrder[] = [];
  readonly visibilities: IntervalVisibility[] = [];
  readonly replaced: { command: DrawingCommand; drawings: Drawing[] }[] = [];
  readonly syncs: DrawingSyncChoice[] = [];
  readonly locks: boolean[] = [];
  readonly removed: string[][] = [];

  requestSettings = (ids?: readonly string[]) => {
    this.calls.push("settings");
    this.settingsIds.push(ids);
  };
  cloneDrawings = () => {
    this.calls.push("clone");
  };
  copySelection = () => {
    this.calls.push("copy");
    return true;
  };
  reorder = (_ids: readonly string[], order: DrawingOrder) => {
    this.calls.push("reorder");
    this.orders.push(order);
  };
  setIntervalVisibility = (
    _ids: readonly string[],
    visibility: IntervalVisibility
  ) => {
    this.calls.push("visibility");
    this.visibilities.push(visibility);
  };
  replaceDrawings = (command: DrawingCommand, drawings: readonly Drawing[]) => {
    this.calls.push("replace");
    this.replaced.push({ command, drawings: [...drawings] });
  };
  setSync = (_ids: readonly string[], choice: DrawingSyncChoice) => {
    this.calls.push("sync");
    this.syncs.push(choice);
  };
  setHidden = () => {
    this.calls.push("hide");
  };
  setLocked = (_ids: string | readonly string[], locked: boolean) => {
    this.calls.push("lock");
    this.locks.push(locked);
  };
  removeDrawings = (ids: readonly string[]) => {
    this.calls.push("remove");
    this.removed.push([...ids]);
  };
  removeSelection = () => {
    this.calls.push("remove_selection");
    return true;
  };
}

function trendLine(id: string, base: Partial<DrawingBase> = {}): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1, ...base }),
    "trendLine",
    [
      { timestamp: 0, value: 1 },
      { timestamp: 60_000, value: 2 },
    ]
  );
  assert.ok(drawing, "a trend line fits two points");
  return drawing;
}

function edited(
  drawing: Drawing,
  path: [string, ...string[]],
  value: number | string
) {
  const next = drawingWithValue(drawing, path, value);
  assert.ok(next, "the edited properties decode");
  return next;
}

function state(patch: Partial<DrawingMenuState> = {}): DrawingMenuState {
  return {
    syncAvailable: false,
    interval: HOUR,
    templates: [],
    apple: false,
    ...patch,
  };
}

function menu(
  target: DrawingMenuTarget,
  session: RecordingSession,
  patch: Partial<DrawingMenuState> = {},
  saveTemplateAs: () => void = () => undefined
): ActionMenuEntry[] {
  return drawingContextMenuItems(
    target,
    state(patch),
    drawingMenuActions(session, target, saveTemplateAs)
  );
}

function labelOf(entry: ActionMenuEntry): string | null {
  switch (entry.kind) {
    case "separator":
      return null;
    default:
      return typeof entry.label === "string" ? entry.label : null;
  }
}

/** The row labelled `label`, in the menu or one of its submenus. */
function rowNamed(
  items: readonly ActionMenuEntry[],
  label: string
): ActionMenuEntry | null {
  for (const entry of items) {
    if (labelOf(entry) === label) {
      return entry;
    }
    if (entry.kind === "submenu") {
      const inner = rowNamed(entry.items, label);
      if (inner !== null) {
        return inner;
      }
    }
  }
  return null;
}

function choose(items: readonly ActionMenuEntry[], label: string): void {
  const entry = rowNamed(items, label);
  assert.ok(entry, `the menu has "${label}"`);
  switch (entry.kind) {
    case "action":
    case "radio":
      entry.onSelect();
      return;
    default:
      assert.fail(`"${label}" cannot be chosen`);
  }
}

function submenuItems(
  items: readonly ActionMenuEntry[],
  label: string
): readonly ActionMenuEntry[] {
  const entry = rowNamed(items, label);
  assert.ok(entry?.kind === "submenu", `"${label}" opens a submenu`);
  return entry.items;
}

/** Every row that runs something, in the menu and its submenus. */
function selectable(items: readonly ActionMenuEntry[]): ActionMenuEntry[] {
  return items.flatMap((entry) => {
    switch (entry.kind) {
      case "submenu":
        return selectable(entry.items);
      case "action":
      case "radio":
      case "checkbox":
      case "toggle":
        return [entry];
      default:
        return [];
    }
  });
}

function isChecked(items: readonly ActionMenuEntry[], label: string): boolean {
  const entry = rowNamed(items, label);
  assert.ok(entry?.kind === "radio", `"${label}" is a choice`);
  return entry.checked;
}

test("a transient drawing's menu holds Settings… and Remove only, and they reach its owner", () => {
  const session = new RecordingSession();
  const items = menu(
    { kind: "transient", registration: { menuItems: ["settings", "remove"] } },
    session
  );
  const rows = selectable(items);
  assert.equal(rows.length, 2);

  choose(items, "Settings…");
  choose(items, "Remove");
  // Settings… asks for the selection's (transient) dialog; Remove goes to the owner.
  assert.deepEqual(session.calls, ["settings", "remove_selection"]);
  assert.deepEqual(session.settingsIds, [undefined]);
});

test("a transient drawing gets only the rows it registered", () => {
  const session = new RecordingSession();
  const items = menu(
    { kind: "transient", registration: { menuItems: ["remove"] } },
    session
  );
  assert.equal(selectable(items).length, 1);
  assert.equal(rowNamed(items, "Settings…"), null);
  choose(items, "Remove");
  assert.deepEqual(session.calls, ["remove_selection"]);
});

test("the rows act on the drawing: settings, clone, copy, visual order, hide, remove", () => {
  const session = new RecordingSession();
  const drawing = trendLine("a");
  const items = menu({ kind: "stored", drawings: [drawing] }, session);

  choose(items, "Settings…");
  choose(items, "Clone");
  choose(items, "Copy");
  choose(items, "Bring to front");
  choose(items, "Send backward");
  choose(items, "Hide");
  choose(items, "Remove");

  assert.deepEqual(session.settingsIds, [["a"]]);
  assert.deepEqual(session.orders, ["front", "backward"]);
  assert.deepEqual(session.removed, [["a"]]);
  assert.deepEqual(session.calls, [
    "settings",
    "clone",
    "copy",
    "reorder",
    "reorder",
    "hide",
    "remove",
  ]);
});

test("Visibility on intervals checks the drawing's preset and sets one for the chart's interval", () => {
  const session = new RecordingSession();
  const only = INTERVAL_VISIBILITY_PRESET_LABELS.current_only;
  const above = INTERVAL_VISIBILITY_PRESET_LABELS.current_and_above;
  const drawing = trendLine("a", {
    visibility: intervalVisibilityPreset("current_only", HOUR),
  });
  const items = menu({ kind: "stored", drawings: [drawing] }, session);

  assert.equal(isChecked(items, only), true);
  assert.equal(isChecked(items, above), false);

  choose(items, above);
  const [visibility] = session.visibilities;
  assert.ok(visibility);
  assert.equal(visibleOnInterval(visibility, HOUR), true);
  assert.equal(
    visibleOnInterval(visibility, { kind: "time", seconds: 4 * 3600 }),
    true
  );
  assert.equal(
    visibleOnInterval(visibility, { kind: "time", seconds: 900 }),
    false
  );
});

test("on 1m Visibility on intervals checks one row when two presets give the same intervals", () => {
  const minute: VisibilityInterval = { kind: "time", seconds: 60 };
  const labels = INTERVAL_VISIBILITY_PRESET_LABELS;
  const checkedRows = (preset: "all" | "current_only") => {
    const drawing = trendLine("a", {
      visibility: intervalVisibilityPreset(preset, minute),
    });
    const items = menu(
      { kind: "stored", drawings: [drawing] },
      new RecordingSession(),
      {
        interval: minute,
      }
    );
    return [
      labels.current_and_above,
      labels.current_and_below,
      labels.current_only,
      labels.all,
    ].filter((label) => isChecked(items, label));
  };

  assert.deepEqual(checkedRows("all"), [labels.all]);
  assert.deepEqual(checkedRows("current_only"), [labels.current_only]);
});

test("without a known interval only All intervals is offered", () => {
  const session = new RecordingSession();
  const drawing = trendLine("a", {
    visibility: intervalVisibilityPreset("current_only", HOUR),
  });
  const items = menu({ kind: "stored", drawings: [drawing] }, session, {
    interval: null,
  });
  const presets = submenuItems(items, "Visibility on intervals");
  assert.equal(selectable(presets).length, 1);

  choose(presets, INTERVAL_VISIBILITY_PRESET_LABELS.all);
  const [visibility] = session.visibilities;
  assert.ok(visibility);
  assert.equal(visibleOnAllIntervals(visibility), true);
});

test("Lock becomes Unlock when every selected drawing is locked", () => {
  const session = new RecordingSession();
  const lockedItems = menu(
    { kind: "stored", drawings: [trendLine("a", { locked: true })] },
    session
  );
  assert.equal(rowNamed(lockedItems, "Lock"), null);
  choose(lockedItems, "Unlock");

  const mixedItems = menu(
    {
      kind: "stored",
      drawings: [trendLine("a", { locked: true }), trendLine("b")],
    },
    session
  );
  choose(mixedItems, "Lock");
  assert.deepEqual(session.locks, [false, true]);
});

test("Template applies a saved style or the default and keeps the drawing's text", () => {
  const session = new RecordingSession();
  const source = edited(trendLine("source"), ["stroke", "width"], 3);
  const template = drawingTemplateOf(source, "template_1", "Thick");
  assert.ok(template);
  const drawing = edited(
    edited(trendLine("a"), ["stroke", "width"], 1),
    ["text", "content"],
    "breakout"
  );
  let saveAsOpened = 0;
  const items = menu(
    { kind: "stored", drawings: [drawing] },
    session,
    { templates: [template] },
    () => {
      saveAsOpened += 1;
    }
  );

  choose(items, "Thick");
  choose(items, "Apply default drawing template");
  choose(items, "Save drawing template as…");

  const [saved, defaults] = session.replaced;
  assert.ok(saved && defaults);
  assert.equal(saved.command, "style");
  const [styled] = saved.drawings;
  assert.ok(styled);
  assert.equal(fieldNumber(drawingFieldValues(styled), ["stroke", "width"]), 3);
  assert.equal(
    fieldText(drawingFieldValues(styled), ["text", "content"]),
    "breakout"
  );

  const [reset] = defaults.drawings;
  assert.ok(reset);
  assert.equal(
    fieldNumber(drawingFieldValues(reset), ["stroke", "width"]),
    fieldNumber(drawingFieldValues(trendLine("fresh")), ["stroke", "width"])
  );
  assert.equal(
    fieldText(drawingFieldValues(reset), ["text", "content"]),
    "breakout"
  );
  assert.equal(saveAsOpened, 1);
});

test("several drawings: no Template, and Sync only in a multi-chart layout", () => {
  const session = new RecordingSession();
  const layout = { kind: "layout", layoutId: "layout_1" } as const;
  const drawings = [
    trendLine("a", { sync: layout }),
    trendLine("b", { sync: layout }),
  ];
  const alone = menu({ kind: "stored", drawings }, session);
  assert.equal(rowNamed(alone, "Template"), null);
  assert.equal(rowNamed(alone, "Sync"), null);

  const inLayout = menu({ kind: "stored", drawings }, session, {
    syncAvailable: true,
  });
  assert.equal(isChecked(inLayout, DRAWING_SYNC_LABELS.layout), true);
  assert.equal(isChecked(inLayout, DRAWING_SYNC_LABELS.global), false);
  choose(inLayout, DRAWING_SYNC_LABELS.global);
  assert.deepEqual(session.syncs, ["global"]);

  const mixed = menu(
    {
      kind: "stored",
      drawings: [trendLine("c"), trendLine("d", { sync: layout })],
    },
    session,
    { syncAvailable: true }
  );
  assert.equal(
    selectable(submenuItems(mixed, "Sync")).some(
      (entry) => entry.kind === "radio" && entry.checked
    ),
    false
  );
});
