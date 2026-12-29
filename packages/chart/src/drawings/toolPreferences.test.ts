import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingStorageError } from "../types/client/notice";
import type { DrawingStorageArea } from "./browserDrawingStorage";
import {
  DRAWING_TOOL_PREFERENCES_KEY,
  decodeDrawingToolPreferences,
  defaultDrawingToolPreferences,
  encodeDrawingToolPreferences,
  isFavoriteToolbarItem,
  loadDrawingToolPreferences,
  saveDrawingToolPreferences,
  toggleFavoriteToolbarItem,
  withLastUsedToolbarItem,
} from "./toolPreferences";
import type { ChartDrawingToolbarItem } from "./types";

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

const FIB: ChartDrawingToolbarItem = { kind: "tool", tool: "fibRetracement" };
const ROCKET: ChartDrawingToolbarItem = {
  kind: "glyph",
  tool: "emoji",
  glyph: "🚀",
};

test("preferences round-trip through storage and tell the other charts", () => {
  const { area } = memoryArea();
  const notified: Array<string | null> = [];
  let preferences = defaultDrawingToolPreferences();
  preferences = toggleFavoriteToolbarItem(preferences, FIB);
  preferences = toggleFavoriteToolbarItem(preferences, { kind: "measure" });
  preferences = withLastUsedToolbarItem(preferences, ROCKET);
  preferences = { ...preferences, favoritesBarPosition: { x: 40, y: -8 } };

  const saved = saveDrawingToolPreferences(area, preferences, "chart-1", {
    notify: (sourceId) => notified.push(sourceId),
  });

  assert.equal(saved, true);
  assert.deepEqual(notified, ["chart-1"]);
  assert.deepEqual(loadDrawingToolPreferences(area), preferences);
});

test("a group button arms its first item until another item of the group is used", () => {
  const preferences = defaultDrawingToolPreferences();
  assert.deepEqual(preferences.lastUsed.trend, {
    kind: "tool",
    tool: "trendLine",
  });
  assert.deepEqual(preferences.lastUsed.cursors, {
    kind: "cursor",
    cursor: "cross",
  });

  const used = withLastUsedToolbarItem(preferences, {
    kind: "tool",
    tool: "parallelChannel",
  });
  assert.deepEqual(used.lastUsed.trend, {
    kind: "tool",
    tool: "parallelChannel",
  });
  const erased = withLastUsedToolbarItem(used, { kind: "eraser" });
  assert.deepEqual(erased.lastUsed.cursors, { kind: "eraser" });
  // Measure and zoom are single buttons.
  assert.equal(withLastUsedToolbarItem(erased, { kind: "zoom" }), erased);
});

test("the favourite star toggles and keeps the starring order", () => {
  let preferences = defaultDrawingToolPreferences();
  preferences = toggleFavoriteToolbarItem(preferences, FIB);
  preferences = toggleFavoriteToolbarItem(preferences, ROCKET);
  assert.equal(isFavoriteToolbarItem(preferences, FIB), true);
  assert.deepEqual(preferences.favorites, [FIB, ROCKET]);

  preferences = toggleFavoriteToolbarItem(preferences, { ...FIB });
  assert.equal(isFavoriteToolbarItem(preferences, FIB), false);
  assert.deepEqual(preferences.favorites, [ROCKET]);
  assert.equal(
    isFavoriteToolbarItem(preferences, { ...ROCKET, glyph: "😀" }),
    false
  );
});

test("corrupt JSON, another version or nothing stored gives the defaults", () => {
  const defaults = defaultDrawingToolPreferences();

  assert.deepEqual(decodeDrawingToolPreferences("{corrupt"), defaults);
  assert.deepEqual(
    decodeDrawingToolPreferences(JSON.stringify({ schemaVersion: 2 })),
    defaults
  );
  assert.deepEqual(decodeDrawingToolPreferences(null), defaults);
});

test("invalid and repeated favourites are dropped; a last used item of another group is not kept", () => {
  const text = JSON.stringify({
    schemaVersion: 1,
    favorites: [
      FIB,
      { kind: "tool", tool: "longCall" },
      { kind: "tool", tool: "emoji" },
      { kind: "glyph", tool: "emoji", glyph: "" },
      { kind: "cursor", cursor: "laser" },
      FIB,
      { kind: "zoom" },
    ],
    lastUsed: {
      trend: FIB,
      shapes: { kind: "tool", tool: "ellipse" },
      icons: { kind: "tool", tool: "rectangle" },
    },
    favoritesBarPosition: { x: "1", y: 2 },
  });

  const decoded = decodeDrawingToolPreferences(text);
  const defaults = defaultDrawingToolPreferences();
  assert.deepEqual(decoded.favorites, [FIB, { kind: "zoom" }]);
  assert.deepEqual(decoded.lastUsed.trend, defaults.lastUsed.trend);
  assert.deepEqual(decoded.lastUsed.shapes, { kind: "tool", tool: "ellipse" });
  assert.deepEqual(decoded.lastUsed.icons, defaults.lastUsed.icons);
  assert.equal(decoded.favoritesBarPosition, null);
});

test("a full quota keeps the stored preferences, reports the error and tells nobody", () => {
  const { area, items } = memoryArea();
  const before = encodeDrawingToolPreferences(defaultDrawingToolPreferences());
  items.set(DRAWING_TOOL_PREFERENCES_KEY, before);
  const errors: DrawingStorageError[] = [];
  const notified: Array<string | null> = [];
  const full: DrawingStorageArea = {
    ...area,
    setItem: () => {
      const error = new Error("full");
      error.name = "QuotaExceededError";
      throw error;
    },
  };

  const saved = saveDrawingToolPreferences(
    full,
    toggleFavoriteToolbarItem(defaultDrawingToolPreferences(), FIB),
    "chart-1",
    {
      onError: (error) => errors.push(error),
      notify: (sourceId) => notified.push(sourceId),
    }
  );

  assert.equal(saved, false);
  assert.equal(items.get(DRAWING_TOOL_PREFERENCES_KEY), before);
  assert.deepEqual(notified, []);
  assert.equal(errors[0]?.operation, "preferences");
  assert.equal(errors[0]?.symbolKey, null);
  assert.equal(errors[0]?.quotaExceeded, true);
});

test("blocked storage reads as the defaults and is reported", () => {
  const errors: DrawingStorageError[] = [];
  const preferences = loadDrawingToolPreferences(
    {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    },
    { onError: (error) => errors.push(error) }
  );

  assert.deepEqual(preferences, defaultDrawingToolPreferences());
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.quotaExceeded, false);
  assert.equal(errors[0]?.error, "SecurityError");
});
