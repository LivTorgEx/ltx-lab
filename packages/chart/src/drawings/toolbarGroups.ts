// The left drawing toolbar as data: its slots in TradingView's order, the fly-out rows of
// each group, the item each group button shows and arms, and the texts of the utility
// buttons. The components of the toolbar render what these functions return.

import {
  chartShortcut,
  shortcutKeysText,
  shortcutText,
} from "../constants/shortcuts";
import type { PointerInput } from "../hooks/ui/usePointerInput";
import type {
  ChartDrawingCursor,
  ChartSettingsDrawings,
} from "../types/client/chart";
import {
  ZOOM_OVERLAY_NAME,
  type DrawingArm,
  type DrawingHideOption,
  type DrawingLockOption,
} from "./drawingController";
import type { DrawingSession } from "./drawingSessionContext";
import { CHART_DRAWING_CURSORS } from "./drawingSettings";
import type { DrawingSyncChoice } from "./drawingSync";
import {
  DRAWING_TOOL_DEFINITIONS,
  DRAWING_TOOL_SECTION_HEADINGS,
  MEASURE_OVERLAY_NAME,
  drawingToolTitle,
  drawingToolsOfGroup,
  type DrawingToolDefinition,
  type DrawingToolSection,
} from "./drawingTools";
import {
  defaultDrawingToolPreferences,
  isFavoriteToolbarItem,
  sameToolbarItem,
  toggleFavoriteToolbarItem,
  toolbarItemGroup,
  type DrawingToolPreferences,
} from "./toolPreferences";
import type {
  ChartDrawingToolbarItem,
  DrawingTool,
  DrawingToolGroup,
} from "./types";

function assertNever(value: never): never {
  throw new Error(`Unexpected toolbar value ${String(value)}`);
}

/** Tooltips of the group buttons and names of their fly-outs, as in TradingView. */
export const DRAWING_TOOL_GROUP_LABELS: Readonly<
  Record<DrawingToolGroup, string>
> = {
  cursors: "Cursors",
  trend: "Trend tools",
  gann_fibonacci: "Gann and Fibonacci tools",
  patterns: "Patterns",
  forecasting: "Forecasting and measurement tools",
  shapes: "Geometric shapes",
  annotations: "Annotation tools",
  icons: "Icons",
};

/** The Cursors fly-out rows, as in TradingView. */
export const DRAWING_CURSOR_LABELS: Readonly<
  Record<ChartDrawingCursor, string>
> = {
  cross: "Cross",
  horizontal: "Horizontal cursor",
  vertical: "Vertical cursor",
  dot: "Dot",
  arrow: "Arrow",
  demonstration: "Demonstration",
  magic: "Magic",
};

export const ERASER_LABEL = "Eraser";
export const VALUES_TOOLTIP_LABEL = "Values tooltip on long press";
export const MEASURE_LABEL = "Measure";
export const ZOOM_IN_LABEL = "Zoom in";
export const ZOOM_OUT_LABEL = "Zoom out";
export const KEEP_DRAWING_LABEL = "Keep drawing";
export const MAGNETS_LABEL = "Magnets";
export const SNAP_TO_INDICATORS_LABEL = "Snap to indicators";
export const LOCK_OPTIONS_LABEL = "Lock options";
export const HIDE_OPTIONS_LABEL = "Hide options";
export const SYNC_DRAWINGS_LABEL = "Sync drawings";
/** The Sync drawings button's tooltip (TradingView docs). */
export const SYNC_DRAWINGS_TITLE = "Sync drawings options";
export const REMOVE_OBJECTS_LABEL = "Remove objects";
export const ALWAYS_REMOVE_LOCKED_LABEL = "Always remove locked drawings";
export const FAVORITES_BAR_LABEL = "Favorite drawing tools";

/** The Simulation forecast row of the Forecasting fly-out (ours). */
export const FORECAST_LABEL = "Forecast";
/** Why the Forecast row is disabled on a price-based chart type. */
export const FORECAST_NOT_TIME_BASED =
  "Simulation needs a time-based chart type";
/** The Forecast row follows this tool in the FORECASTING section (slot 5). */
const FORECAST_ROW_AFTER: DrawingTool = "ghostFeed";

/** The Lock options fly-out, as in TradingView. */
export const DRAWING_LOCK_OPTIONS: readonly DrawingLockOption[] = [
  "drawings",
  "indicators",
  "all",
];

export const DRAWING_LOCK_LABELS: Readonly<Record<DrawingLockOption, string>> =
  {
    drawings: "Lock drawings",
    indicators: "Lock indicators",
    all: "Lock all",
  };

/**
 * The Lock options button's tooltip per chosen option: "Lock all" reads "Lock drawings and
 * indicators", as in TradingView; the other options are their row labels (unverified).
 */
export const DRAWING_LOCK_TITLES: Readonly<Record<DrawingLockOption, string>> =
  {
    drawings: "Lock drawings",
    indicators: "Lock indicators",
    all: "Lock drawings and indicators",
  };

/** The Hide options fly-out, as in TradingView (Hide positions and orders: TradingView docs). */
export const DRAWING_HIDE_OPTIONS: readonly DrawingHideOption[] = [
  "drawings",
  "indicators",
  "trading",
  "all",
];

export const DRAWING_HIDE_LABELS: Readonly<Record<DrawingHideOption, string>> =
  {
    drawings: "Hide drawings",
    indicators: "Hide indicators",
    trading: "Hide positions and orders",
    all: "Hide all",
  };

/**
 * The Hide options button's tooltip per chosen option: "Hide all drawings", as in TradingView;
 * the other options are their row labels (unverified).
 */
export const DRAWING_HIDE_TITLES: Readonly<Record<DrawingHideOption, string>> =
  {
    drawings: "Hide all drawings",
    indicators: "Hide indicators",
    trading: "Hide positions and orders",
    all: "Hide all",
  };

/** The chip at the bottom of the pane while the armed tool waits for clicks. */
export const MEASURE_HINT =
  "Click to set the start and the end of the measurement";
/** The measure chip on touch (klinecharts reads a tap as a click). */
export const MEASURE_TOUCH_HINT =
  "Tap to set the start and the end of the measurement";
/** The forecast tool's chip. */
export const FORECAST_HINT = "Click to add points, double-click to finish";
/** The forecast tool's chip on touch (klinecharts reads a double tap as a double-click). */
export const FORECAST_TOUCH_HINT = "Tap to add points, double-tap to finish";

/** The Simulation forecast as the toolbar sees it (from `KLineChart`'s `forecast`). */
export type DrawingToolbarForecast = {
  /** The chart type puts bars in time slots and the interval is not a tick or range one. */
  timeBased: boolean;
  /** A forecast path is drawn: the Forecast row continues it from its last point. */
  pathExists: boolean;
};

/** What decides which rows the toolbar lists. */
export type DrawingToolbarContext = {
  /** Whether a klinecharts overlay template is registered (`getSupportedOverlays()`). */
  overlayRegistered: (overlay: string) => boolean;
  /** The Simulation forecast; `null` while the chart has no `forecast`. */
  forecast: DrawingToolbarForecast | null;
};

/** Whether a toolbar item is listed, and whether it can be chosen now. */
export type ToolbarItemState =
  | { kind: "hidden" }
  | { kind: "enabled" }
  | { kind: "disabled"; reason: string };

const HIDDEN: ToolbarItemState = { kind: "hidden" };
const ENABLED: ToolbarItemState = { kind: "enabled" };

/**
 * Why the Forecast row cannot be chosen now; `null` when it can (it draws a path, or continues
 * the drawn one).
 */
export function forecastDisabledReason(
  forecast: DrawingToolbarForecast
): string | null {
  return forecast.timeBased ? null : FORECAST_NOT_TIME_BASED;
}

/**
 * Whether `item` is listed and can be chosen: a saved tool while its family's overlay is
 * registered, measure and zoom while theirs are, the forecast while `forecast` is passed.
 */
export function toolbarItemState(
  item: ChartDrawingToolbarItem,
  context: DrawingToolbarContext
): ToolbarItemState {
  switch (item.kind) {
    case "cursor":
    case "eraser":
      return ENABLED;
    case "tool":
    case "glyph":
      return context.overlayRegistered(
        DRAWING_TOOL_DEFINITIONS[item.tool].overlay
      )
        ? ENABLED
        : HIDDEN;
    case "forecast": {
      if (context.forecast === null) {
        return HIDDEN;
      }
      const reason = forecastDisabledReason(context.forecast);
      return reason === null ? ENABLED : { kind: "disabled", reason };
    }
    case "measure":
      return context.overlayRegistered(MEASURE_OVERLAY_NAME) ? ENABLED : HIDDEN;
    case "zoom":
      return context.overlayRegistered(ZOOM_OVERLAY_NAME) ? ENABLED : HIDDEN;
  }
}

/** A stable key of `item` (React keys, menu row ids). */
export function toolbarItemKey(item: ChartDrawingToolbarItem): string {
  switch (item.kind) {
    case "cursor":
      return `cursor:${item.cursor}`;
    case "tool":
      return `tool:${item.tool}`;
    case "glyph":
      return `glyph:${item.tool}:${item.glyph}`;
    case "eraser":
    case "forecast":
    case "measure":
    case "zoom":
      return item.kind;
  }
}

/** The name of `item` in the fly-outs and on the favourites bar. */
export function toolbarItemLabel(item: ChartDrawingToolbarItem): string {
  switch (item.kind) {
    case "cursor":
      return DRAWING_CURSOR_LABELS[item.cursor];
    case "tool":
    case "glyph":
      return DRAWING_TOOL_DEFINITIONS[item.tool].label;
    case "eraser":
      return ERASER_LABEL;
    case "forecast":
      return FORECAST_LABEL;
    case "measure":
      return MEASURE_LABEL;
    case "zoom":
      return ZOOM_IN_LABEL;
  }
}

/** The keys of `item` as the fly-out row shows them ("Alt+T"); `null` without keys. */
export function toolbarItemShortcut(
  item: ChartDrawingToolbarItem,
  apple: boolean
): string | null {
  switch (item.kind) {
    case "tool": {
      const { shortcut } = DRAWING_TOOL_DEFINITIONS[item.tool];
      return shortcut === null ? null : (shortcutText(shortcut, apple) ?? null);
    }
    case "measure": {
      const [keys] = chartShortcut("measure").keys;
      return keys === undefined ? null : shortcutKeysText(keys, apple);
    }
    case "cursor":
    case "glyph":
    case "eraser":
    case "forecast":
    case "zoom":
      return null;
  }
}

/** The tooltip of a button that arms `item`: its label and keys, as "Trendline (Alt+T)". */
export function toolbarItemTitle(
  item: ChartDrawingToolbarItem,
  apple: boolean
): string {
  if (item.kind === "tool") {
    return drawingToolTitle(item.tool, apple);
  }
  const label = toolbarItemLabel(item);
  const keys = toolbarItemShortcut(item, apple);
  return keys === null ? label : `${label} (${keys})`;
}

/** A row of a group's fly-out. */
export type DrawingFlyoutRow =
  /** A CAPS section heading. */
  | { kind: "heading"; id: string; label: string }
  | { kind: "separator"; id: string }
  /** A cursor or a tool; `disabledReason` set while it cannot be chosen. */
  | {
      kind: "item";
      id: string;
      item: ChartDrawingToolbarItem;
      disabledReason: string | null;
    }
  /** The Cursors toggle "Values tooltip on long press". */
  | { kind: "values_tooltip"; id: string };

function itemRow(
  item: ChartDrawingToolbarItem,
  context: DrawingToolbarContext
): DrawingFlyoutRow[] {
  const state = toolbarItemState(item, context);
  switch (state.kind) {
    case "hidden":
      return [];
    case "enabled":
      return [
        { kind: "item", id: toolbarItemKey(item), item, disabledReason: null },
      ];
    case "disabled":
      return [
        {
          kind: "item",
          id: toolbarItemKey(item),
          item,
          disabledReason: state.reason,
        },
      ];
  }
}

function definitionItem(
  definition: DrawingToolDefinition
): ChartDrawingToolbarItem | null {
  const { tool } = definition;
  return tool === "emoji" || tool === "icon" ? null : { kind: "tool", tool };
}

/** The Cursors fly-out: the cursors, the eraser and the values tooltip toggle. */
function cursorRows(): DrawingFlyoutRow[] {
  return [
    ...CHART_DRAWING_CURSORS.map(
      (cursor): DrawingFlyoutRow => ({
        kind: "item",
        id: toolbarItemKey({ kind: "cursor", cursor }),
        item: { kind: "cursor", cursor },
        disabledReason: null,
      })
    ),
    { kind: "separator", id: "separator-eraser" },
    {
      kind: "item",
      id: toolbarItemKey({ kind: "eraser" }),
      item: { kind: "eraser" },
      disabledReason: null,
    },
    { kind: "separator", id: "separator-values-tooltip" },
    { kind: "values_tooltip", id: "values-tooltip" },
  ];
}

/**
 * A tool group's fly-out in catalogue order: each section under its heading, sections apart
 * by a separator. Tools whose overlay is not registered are left out, and so is a section
 * left empty. The Forecasting section lists the Forecast row after Ghost feed while the chart
 * has `forecast`.
 */
function toolRows(
  group: DrawingToolGroup,
  context: DrawingToolbarContext
): DrawingFlyoutRow[] {
  const sections: { section: DrawingToolSection; rows: DrawingFlyoutRow[] }[] =
    [];
  for (const definition of drawingToolsOfGroup(group)) {
    const item = definitionItem(definition);
    if (item === null || definition.section === null) {
      continue;
    }
    const rows = [
      ...itemRow(item, context),
      ...(definition.tool === FORECAST_ROW_AFTER
        ? itemRow({ kind: "forecast" }, context)
        : []),
    ];
    const last = sections[sections.length - 1];
    if (last !== undefined && last.section === definition.section) {
      last.rows.push(...rows);
    } else {
      sections.push({ section: definition.section, rows });
    }
  }
  return sections
    .filter(({ rows }) => rows.length > 0)
    .flatMap(({ section, rows }, index): DrawingFlyoutRow[] => {
      const separator: DrawingFlyoutRow[] =
        index === 0 ? [] : [{ kind: "separator", id: `separator-${section}` }];
      const heading: DrawingFlyoutRow = {
        kind: "heading",
        id: `heading-${section}`,
        label: DRAWING_TOOL_SECTION_HEADINGS[section],
      };
      return [...separator, heading, ...rows];
    });
}

/** The rows of `group`'s fly-out; the Icons group has a panel instead (no rows). */
export function drawingFlyoutRows(
  group: DrawingToolGroup,
  context: DrawingToolbarContext
): DrawingFlyoutRow[] {
  switch (group) {
    case "cursors":
      return cursorRows();
    case "icons":
      return [];
    case "trend":
    case "gann_fibonacci":
    case "patterns":
    case "forecasting":
    case "shapes":
    case "annotations":
      return toolRows(group, context);
  }
}

/** The emoji and icon tools of the Icons panel whose overlays are registered. */
export function availableGlyphTools(
  context: DrawingToolbarContext
): ("emoji" | "icon")[] {
  return drawingToolsOfGroup("icons").flatMap(({ tool }) =>
    (tool === "emoji" || tool === "icon") &&
    context.overlayRegistered(DRAWING_TOOL_DEFINITIONS[tool].overlay)
      ? [tool]
      : []
  );
}

/** The items a group's fly-out lists (enabled or not). */
function groupItems(
  group: DrawingToolGroup,
  context: DrawingToolbarContext
): { item: ChartDrawingToolbarItem; enabled: boolean }[] {
  return drawingFlyoutRows(group, context).flatMap((row) =>
    row.kind === "item"
      ? [{ item: row.item, enabled: row.disabledReason === null }]
      : []
  );
}

/** Whether `group`'s button is shown: at least one of its rows is listed. */
export function drawingGroupAvailable(
  group: DrawingToolGroup,
  context: DrawingToolbarContext
): boolean {
  return group === "icons"
    ? availableGlyphTools(context).length > 0
    : groupItems(group, context).length > 0;
}

/** The toolbar item of the armed tool; `null` while the cursor is on. */
export function armedToolbarItem(
  armed: DrawingArm | null
): ChartDrawingToolbarItem | null {
  if (armed === null) {
    return null;
  }
  switch (armed.kind) {
    case "drawing":
      return { kind: "tool", tool: armed.tool };
    case "glyph":
      return { kind: "glyph", tool: armed.tool, glyph: armed.glyph };
    case "measure":
    case "forecast":
    case "eraser":
    case "zoom":
      return { kind: armed.kind };
  }
}

/** Whether `item` is in effect: its tool is armed, or (a cursor) it is the cursor while none is. */
export function toolbarItemActive(
  item: ChartDrawingToolbarItem,
  armed: DrawingArm | null,
  cursor: ChartDrawingCursor
): boolean {
  if (item.kind === "cursor") {
    return armed === null && item.cursor === cursor;
  }
  const armedItem = armedToolbarItem(armed);
  return armedItem !== null && sameToolbarItem(armedItem, item);
}

/** What a group button needs to pick its item. */
export type GroupButtonState = {
  armed: DrawingArm | null;
  /** `ChartSettings.drawings.cursor`. */
  cursor: ChartDrawingCursor;
  preferences: DrawingToolPreferences;
};

/**
 * The item a group button shows and arms: the armed tool when it is in the group, else the
 * group's last used item while it can be chosen, else its first item that can. The Cursors
 * button shows the eraser only while it is armed, else the chart's cursor: once the eraser,
 * a drawing or Escape disarms, the chart is back on that cursor, and its button is the
 * pressed one. The Icons button keeps the last picked emoji or icon while its tool is
 * registered. `null` when the group lists nothing.
 */
export function shownGroupItem(
  group: DrawingToolGroup,
  context: DrawingToolbarContext,
  { armed, cursor, preferences }: GroupButtonState
): ChartDrawingToolbarItem | null {
  const armedItem = armedToolbarItem(armed);
  if (armedItem !== null && toolbarItemGroup(armedItem) === group) {
    return armedItem;
  }
  const lastUsed = preferences.lastUsed[group];
  switch (group) {
    case "cursors":
      return { kind: "cursor", cursor };
    case "icons": {
      if (toolbarItemState(lastUsed, context).kind === "enabled") {
        return lastUsed;
      }
      const fallback = defaultDrawingToolPreferences().lastUsed.icons;
      return toolbarItemState(fallback, context).kind === "enabled"
        ? fallback
        : null;
    }
    case "trend":
    case "gann_fibonacci":
    case "patterns":
    case "forecasting":
    case "shapes":
    case "annotations": {
      const items = groupItems(group, context);
      const usable = items.find(
        ({ item, enabled }) => enabled && sameToolbarItem(item, lastUsed)
      );
      return (
        usable?.item ??
        items.find(({ enabled }) => enabled)?.item ??
        items[0]?.item ??
        null
      );
    }
  }
}

/** The session calls that choose toolbar items. */
export type ToolbarItemSession = Pick<
  DrawingSession,
  "armed" | "armTool" | "disarm" | "setCursor"
>;

/**
 * A fly-out row or a favourite chosen: a cursor becomes the chart's cursor (and disarms);
 * any other item is armed.
 */
export function chooseToolbarItem(
  session: ToolbarItemSession,
  item: ChartDrawingToolbarItem
): void {
  switch (item.kind) {
    case "cursor":
      session.setCursor(item.cursor);
      return;
    case "tool":
      session.armTool({ kind: "drawing", tool: item.tool });
      return;
    case "glyph":
      session.armTool({ kind: "glyph", tool: item.tool, glyph: item.glyph });
      return;
    case "eraser":
    case "forecast":
    case "measure":
    case "zoom":
      session.armTool({ kind: item.kind });
      return;
    default:
      assertNever(item);
  }
}

/**
 * A button of `item` clicked: the armed item disarms (back to the cursor), the cursor in
 * effect stays; else it is chosen. Returns whether it was chosen (its group button keeps it as
 * the last used item).
 */
export function toggleToolbarItem(
  session: ToolbarItemSession,
  item: ChartDrawingToolbarItem,
  cursor: ChartDrawingCursor
): boolean {
  if (toolbarItemActive(item, session.armed, cursor)) {
    if (item.kind !== "cursor") {
      session.disarm();
    }
    return false;
  }
  chooseToolbarItem(session, item);
  return true;
}

/** The preferences after a fly-out star is set to `active` (starring twice keeps one star). */
export function withFavorite(
  preferences: DrawingToolPreferences,
  item: ChartDrawingToolbarItem,
  active: boolean
): DrawingToolPreferences {
  return isFavoriteToolbarItem(preferences, item) === active
    ? preferences
    : toggleFavoriteToolbarItem(preferences, item);
}

/** The starred items the favourites bar shows: those listed now, in starring order. */
export function shownFavorites(
  preferences: DrawingToolPreferences,
  context: DrawingToolbarContext
): ChartDrawingToolbarItem[] {
  return preferences.favorites.filter(
    (item) => toolbarItemState(item, context).kind !== "hidden"
  );
}

/** A slot of the left toolbar column. */
export type DrawingToolbarSlot =
  | { kind: "group"; group: DrawingToolGroup }
  | { kind: "separator"; id: string }
  | { kind: "measure" }
  | { kind: "zoom" }
  | { kind: "magnets" }
  | { kind: "keep_drawing" }
  | { kind: "lock" }
  | { kind: "hide" }
  | { kind: "sync" }
  | { kind: "remove" };

/**
 * The column top to bottom as TradingView has it. Options strategies and AI
 * range are not built; Sync drawings sits after Hide options (multi-chart only).
 */
const DRAWING_TOOLBAR_LAYOUT: readonly DrawingToolbarSlot[] = [
  { kind: "group", group: "cursors" },
  { kind: "group", group: "trend" },
  { kind: "group", group: "gann_fibonacci" },
  { kind: "group", group: "patterns" },
  { kind: "group", group: "forecasting" },
  { kind: "group", group: "shapes" },
  { kind: "group", group: "annotations" },
  { kind: "group", group: "icons" },
  { kind: "separator", id: "separator-tools" },
  { kind: "measure" },
  { kind: "zoom" },
  { kind: "separator", id: "separator-utilities" },
  { kind: "magnets" },
  { kind: "keep_drawing" },
  { kind: "lock" },
  { kind: "hide" },
  { kind: "sync" },
  { kind: "separator", id: "separator-remove" },
  { kind: "remove" },
];

/** What the column needs to know besides the registered overlays. */
export type DrawingToolbarSlotsContext = DrawingToolbarContext & {
  /** The chart's layout (`layoutId`) holds another chart: Sync drawings is shown. */
  syncAvailable: boolean;
};

function slotShown(
  slot: DrawingToolbarSlot,
  context: DrawingToolbarSlotsContext
): boolean {
  switch (slot.kind) {
    case "group":
      return drawingGroupAvailable(slot.group, context);
    case "measure":
    case "zoom":
      return toolbarItemState({ kind: slot.kind }, context).kind !== "hidden";
    case "sync":
      return context.syncAvailable;
    case "separator":
    case "magnets":
    case "keep_drawing":
    case "lock":
    case "hide":
    case "remove":
      return true;
  }
}

/**
 * The slots of the column: groups with nothing listed, measure and zoom without their
 * overlay, and Sync drawings outside a layout are left out; a separator stays only between
 * two shown slots.
 */
export function drawingToolbarSlots(
  context: DrawingToolbarSlotsContext
): DrawingToolbarSlot[] {
  const slots: DrawingToolbarSlot[] = [];
  for (const slot of DRAWING_TOOLBAR_LAYOUT) {
    if (!slotShown(slot, context)) {
      continue;
    }
    const previous = slots[slots.length - 1];
    if (
      slot.kind === "separator" &&
      (previous === undefined || previous.kind === "separator")
    ) {
      continue;
    }
    slots.push(slot);
  }
  while (slots[slots.length - 1]?.kind === "separator") {
    slots.pop();
  }
  return slots;
}

/** Whether the Lock options `option` is on (Lock all: drawings and indicators locked). */
export function lockOptionOn(
  drawings: ChartSettingsDrawings,
  option: DrawingLockOption
): boolean {
  switch (option) {
    case "drawings":
      return drawings.lockDrawings;
    case "indicators":
      return drawings.lockIndicators;
    case "all":
      return drawings.lockDrawings && drawings.lockIndicators;
  }
}

/** Whether the Hide options `option` is on (Hide all: all three layers hidden). */
export function hideOptionOn(
  drawings: ChartSettingsDrawings,
  option: DrawingHideOption
): boolean {
  switch (option) {
    case "drawings":
      return !drawings.visible;
    case "indicators":
      return !drawings.indicatorsVisible;
    case "trading":
      return !drawings.tradingVisible;
    case "all":
      return (
        !drawings.visible &&
        !drawings.indicatorsVisible &&
        !drawings.tradingVisible
      );
  }
}

/**
 * Whether a Sync drawings row shows checked: it is the choice for new drawings and every
 * selected drawing is synced that way. A selection synced otherwise leaves the rows unchecked,
 * so choosing the current choice applies it to the selection.
 */
export function syncChoiceChecked(
  choice: DrawingSyncChoice,
  newDrawingSync: DrawingSyncChoice,
  selected: readonly DrawingSyncChoice[]
): boolean {
  return choice === newDrawingSync && selected.every((sync) => sync === choice);
}

/**
 * The hint chip of the armed tool, worded for the input in use (`input`); `null` when it
 * shows none.
 */
export function drawingHintText(
  armed: DrawingArm | null,
  input: PointerInput
): string | null {
  if (armed === null) {
    return null;
  }
  switch (armed.kind) {
    case "measure":
      return input === "touch" ? MEASURE_TOUCH_HINT : MEASURE_HINT;
    case "forecast":
      return input === "touch" ? FORECAST_TOUCH_HINT : FORECAST_HINT;
    case "drawing":
    case "glyph":
    case "eraser":
    case "zoom":
      return null;
  }
}
