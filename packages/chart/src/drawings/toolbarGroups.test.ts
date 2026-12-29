import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChartDrawingCursor } from "../types/client/chart";
import {
  hideOptionPatch,
  lockOptionPatch,
  ZOOM_OVERLAY_NAME,
  type DrawingArm,
} from "./drawingController";
import { DEFAULT_DRAWINGS } from "./drawingSettings";
import {
  DRAWING_TOOL_DEFINITIONS,
  DRAWING_TOOL_SECTION_HEADINGS,
  MEASURE_OVERLAY_NAME,
  drawingToolsOfGroup,
} from "./drawingTools";
import {
  DRAWING_HIDE_OPTIONS,
  DRAWING_LOCK_OPTIONS,
  FORECAST_HINT,
  FORECAST_NOT_TIME_BASED,
  FORECAST_TOUCH_HINT,
  MEASURE_HINT,
  MEASURE_TOUCH_HINT,
  availableGlyphTools,
  drawingFlyoutRows,
  drawingGroupAvailable,
  drawingHintText,
  drawingToolbarSlots,
  hideOptionOn,
  lockOptionOn,
  shownFavorites,
  shownGroupItem,
  syncChoiceChecked,
  toggleToolbarItem,
  toolbarItemActive,
  withFavorite,
  type DrawingFlyoutRow,
  type DrawingToolbarContext,
  type DrawingToolbarForecast,
  type ToolbarItemSession,
} from "./toolbarGroups";
import {
  defaultDrawingToolPreferences,
  isFavoriteToolbarItem,
  withLastUsedToolbarItem,
  type DrawingToolPreferences,
} from "./toolPreferences";
import type {
  ChartDrawingToolbarItem,
  DrawingTool,
  DrawingToolGroup,
} from "./types";

const TOOL_GROUPS: readonly DrawingToolGroup[] = [
  "trend",
  "gann_fibonacci",
  "patterns",
  "forecasting",
  "shapes",
  "annotations",
];

/** A chart where the overlays of `tools` (and `extra` templates) are registered. */
function registered(
  tools: readonly DrawingTool[],
  extra: readonly string[] = [],
  forecast: DrawingToolbarForecast | null = null
): DrawingToolbarContext {
  const names = new Set([
    ...tools.map((tool) => DRAWING_TOOL_DEFINITIONS[tool].overlay),
    ...extra,
  ]);
  return { overlayRegistered: (name) => names.has(name), forecast };
}

/** A chart where every template is registered. */
function everything(
  forecast: DrawingToolbarForecast | null = null
): DrawingToolbarContext {
  return { overlayRegistered: () => true, forecast };
}

function itemRows(rows: readonly DrawingFlyoutRow[]) {
  return rows.flatMap((row) => (row.kind === "item" ? [row] : []));
}

function toolsOf(rows: readonly DrawingFlyoutRow[]): DrawingTool[] {
  return itemRows(rows).flatMap(({ item }) =>
    item.kind === "tool" ? [item.tool] : []
  );
}

/** The session calls the toolbar makes, kept in memory. */
class FakeSession implements ToolbarItemSession {
  armed: DrawingArm | null = null;
  cursor: ChartDrawingCursor = "cross";
  armTool = (tool: DrawingArm) => {
    this.armed = tool;
  };
  disarm = () => {
    this.armed = null;
  };
  setCursor = (cursor: ChartDrawingCursor) => {
    this.armed = null;
    this.cursor = cursor;
  };
}

const TIME_BASED: DrawingToolbarForecast = {
  timeBased: true,
  pathExists: false,
};

test("each tool group's fly-out lists its tools in catalogue order, each under its section heading", () => {
  for (const group of TOOL_GROUPS) {
    const rows = drawingFlyoutRows(group, everything());
    const catalogue = drawingToolsOfGroup(group).map(({ tool }) => tool);
    assert.deepEqual(toolsOf(rows), catalogue, group);

    let heading: string | null = null;
    const headings: string[] = [];
    rows.forEach((row, index) => {
      switch (row.kind) {
        case "heading":
          heading = row.label;
          headings.push(row.label);
          // Sections after the first are set apart by a separator.
          assert.equal(
            rows[index - 1]?.kind,
            index === 0 ? undefined : "separator"
          );
          break;
        case "item": {
          assert.equal(row.item.kind, "tool");
          if (row.item.kind === "tool") {
            const { section } = DRAWING_TOOL_DEFINITIONS[row.item.tool];
            assert.notEqual(section, null);
            assert.equal(
              heading,
              section === null ? null : DRAWING_TOOL_SECTION_HEADINGS[section],
              row.item.tool
            );
          }
          break;
        }
        case "separator":
          assert.equal(rows[index + 1]?.kind, "heading");
          break;
        case "values_tooltip":
          assert.fail("only the Cursors fly-out has the values tooltip toggle");
      }
    });
    assert.equal(new Set(headings).size, headings.length, group);
  }
});

test("tools whose overlay is not registered are left out, with a section left empty", () => {
  const rows = drawingFlyoutRows(
    "trend",
    registered(["trendLine", "horizontalRay", "pitchfork"])
  );
  assert.deepEqual(toolsOf(rows), ["trendLine", "horizontalRay", "pitchfork"]);
  const headings = rows.flatMap((row) =>
    row.kind === "heading" ? [row.label] : []
  );
  assert.deepEqual(headings, [
    DRAWING_TOOL_SECTION_HEADINGS.lines,
    DRAWING_TOOL_SECTION_HEADINGS.pitchforks,
  ]);
});

test("a group shows only while one of its tools is registered", () => {
  const context = registered(["fibRetracement"]);
  assert.equal(drawingGroupAvailable("gann_fibonacci", context), true);
  assert.equal(drawingGroupAvailable("patterns", context), false);
  assert.equal(drawingGroupAvailable("icons", context), false);
  assert.equal(drawingGroupAvailable("cursors", context), true);
  assert.equal(
    drawingGroupAvailable("icons", registered(["emoji"])),
    true,
    "the Icons group shows with emoji drawings"
  );
  assert.deepEqual(availableGlyphTools(registered(["emoji"])), ["emoji"]);
});

test("the Forecast row is listed after Ghost feed only while the chart has a forecast", () => {
  const without = itemRows(drawingFlyoutRows("forecasting", everything()));
  assert.equal(
    without.some(({ item }) => item.kind === "forecast"),
    false
  );

  const rows = itemRows(
    drawingFlyoutRows("forecasting", everything(TIME_BASED))
  );
  const forecast = rows.findIndex(({ item }) => item.kind === "forecast");
  const ghostFeed = rows.findIndex(
    ({ item }) => item.kind === "tool" && item.tool === "ghostFeed"
  );
  assert.equal(forecast, ghostFeed + 1);
  assert.equal(rows[forecast]?.disabledReason, null);
});

test("the Forecast row keeps its section heading while no forecasting tool is drawn", () => {
  const rows = drawingFlyoutRows("forecasting", registered([], [], TIME_BASED));
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["heading", "item"]
  );
  assert.equal(drawingGroupAvailable("forecasting", registered([])), false);
  assert.equal(
    drawingGroupAvailable("forecasting", registered([], [], TIME_BASED)),
    true
  );
});

test("the Forecast row continues a drawn path; it is disabled on a price-based chart type only", () => {
  const forecastRow = (forecast: DrawingToolbarForecast) =>
    itemRows(drawingFlyoutRows("forecasting", everything(forecast))).find(
      ({ item }) => item.kind === "forecast"
    );
  assert.equal(
    forecastRow({ timeBased: false, pathExists: false })?.disabledReason,
    FORECAST_NOT_TIME_BASED
  );
  // A drawn path does not disable the row: it continues the path.
  assert.equal(
    forecastRow({ timeBased: true, pathExists: true })?.disabledReason,
    null
  );
  assert.equal(
    forecastRow({ timeBased: false, pathExists: true })?.disabledReason,
    FORECAST_NOT_TIME_BASED
  );
});

test("the Cursors fly-out lists every cursor, then the eraser, then the values tooltip toggle", () => {
  const rows = drawingFlyoutRows("cursors", registered([]));
  const items = itemRows(rows);
  const cursors = items.filter(({ item }) => item.kind === "cursor");
  assert.equal(cursors.length, 7);
  const eraser = rows.findIndex(
    (row) => row.kind === "item" && row.item.kind === "eraser"
  );
  const lastCursor = rows.reduce(
    (last, row, index) =>
      row.kind === "item" && row.item.kind === "cursor" ? index : last,
    -1
  );
  assert.equal(rows[eraser - 1]?.kind, "separator");
  assert.ok(lastCursor < eraser);
  assert.equal(rows[rows.length - 1]?.kind, "values_tooltip");
  assert.equal(rows[rows.length - 2]?.kind, "separator");
});

test("a group button arms its last used tool, and keeps it after going back to the cursor", () => {
  const context = everything();
  const session = new FakeSession();
  let preferences = defaultDrawingToolPreferences();
  const state = () => ({
    armed: session.armed,
    cursor: session.cursor,
    preferences,
  });
  const first = shownGroupItem("trend", context, state());
  assert.deepEqual(first, {
    kind: "tool",
    tool: drawingToolsOfGroup("trend")[0]?.tool,
  });

  // A fly-out row chosen: the tool is armed and becomes the group's item.
  const ray: ChartDrawingToolbarItem = { kind: "tool", tool: "ray" };
  assert.equal(toggleToolbarItem(session, ray, session.cursor), true);
  preferences = withLastUsedToolbarItem(preferences, ray);
  assert.deepEqual(session.armed, { kind: "drawing", tool: "ray" });
  assert.deepEqual(shownGroupItem("trend", context, state()), ray);
  assert.equal(toolbarItemActive(ray, session.armed, session.cursor), true);

  // The button clicked again disarms; the group still shows the ray.
  assert.equal(toggleToolbarItem(session, ray, session.cursor), false);
  assert.equal(session.armed, null);
  assert.deepEqual(shownGroupItem("trend", context, state()), ray);
  assert.equal(toolbarItemActive(ray, session.armed, session.cursor), false);

  // Another group's last used tool is its own.
  assert.notDeepEqual(shownGroupItem("shapes", context, state()), ray);
});

test("a tool armed some other way shows on its group button while armed", () => {
  const preferences = defaultDrawingToolPreferences();
  const armed: DrawingArm = { kind: "drawing", tool: "crossLine" };
  assert.deepEqual(
    shownGroupItem("trend", everything(), {
      armed,
      cursor: "cross",
      preferences,
    }),
    { kind: "tool", tool: "crossLine" }
  );
  assert.deepEqual(
    shownGroupItem("shapes", everything(), {
      armed,
      cursor: "cross",
      preferences,
    }),
    shownGroupItem("shapes", everything(), {
      armed: null,
      cursor: "cross",
      preferences,
    })
  );
});

test("a last used tool that is no longer drawn gives way to the group's first drawn tool", () => {
  const preferences = withLastUsedToolbarItem(defaultDrawingToolPreferences(), {
    kind: "tool",
    tool: "pitchfork",
  });
  assert.deepEqual(
    shownGroupItem("trend", registered(["verticalLine", "crossLine"]), {
      armed: null,
      cursor: "cross",
      preferences,
    }),
    { kind: "tool", tool: "verticalLine" }
  );
});

test("the Cursors button shows the eraser while it is armed, else the chart's cursor, pressed once nothing is armed", () => {
  const context = registered(["trendLine"]);
  let preferences = defaultDrawingToolPreferences();
  const session = new FakeSession();
  const shown = () =>
    shownGroupItem("cursors", context, {
      armed: session.armed,
      cursor: session.cursor,
      preferences,
    });

  const dot: ChartDrawingToolbarItem = { kind: "cursor", cursor: "dot" };
  toggleToolbarItem(session, dot, session.cursor);
  preferences = withLastUsedToolbarItem(preferences, dot);
  assert.deepEqual(shown(), dot);

  const eraser: ChartDrawingToolbarItem = { kind: "eraser" };
  toggleToolbarItem(session, eraser, session.cursor);
  preferences = withLastUsedToolbarItem(preferences, eraser);
  assert.deepEqual(shown(), eraser);
  assert.equal(toolbarItemActive(eraser, session.armed, session.cursor), true);

  // A trend line is armed after the eraser, then drawn: the chart is back on the dot.
  session.armTool({ kind: "drawing", tool: "trendLine" });
  assert.deepEqual(shown(), dot);
  assert.equal(toolbarItemActive(dot, session.armed, session.cursor), false);
  session.disarm();
  assert.deepEqual(shown(), dot);
  assert.equal(toolbarItemActive(dot, session.armed, session.cursor), true);

  // A click on the Cursors button keeps the cursor in effect; it does not arm the eraser.
  assert.equal(toggleToolbarItem(session, dot, session.cursor), false);
  assert.equal(session.armed, null);

  // The armed eraser clicked again disarms it, back to the dot, pressed.
  toggleToolbarItem(session, eraser, session.cursor);
  assert.equal(toggleToolbarItem(session, eraser, session.cursor), false);
  assert.deepEqual(shown(), dot);
  assert.equal(toolbarItemActive(dot, session.armed, session.cursor), true);
});

test("choosing a cursor disarms the tool; clicking the cursor in effect changes nothing", () => {
  const session = new FakeSession();
  session.armTool({ kind: "drawing", tool: "trendLine" });
  const cross: ChartDrawingToolbarItem = { kind: "cursor", cursor: "cross" };
  assert.equal(toolbarItemActive(cross, session.armed, session.cursor), false);
  assert.equal(toggleToolbarItem(session, cross, session.cursor), true);
  assert.equal(session.armed, null);
  assert.equal(toolbarItemActive(cross, session.armed, session.cursor), true);
  assert.equal(toggleToolbarItem(session, cross, session.cursor), false);
  assert.equal(session.cursor, "cross");
});

test("the Icons button keeps the last picked emoji while emoji drawings are drawn", () => {
  const rocket: ChartDrawingToolbarItem = {
    kind: "glyph",
    tool: "emoji",
    glyph: "🚀",
  };
  const preferences = withLastUsedToolbarItem(
    defaultDrawingToolPreferences(),
    rocket
  );
  const state = { armed: null, cursor: "cross" as const, preferences };
  assert.deepEqual(
    shownGroupItem("icons", registered(["emoji"]), state),
    rocket
  );
  assert.equal(shownGroupItem("icons", registered([]), state), null);
});

test("a fly-out star adds the item to the favourites bar once and removes it again", () => {
  const context = everything(TIME_BASED);
  const fib: ChartDrawingToolbarItem = { kind: "tool", tool: "fibRetracement" };
  const forecast: ChartDrawingToolbarItem = { kind: "forecast" };
  let preferences: DrawingToolPreferences = defaultDrawingToolPreferences();

  preferences = withFavorite(preferences, fib, true);
  preferences = withFavorite(preferences, fib, true);
  preferences = withFavorite(preferences, forecast, true);
  assert.deepEqual(shownFavorites(preferences, context), [fib, forecast]);

  preferences = withFavorite(preferences, fib, false);
  assert.equal(isFavoriteToolbarItem(preferences, fib), false);
  assert.deepEqual(shownFavorites(preferences, context), [forecast]);
});

test("the favourites bar leaves out starred tools that are not drawn and the forecast without Simulation", () => {
  let preferences = defaultDrawingToolPreferences();
  for (const item of [
    { kind: "tool", tool: "gannFan" },
    { kind: "cursor", cursor: "magic" },
    { kind: "forecast" },
    { kind: "measure" },
  ] satisfies ChartDrawingToolbarItem[]) {
    preferences = withFavorite(preferences, item, true);
  }
  assert.deepEqual(
    shownFavorites(preferences, registered([], [MEASURE_OVERLAY_NAME])),
    [{ kind: "cursor", cursor: "magic" }, { kind: "measure" }]
  );
});

test("the column leaves out what is not drawn and keeps separators only between shown slots", () => {
  const bare = drawingToolbarSlots({ ...registered([]), syncAvailable: false });
  const groups = bare.flatMap((slot) =>
    slot.kind === "group" ? [slot.group] : []
  );
  assert.deepEqual(groups, ["cursors"]);
  assert.equal(
    bare.some((slot) => slot.kind === "measure" || slot.kind === "zoom"),
    false
  );
  assert.equal(
    bare.some((slot) => slot.kind === "sync"),
    false
  );
  const kinds = bare.map((slot) => slot.kind);
  assert.notEqual(kinds[0], "separator");
  assert.notEqual(kinds[kinds.length - 1], "separator");
  kinds.forEach((kind, index) => {
    if (kind === "separator") {
      assert.notEqual(kinds[index + 1], "separator");
    }
  });

  const full = drawingToolbarSlots({
    ...registered(
      ["trendLine", "emoji"],
      [MEASURE_OVERLAY_NAME, ZOOM_OVERLAY_NAME]
    ),
    syncAvailable: true,
  });
  const shown: string[] = full.map((slot) =>
    slot.kind === "group" ? slot.group : slot.kind
  );
  for (const expected of ["trend", "icons", "measure", "zoom", "sync"]) {
    assert.ok(shown.includes(expected), expected);
  }
  assert.ok(shown.indexOf("hide") < shown.indexOf("sync"));
  assert.ok(shown.indexOf("sync") < shown.indexOf("remove"));
});

test("the Lock and Hide buttons show pressed exactly while their chosen option is on", () => {
  for (const option of DRAWING_LOCK_OPTIONS) {
    const on = {
      ...DEFAULT_DRAWINGS,
      ...lockOptionPatch(DEFAULT_DRAWINGS, option),
    };
    assert.equal(on.lockOption, option);
    assert.equal(lockOptionOn(on, option), true, option);
    const off = { ...on, ...lockOptionPatch(on, option) };
    assert.equal(lockOptionOn(off, option), false, option);
  }
  for (const option of DRAWING_HIDE_OPTIONS) {
    const on = {
      ...DEFAULT_DRAWINGS,
      ...hideOptionPatch(DEFAULT_DRAWINGS, option),
    };
    assert.equal(on.hideOption, option);
    assert.equal(hideOptionOn(on, option), true, option);
    const off = { ...on, ...hideOptionPatch(on, option) };
    assert.equal(hideOptionOn(off, option), false, option);
  }
});

test("a Sync row is checked for new drawings only while the selection is synced the same way", () => {
  assert.equal(syncChoiceChecked("global", "global", []), true);
  assert.equal(syncChoiceChecked("layout", "global", []), false);
  assert.equal(
    syncChoiceChecked("global", "global", ["global", "chart"]),
    false
  );
  assert.equal(syncChoiceChecked("chart", "chart", ["chart"]), true);
});

test("the hint chip shows while measure or the forecast waits for clicks", () => {
  assert.notEqual(drawingHintText({ kind: "measure" }, "mouse"), null);
  assert.notEqual(drawingHintText({ kind: "forecast" }, "mouse"), null);
  assert.equal(drawingHintText(null, "mouse"), null);
  assert.equal(drawingHintText({ kind: "eraser" }, "mouse"), null);
  assert.equal(
    drawingHintText({ kind: "drawing", tool: "trendLine" }, "mouse"),
    null
  );
  assert.equal(drawingHintText(null, "touch"), null);
});

test("after a tap the forecast hint says tap and double-tap", () => {
  assert.equal(drawingHintText({ kind: "forecast" }, "mouse"), FORECAST_HINT);
  assert.equal(
    drawingHintText({ kind: "forecast" }, "touch"),
    FORECAST_TOUCH_HINT
  );
});

test("after a tap the measure hint says tap", () => {
  assert.equal(drawingHintText({ kind: "measure" }, "mouse"), MEASURE_HINT);
  assert.equal(
    drawingHintText({ kind: "measure" }, "touch"),
    MEASURE_TOUCH_HINT
  );
});
