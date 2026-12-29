import { jsonObject, type JsonValue } from "../types/client/json";
import { notifyDrawingToolPreferencesUpdated } from "../utils/chartEvents";
import { jsonNumber } from "../utils/jsonFields";
import {
  drawingStorageError,
  type DrawingStorageArea,
  type DrawingStorageErrorHandler,
} from "./browserDrawingStorage";
import { CHART_DRAWING_CURSORS } from "./drawingSettings";
import {
  DRAWING_TOOL_DEFINITIONS,
  drawingToolNamed,
  drawingToolsOfGroup,
} from "./drawingTools";
import type { ChartDrawingToolbarItem, DrawingToolGroup } from "./types";

/** Storage key of the drawing tool preferences (shared by every chart and symbol). */
export const DRAWING_TOOL_PREFERENCES_KEY = "ltx-chart:drawing-tools";

/** Version of the stored preferences document. */
export const DRAWING_TOOL_PREFERENCES_VERSION = 1;

/** The left toolbar's favourites and the item each group button arms. */
export type DrawingToolPreferences = {
  /** Starred items, in the order they were starred (the favourites bar). */
  favorites: ChartDrawingToolbarItem[];
  /** The item each group button shows and arms. */
  lastUsed: Record<DrawingToolGroup, ChartDrawingToolbarItem>;
  /** Where the favourites bar was dragged (px in the chart); `null` = its start place. */
  favoritesBarPosition: { x: number; y: number } | null;
};

/** The emoji the Icons button starts with (unverified). */
const DEFAULT_EMOJI = "😀";

/** A group's first fly-out tool (the item its button starts with). */
function firstTool(group: DrawingToolGroup): ChartDrawingToolbarItem {
  const [first] = drawingToolsOfGroup(group);
  if (first === undefined) {
    return { kind: "cursor", cursor: "cross" };
  }
  const { tool } = first;
  return tool === "emoji" || tool === "icon"
    ? { kind: "glyph", tool, glyph: DEFAULT_EMOJI }
    : { kind: "tool", tool };
}

function defaultLastUsed(): Record<DrawingToolGroup, ChartDrawingToolbarItem> {
  return {
    cursors: { kind: "cursor", cursor: "cross" },
    trend: firstTool("trend"),
    gann_fibonacci: firstTool("gann_fibonacci"),
    patterns: firstTool("patterns"),
    forecasting: firstTool("forecasting"),
    shapes: firstTool("shapes"),
    annotations: firstTool("annotations"),
    icons: firstTool("icons"),
  };
}

/** No favourites, each group on its first item, the favourites bar at its start place. */
export function defaultDrawingToolPreferences(): DrawingToolPreferences {
  return {
    favorites: [],
    lastUsed: defaultLastUsed(),
    favoritesBarPosition: null,
  };
}

/**
 * The group whose button holds `item`; `null` for the single buttons (measure, zoom). The
 * eraser is in the Cursors fly-out; the Simulation forecast in the Forecasting one.
 */
export function toolbarItemGroup(
  item: ChartDrawingToolbarItem
): DrawingToolGroup | null {
  switch (item.kind) {
    case "cursor":
    case "eraser":
      return "cursors";
    case "tool":
      return DRAWING_TOOL_DEFINITIONS[item.tool].group;
    case "glyph":
      return "icons";
    case "forecast":
      return "forecasting";
    case "measure":
    case "zoom":
      return null;
  }
}

/** Whether two toolbar items are the same item. */
export function sameToolbarItem(
  left: ChartDrawingToolbarItem,
  right: ChartDrawingToolbarItem
): boolean {
  switch (left.kind) {
    case "cursor":
      return right.kind === "cursor" && right.cursor === left.cursor;
    case "tool":
      return right.kind === "tool" && right.tool === left.tool;
    case "glyph":
      return (
        right.kind === "glyph" &&
        right.tool === left.tool &&
        right.glyph === left.glyph
      );
    case "eraser":
    case "forecast":
    case "measure":
    case "zoom":
      return right.kind === left.kind;
  }
}

/** A stored toolbar item, or `null` when it is not a valid one. */
export function decodeToolbarItem(
  value: JsonValue | undefined
): ChartDrawingToolbarItem | null {
  const item = jsonObject(value);
  switch (item?.["kind"]) {
    case "cursor": {
      const cursor = CHART_DRAWING_CURSORS.find(
        (entry) => entry === item["cursor"]
      );
      return cursor === undefined ? null : { kind: "cursor", cursor };
    }
    case "tool": {
      const tool = drawingToolNamed(item["tool"]);
      return tool === undefined || tool === "emoji" || tool === "icon"
        ? null
        : { kind: "tool", tool };
    }
    case "glyph": {
      const tool = item["tool"];
      const glyph = item["glyph"];
      return (tool === "emoji" || tool === "icon") &&
        typeof glyph === "string" &&
        glyph !== ""
        ? { kind: "glyph", tool, glyph }
        : null;
    }
    case "eraser":
      return { kind: "eraser" };
    case "forecast":
      return { kind: "forecast" };
    case "measure":
      return { kind: "measure" };
    case "zoom":
      return { kind: "zoom" };
    default:
      return null;
  }
}

const POSITION = {
  min: -Number.MAX_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
} as const;

function decodeFavorites(
  value: JsonValue | undefined
): ChartDrawingToolbarItem[] {
  const favorites: ChartDrawingToolbarItem[] = [];
  if (!Array.isArray(value)) {
    return favorites;
  }
  for (const entry of value) {
    const item = decodeToolbarItem(entry);
    if (
      item !== null &&
      !favorites.some((favorite) => sameToolbarItem(favorite, item))
    ) {
      favorites.push(item);
    }
  }
  return favorites;
}

/** A stored last used item of `group`: valid and in that group, else the group's default. */
function lastUsedItem(
  stored: JsonValue | undefined,
  group: DrawingToolGroup,
  fallback: ChartDrawingToolbarItem
): ChartDrawingToolbarItem {
  const item = decodeToolbarItem(stored);
  return item !== null && toolbarItemGroup(item) === group ? item : fallback;
}

/**
 * The stored preferences (`{schemaVersion: 1, favorites, lastUsed, favoritesBarPosition}`).
 * Invalid and repeated favourites are dropped; a missing or invalid last used item takes its
 * group's first item; invalid JSON or another version gives the defaults.
 */
export function decodeDrawingToolPreferences(
  text: string | null
): DrawingToolPreferences {
  const defaults = defaultDrawingToolPreferences();
  if (text === null) {
    return defaults;
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return defaults;
  }
  const document = jsonObject(parsed);
  if (document?.["schemaVersion"] !== DRAWING_TOOL_PREFERENCES_VERSION) {
    return defaults;
  }
  const lastUsed = jsonObject(document["lastUsed"]);
  const d = defaults.lastUsed;
  const position = jsonObject(document["favoritesBarPosition"]);
  const x = jsonNumber(position, "x", POSITION);
  const y = jsonNumber(position, "y", POSITION);
  return {
    favorites: decodeFavorites(document["favorites"]),
    lastUsed: {
      cursors: lastUsedItem(lastUsed?.["cursors"], "cursors", d.cursors),
      trend: lastUsedItem(lastUsed?.["trend"], "trend", d.trend),
      gann_fibonacci: lastUsedItem(
        lastUsed?.["gann_fibonacci"],
        "gann_fibonacci",
        d.gann_fibonacci
      ),
      patterns: lastUsedItem(lastUsed?.["patterns"], "patterns", d.patterns),
      forecasting: lastUsedItem(
        lastUsed?.["forecasting"],
        "forecasting",
        d.forecasting
      ),
      shapes: lastUsedItem(lastUsed?.["shapes"], "shapes", d.shapes),
      annotations: lastUsedItem(
        lastUsed?.["annotations"],
        "annotations",
        d.annotations
      ),
      icons: lastUsedItem(lastUsed?.["icons"], "icons", d.icons),
    },
    favoritesBarPosition: x === null || y === null ? null : { x, y },
  };
}

export function encodeDrawingToolPreferences(
  preferences: DrawingToolPreferences
): string {
  return JSON.stringify({
    schemaVersion: DRAWING_TOOL_PREFERENCES_VERSION,
    ...preferences,
  });
}

/** Whether `item` is starred. */
export function isFavoriteToolbarItem(
  preferences: DrawingToolPreferences,
  item: ChartDrawingToolbarItem
): boolean {
  return preferences.favorites.some((favorite) =>
    sameToolbarItem(favorite, item)
  );
}

/** Stars `item` (added at the end of the favourites bar), or removes its star. */
export function toggleFavoriteToolbarItem(
  preferences: DrawingToolPreferences,
  item: ChartDrawingToolbarItem
): DrawingToolPreferences {
  return {
    ...preferences,
    favorites: isFavoriteToolbarItem(preferences, item)
      ? preferences.favorites.filter(
          (favorite) => !sameToolbarItem(favorite, item)
        )
      : [...preferences.favorites, item],
  };
}

/** `item` becomes its group button's item; items without a group change nothing. */
export function withLastUsedToolbarItem(
  preferences: DrawingToolPreferences,
  item: ChartDrawingToolbarItem
): DrawingToolPreferences {
  const group = toolbarItemGroup(item);
  return group === null
    ? preferences
    : { ...preferences, lastUsed: { ...preferences.lastUsed, [group]: item } };
}

/** Where the tool preferences are kept, and who hears that they changed. */
export type DrawingToolPreferencesOptions = {
  /** Receives the reads and writes that failed (`onDrawingStorageError`). */
  onError?: DrawingStorageErrorHandler;
  /** Tells the other charts to reload; default: the window event of `utils/chartEvents.ts`. */
  notify?: (sourceId: string | null) => void;
};

/**
 * The stored preferences; the defaults when the storage cannot be read (reported to
 * `onError`).
 */
export function loadDrawingToolPreferences(
  area: DrawingStorageArea,
  { onError }: DrawingToolPreferencesOptions = {}
): DrawingToolPreferences {
  try {
    return decodeDrawingToolPreferences(
      area.getItem(DRAWING_TOOL_PREFERENCES_KEY)
    );
  } catch (error) {
    onError?.(
      drawingStorageError(
        "preferences",
        null,
        error instanceof Error ? error : null,
        "read"
      )
    );
    return defaultDrawingToolPreferences();
  }
}

/**
 * Saves the preferences and tells the other charts (`sourceId` is the saving chart). A failed
 * write (blocked storage, full quota) goes to `onError`, keeps the stored preferences and
 * tells nobody; the result says whether it was saved.
 */
export function saveDrawingToolPreferences(
  area: DrawingStorageArea,
  preferences: DrawingToolPreferences,
  sourceId: string | null,
  {
    onError,
    notify = notifyDrawingToolPreferencesUpdated,
  }: DrawingToolPreferencesOptions = {}
): boolean {
  try {
    area.setItem(
      DRAWING_TOOL_PREFERENCES_KEY,
      encodeDrawingToolPreferences(preferences)
    );
  } catch (error) {
    onError?.(
      drawingStorageError(
        "preferences",
        null,
        error instanceof Error ? error : null,
        "write"
      )
    );
    return false;
  }
  notify(sourceId);
  return true;
}
