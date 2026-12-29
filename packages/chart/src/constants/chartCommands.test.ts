import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { QuickSearchCommand } from "../components/QuickSearchDialog";
import {
  chartContextMenuItems,
  type ChartMenuActions,
} from "../contextMenu/chartContextMenuItems";
import {
  intervalMenu,
  intervalMenuInput,
} from "../components/intervalMenuOptions";
import { chartTypeMenuRows } from "../display/chartType";
import { SIMULATION_DISABLED_REASON } from "../navigation/dateRanges";
import type { ChartType } from "../types/client/chart";
import {
  chartCommands,
  chartTypeCommands,
  intervalCommands,
  menuCommands,
  searchQuickSearchCommands,
  type ChartCommandSection,
} from "./chartCommands";

/** The rows Quick search shows for `text`, in the dialog's order (`searchQuickSearchCommands`). */
function typed(
  commands: readonly QuickSearchCommand[],
  text: string
): readonly QuickSearchCommand[] {
  return searchQuickSearchCommands(commands, text);
}

/** The chart menu's actions, each counting its runs under its name. */
function chartMenuActions(runs: string[]): ChartMenuActions {
  const ran = (name: string) => () => {
    runs.push(name);
  };
  return {
    resetView: ran("resetView"),
    copyPrice: ran("copyPrice"),
    paste: ran("paste"),
    createAlert: ran("createAlert"),
    setCursorLocked: (locked) => runs.push(`setCursorLocked:${locked}`),
    tableView: ran("tableView"),
    removeIndicators: ran("removeIndicators"),
    removeDrawings: ran("removeDrawings"),
    settings: ran("chartMenuSettings"),
  };
}

/** The chart menu at a place: `priceText` and a bar time there, or neither. */
function chartMenuSection(
  runs: string[],
  priceText: string | null = null
): ChartCommandSection {
  return {
    group: "Chart",
    menu: "Chart menu",
    entries: chartContextMenuItems(
      {
        priceText,
        pasteAvailable: true,
        cursorLocked: false,
        cursorLockAvailable: priceText !== null,
        indicatorCount: 2,
        drawingCount: 3,
        shortcut: () => undefined,
      },
      chartMenuActions(runs)
    ),
  };
}

function only(commands: readonly QuickSearchCommand[]): QuickSearchCommand {
  assert.equal(commands.length, 1, commands.map(({ label }) => label).join());
  const [command] = commands;
  if (command === undefined) {
    throw new Error("one command");
  }
  return command;
}

test("typing a chart menu action's label finds it and runs that action", () => {
  const runs: string[] = [];
  const commands = chartCommands([chartMenuSection(runs)]);

  only(typed(commands, "Reset chart view")).run();
  only(typed(commands, "Table view")).run();
  only(typed(commands, "Remove 3 drawings")).run();
  only(typed(commands, "Remove 2 indicators")).run();
  only(typed(commands, "Paste")).run();
  assert.deepEqual(runs, [
    "resetView",
    "tableView",
    "removeDrawings",
    "removeIndicators",
    "paste",
  ]);
  // The menu's name finds its rows too.
  assert.ok(typed(commands, "chart menu").length >= 5);
  // The chart has no object tree or data window: Quick search offers neither.
  assert.deepEqual(typed(commands, "object tree"), []);
  assert.deepEqual(typed(commands, "data window"), []);
});

test("Add alert, Copy price and the cursor line lock run at Quick search's place", () => {
  const runs: string[] = [];
  const commands = chartCommands([chartMenuSection(runs, "64,250.50")]);

  const alert = only(typed(commands, "Add alert"));
  assert.equal(alert.label, "Add alert at 64,250.50…");
  alert.run();
  const copy = only(typed(commands, "Copy price"));
  assert.equal(copy.label, "Copy price 64,250.50");
  copy.run();
  const lock = only(typed(commands, "Lock vertical cursor line"));
  assert.equal(lock.disabled, undefined);
  lock.run();
  assert.deepEqual(runs, ["createAlert", "copyPrice", "setCursorLocked:true"]);
});

test("a setting's row shows its state as its menu does: a check mark or a switch", () => {
  const runs: string[] = [];
  const chartMenu = (cursorLocked: boolean): QuickSearchCommand[] =>
    chartCommands([
      {
        group: "Chart",
        menu: "Chart menu",
        entries: chartContextMenuItems(
          {
            priceText: "64,250.50",
            pasteAvailable: true,
            cursorLocked,
            cursorLockAvailable: true,
            indicatorCount: 0,
            drawingCount: 0,
            shortcut: () => undefined,
          },
          chartMenuActions(runs)
        ),
      },
    ]);

  // The locked line: checked, and choosing it unlocks.
  const locked = only(typed(chartMenu(true), "Lock vertical cursor line"));
  assert.deepEqual(locked.check, { kind: "check", checked: true });
  locked.run();
  assert.deepEqual(runs, ["setCursorLocked:false"]);
  assert.deepEqual(
    only(typed(chartMenu(false), "Lock vertical cursor line")).check,
    { kind: "check", checked: false }
  );
  // An action has no state.
  assert.equal(only(typed(chartMenu(true), "Copy price")).check, undefined);

  const entries: ActionMenuEntry[] = [
    { kind: "label", id: "scale", label: "Scale" },
    {
      kind: "radio",
      id: "regular",
      label: "Regular",
      checked: false,
      onSelect: () => runs.push("regular"),
    },
    {
      kind: "radio",
      id: "logarithmic",
      label: "Logarithmic",
      checked: true,
      onSelect: () => runs.push("logarithmic"),
    },
    { kind: "separator", id: "separator" },
    {
      kind: "toggle",
      id: "snap",
      label: "Snap to indicators",
      checked: true,
      onCheckedChange: (checked) => runs.push(`snap:${checked}`),
    },
  ];
  const commands = menuCommands({ group: "Scales", menu: "Menu", entries });
  assert.deepEqual(
    commands.map(({ label, check }) => [label, check]),
    [
      ["Regular", { kind: "check", checked: false }],
      ["Logarithmic", { kind: "check", checked: true }],
      ["Snap to indicators", { kind: "switch", checked: true }],
    ]
  );
});

test("without a price and a bar there, the place's rows are not offered", () => {
  const runs: string[] = [];
  const commands = chartCommands([chartMenuSection(runs)]);
  assert.deepEqual(typed(commands, "Copy price"), []);
  assert.deepEqual(typed(commands, "Add alert"), []);
  assert.equal(
    only(typed(commands, "Lock vertical cursor line")).disabled,
    true
  );
});

test("a row in two menus shows once, the earlier menu's", () => {
  const runs: string[] = [];
  const mainMenu: ChartCommandSection = {
    group: "Chart",
    menu: "Main menu",
    entries: [
      {
        kind: "action",
        id: "settings",
        label: "Settings…",
        onSelect: () => runs.push("mainMenuSettings"),
      },
    ],
  };
  const commands = chartCommands([mainMenu, chartMenuSection(runs)]);
  only(typed(commands, "Settings…")).run();
  assert.deepEqual(runs, ["mainMenuSettings"]);
});

test("check boxes flip, submenu rows carry the submenu's name, and non-actions are left out", () => {
  const changes: boolean[] = [];
  const picked: string[] = [];
  const entries: ActionMenuEntry[] = [
    { kind: "label", id: "heading", label: "Panels" },
    {
      kind: "checkbox",
      id: "drawings_panel",
      label: "Drawings panel",
      checked: true,
      onCheckedChange: (checked) => changes.push(checked),
    },
    { kind: "separator", id: "separator" },
    {
      kind: "submenu",
      id: "move_to",
      label: "Move to",
      items: [
        {
          kind: "radio",
          id: "new_pane",
          label: "New pane below",
          checked: false,
          onSelect: () => picked.push("new_pane"),
        },
      ],
    },
    {
      kind: "submenu",
      id: "off",
      label: "Unavailable",
      disabled: true,
      items: [
        {
          kind: "action",
          id: "hidden_row",
          label: "Hidden row",
          onSelect: () => picked.push("hidden_row"),
        },
      ],
    },
    { kind: "link", id: "help", label: "Help", href: "/help" },
    {
      kind: "action",
      id: "disabled_row",
      label: "Disabled row",
      disabled: true,
      description: "Not available here",
      onSelect: () => picked.push("disabled_row"),
    },
  ];
  const commands = menuCommands({ group: "Chart", menu: "Menu", entries });

  assert.deepEqual(
    commands.map(({ label }) => label),
    ["Drawings panel", "New pane below", "Disabled row"]
  );
  only(typed(commands, "Drawings panel")).run();
  assert.deepEqual(changes, [false]);
  const moved = only(typed(commands, "New pane below"));
  assert.deepEqual(moved.keywords, ["Menu", "Move to"]);
  moved.run();
  assert.deepEqual(picked, ["new_pane"]);
  const disabled = only(typed(commands, "Disabled row"));
  assert.equal(disabled.disabled, true);
  assert.equal(disabled.description, "Not available here");
  assert.equal(new Set(commands.map(({ id }) => id)).size, commands.length);
});

test("a radio row carries its group's heading: a keyword, or its name with qualifyChoices", () => {
  const picked: string[] = [];
  const pick = (id: string) => () => {
    picked.push(id);
  };
  const entries: ActionMenuEntry[] = [
    { kind: "label", id: "orders", label: "Orders and positions" },
    {
      kind: "checkbox",
      id: "execution_labels",
      label: "Execution labels",
      checked: false,
      onCheckedChange: () => picked.push("execution_labels"),
    },
    { kind: "label", id: "tp_sl-label", label: "TP/SL display" },
    {
      kind: "radio",
      id: "tp_sl-value",
      label: "Value",
      checked: true,
      onSelect: pick("tp_sl-value"),
    },
    {
      kind: "radio",
      id: "tp_sl-percentage",
      label: "Percentage",
      checked: false,
      onSelect: pick("tp_sl-percentage"),
    },
    { kind: "label", id: "pnl-label", label: "Position P&L" },
    {
      kind: "radio",
      id: "pnl-value",
      label: "Value",
      checked: false,
      onSelect: pick("pnl-value"),
    },
    {
      kind: "checkbox",
      id: "extend_lines_left",
      label: "Extend lines left",
      checked: false,
      onCheckedChange: () => picked.push("extend_lines_left"),
    },
  ];

  const display = chartCommands([
    { group: "Display", menu: "Display", entries, qualifyChoices: true },
  ]);
  assert.deepEqual(
    display.map(({ label }) => label),
    [
      "Execution labels",
      "TP/SL display: Value",
      "TP/SL display: Percentage",
      "Position P&L: Value",
      "Extend lines left",
    ]
  );
  only(typed(display, "Position P&L: Value")).run();
  assert.deepEqual(picked, ["pnl-value"]);
  // A heading names only the radio rows right after it.
  assert.deepEqual(
    typed(display, "P&L").map(({ label }) => label),
    ["Position P&L: Value"]
  );

  const flyout = menuCommands({ group: "Drawings", menu: "Trend", entries });
  const percentage = only(typed(flyout, "Percentage"));
  assert.equal(percentage.label, "Percentage");
  assert.deepEqual(percentage.keywords, ["Trend", "TP/SL display"]);
  assert.deepEqual(only(typed(flyout, "Extend lines left")).keywords, [
    "Trend",
  ]);
});

test("one name in two groups shows in both; excluded rows are left out", () => {
  const ran: string[] = [];
  const row = (id: string, label: string, run: string): ActionMenuEntry => ({
    kind: "action",
    id,
    label,
    onSelect: () => ran.push(run),
  });
  const commands = chartCommands([
    {
      group: "Cursors",
      menu: "Cursors",
      entries: [row("cursor:arrow", "Arrow", "arrow cursor")],
    },
    {
      group: "Drawings",
      menu: "Annotation tools",
      entries: [row("tool:arrow", "Arrow", "arrow tool")],
    },
    {
      group: "Drawings",
      menu: "Remove objects",
      entries: [
        row("drawings", "Remove 3 drawings", "remove drawings"),
        row("all", "Remove 3 drawings & 2 indicators", "remove all"),
      ],
      exclude: ["drawings"],
    },
  ]);
  assert.deepEqual(
    commands.map(({ group, label }) => `${group}: ${label}`),
    [
      "Cursors: Arrow",
      "Drawings: Arrow",
      "Drawings: Remove 3 drawings & 2 indicators",
    ]
  );
  commands.forEach((command) => command.run());
  assert.deepEqual(ran, ["arrow cursor", "arrow tool", "remove all"]);
});

test("every interval of the menu is a command, found by its chip label too", () => {
  const picked: string[] = [];
  const input = intervalMenuInput(
    {
      timeframe: 60,
      favoriteTimeframes: [],
      customTimeframes: [],
      hiddenTimeframes: [],
    },
    [60, 3_600, 86_400],
    {
      canAggregate: undefined,
      isTimeframeAllowed: (seconds) => seconds !== 86_400,
    }
  );
  const options = intervalMenu(input).options;
  const commands = intervalCommands(options, "60", (value) =>
    picked.push(value)
  );
  assert.deepEqual(
    commands.map(({ label }) => label),
    ["1 minute", "1 hour", "1 day"]
  );
  // The chart's interval is checked, as the menu marks it.
  assert.deepEqual(
    commands.map(({ check }) => check?.checked),
    [true, false, false]
  );

  only(typed(commands, "1h")).run();
  assert.deepEqual(picked, ["3600"]);
  const day = only(typed(commands, "1 day"));
  assert.equal(day.disabled, true);
  assert.equal(day.description, SIMULATION_DISABLED_REASON);
});

test("every chart type is a command; an unavailable one shows its reason", () => {
  const picked: ChartType[] = [];
  const rows = chartTypeMenuRows("candles", [], {
    priceTickSize: null,
    replay: false,
  });
  const commands = chartTypeCommands(rows, (type) => picked.push(type));
  assert.equal(commands.length, rows.length);
  // The chart's type is the only checked one, as in the menu.
  assert.deepEqual(
    commands.filter(({ check }) => check?.checked === true).map(({ id }) => id),
    ["chart_type_candles"]
  );

  only(typed(commands, "Hollow candles")).run();
  assert.deepEqual(picked, ["hollow_candles"]);
  const unavailable = commands.filter(({ disabled }) => disabled === true);
  rows
    .filter(({ disabledReason }) => disabledReason !== null)
    .forEach(({ chartType, disabledReason }) => {
      const command = unavailable.find(
        ({ id }) => id === `chart_type_${chartType}`
      );
      assert.equal(command?.description, disabledReason);
    });
});

/** The chart types of a chart without a tick size as Quick search commands. */
function chartTypes(): QuickSearchCommand[] {
  const rows = chartTypeMenuRows("candles", [], {
    priceTickSize: null,
    replay: false,
  });
  return chartTypeCommands(rows, () => undefined);
}

test("Quick search finds the typed words as typed, never letters scattered over a row", () => {
  const runs: string[] = [];
  const mainMenu: ChartCommandSection = {
    group: "Chart",
    menu: "Main menu",
    entries: [
      {
        kind: "action",
        id: "drawings_panel",
        label: "Hide drawings panel",
        onSelect: () => runs.push("drawingsPanel"),
      },
      {
        kind: "action",
        id: "fullscreen",
        label: "Fullscreen mode",
        onSelect: () => runs.push("fullscreen"),
      },
    ],
  };
  const commands = chartCommands(
    [mainMenu, chartMenuSection(runs, "64,250.50")],
    chartTypes()
  );
  const labels = (text: string) =>
    typed(commands, text).map(({ label }) => label);

  // "alert" listed Table view, Hide drawings panel, Fullscreen mode and the chart types.
  assert.deepEqual(labels("alert"), ["Add alert at 64,250.50…"]);
  assert.deepEqual(labels(" ALERT "), ["Add alert at 64,250.50…"]);
  assert.deepEqual(labels("copy"), ["Copy price 64,250.50"]);
  assert.deepEqual(labels("rsi"), []);
  assert.deepEqual(labels("replay"), []);
  // Every typed word, in any order; the ids are not searched.
  assert.deepEqual(labels("view table"), ["Table view"]);
  assert.deepEqual(labels("table_view"), []);
  // Nothing typed: every command, in order.
  assert.deepEqual(
    labels("  "),
    commands.map(({ label }) => label)
  );
});

test("Quick search lists the best match first: label start, word start, inside a word, then keywords", () => {
  const types = chartTypes();
  assert.deepEqual(
    typed(types, "line").map(({ label }) => label),
    ["Line", "Line with markers", "Line break", "Step line", "Baseline"]
  );

  // Every row's group holds "chart"; the one label that holds it comes first.
  const commands = chartCommands([chartMenuSection([])], types);
  const chart = typed(commands, "chart");
  assert.equal(chart.length, commands.length);
  assert.equal(chart[0]?.label, "Reset chart view");
});
