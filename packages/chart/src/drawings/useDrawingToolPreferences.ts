import { useEffect, useId, useState, useSyncExternalStore } from "react";

import type { ChartLibraryUpdatedDetail } from "../types/chartEvents";
import {
  sharedDrawingStorageArea,
  type DrawingStorageErrorHandler,
} from "./browserDrawingStorage";
import {
  DRAWING_TOOL_PREFERENCES_KEY,
  defaultDrawingToolPreferences,
  loadDrawingToolPreferences,
  sameToolbarItem,
  saveDrawingToolPreferences,
  toolbarItemGroup,
  withLastUsedToolbarItem,
  type DrawingToolPreferences,
} from "./toolPreferences";
import type { ChartDrawingToolbarItem } from "./types";

/** The tool preferences a chart shows, and how it changes them. */
export type DrawingToolPreferencesState = {
  preferences: DrawingToolPreferences;
  /**
   * Applies `change` to the stored preferences (read again first, so the changes of other
   * charts stay) and saves them; `false` when the write failed (reported to `onError`).
   */
  update: (
    change: (preferences: DrawingToolPreferences) => DrawingToolPreferences
  ) => boolean;
  /** `item` was chosen: its group button keeps it (saved only when that changes). */
  remember: (item: ChartDrawingToolbarItem) => void;
};

type DrawingToolPreferencesStore = {
  get: () => DrawingToolPreferences;
  subscribe: (listener: () => void) => () => void;
  update: DrawingToolPreferencesState["update"];
  /** Where failed reads and writes go from now on. */
  setOnError: (onError: DrawingStorageErrorHandler | undefined) => void;
};

const DEFAULT_PREFERENCES: DrawingToolPreferences =
  defaultDrawingToolPreferences();

const defaultPreferences = () => DEFAULT_PREFERENCES;

/**
 * The preferences of one reader in the page's browser storage: loaded when the first listener
 * subscribes, reloaded when another reader or tab saves them.
 */
function drawingToolPreferencesStore(
  sourceId: string
): DrawingToolPreferencesStore {
  let preferences = DEFAULT_PREFERENCES;
  let onError: DrawingStorageErrorHandler | undefined;
  const report: DrawingStorageErrorHandler = (error) => onError?.(error);
  const listeners = new Set<() => void>();
  const emit = () => {
    listeners.forEach((listener) => listener());
  };
  const reload = () => {
    preferences = loadDrawingToolPreferences(sharedDrawingStorageArea(), {
      onError: report,
    });
    emit();
  };
  const onUpdated = (event: CustomEvent<ChartLibraryUpdatedDetail>) => {
    if (event.detail.sourceId !== sourceId) {
      reload();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DRAWING_TOOL_PREFERENCES_KEY) {
      reload();
    }
  };
  return {
    get: () => preferences,
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener(
          "ltx-chart:drawing-tool-preferences-updated",
          onUpdated
        );
        window.addEventListener("storage", onStorage);
        reload();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener(
            "ltx-chart:drawing-tool-preferences-updated",
            onUpdated
          );
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    update: (change) => {
      const area = sharedDrawingStorageArea();
      const next = change(
        loadDrawingToolPreferences(area, { onError: report })
      );
      if (
        !saveDrawingToolPreferences(area, next, sourceId, { onError: report })
      ) {
        return false;
      }
      preferences = next;
      emit();
      return true;
    },
    setOnError: (next) => {
      onError = next;
    },
  };
}

/**
 * The drawing tool preferences (favourites, each group's last used item, the favourites bar
 * position), as every chart shares them: saves of other charts, tabs and readers reload them.
 * The defaults on the server and until the first client render subscribes.
 */
export function useDrawingToolPreferences(
  onError?: DrawingStorageErrorHandler
): DrawingToolPreferencesState {
  // Each reader saves under its own id, so the other readers of the same chart reload too.
  const sourceId = useId();
  const [store] = useState(() => drawingToolPreferencesStore(sourceId));
  useEffect(() => {
    store.setOnError(onError);
  }, [store, onError]);
  const preferences = useSyncExternalStore(
    store.subscribe,
    store.get,
    defaultPreferences
  );
  return {
    preferences,
    update: store.update,
    remember: (item) => {
      const group = toolbarItemGroup(item);
      if (
        group !== null &&
        !sameToolbarItem(store.get().lastUsed[group], item)
      ) {
        store.update((stored) => withLastUsedToolbarItem(stored, item));
      }
    },
  };
}
