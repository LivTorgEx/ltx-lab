import type {
  DrawingStorageError,
  DrawingStorageOperation,
} from "../types/client/notice";
import { decodeDrawingsDocument, encodeDrawingsDocument } from "./serialize";
import type { Drawing, DrawingStorage } from "./types";

/** The storage area that keeps the drawings (`window.localStorage`). */
export type DrawingStorageArea = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** A write to the storage area by another tab (the `storage` event). */
export type DrawingStorageChange = { key: string | null };

type DrawingStorageListener = (change: DrawingStorageChange) => void;

/** Where writes of other tabs are reported (`window`). */
export type DrawingStorageEvents = {
  addEventListener(type: "storage", listener: DrawingStorageListener): void;
  removeEventListener(type: "storage", listener: DrawingStorageListener): void;
};

/** Receives the storage reads and writes that failed (`onDrawingStorageError`). */
export type DrawingStorageErrorHandler = (error: DrawingStorageError) => void;

const DRAWINGS_STORAGE_PREFIX = "ltx-chart:drawings:";

/** Storage key of a symbol's drawings; the symbol key is kept exactly as given. */
export function drawingsStorageKey(symbolKey: string): string {
  return `${DRAWINGS_STORAGE_PREFIX}${symbolKey}`;
}

/** Whether a failed storage call read or wrote. */
export type DrawingStorageAccess = "read" | "write";

/** Text of the storage errors, by operation and access. */
const DRAWING_STORAGE_MESSAGES: Readonly<
  Record<
    DrawingStorageOperation,
    Readonly<Record<DrawingStorageAccess, string>>
  >
> = {
  load: {
    read: "Drawings could not be loaded",
    write: "Drawings could not be loaded",
  },
  save: {
    read: "The drawing could not be saved",
    write: "The drawing could not be saved",
  },
  remove: {
    read: "Drawings could not be removed",
    write: "Drawings could not be removed",
  },
  templates: {
    read: "Drawing templates could not be loaded",
    write: "The drawing template could not be saved",
  },
  preferences: {
    read: "Drawing tool settings could not be loaded",
    write: "Drawing tool settings could not be saved",
  },
  image: {
    read: "The image could not be loaded",
    write: "The image could not be saved",
  },
};

/** Added to the message when the browser storage is full. */
const QUOTA_MESSAGE = "browser storage is full";

/** Whether a storage write failed because the browser storage is full. */
export function isQuotaExceeded(error: Error | null): boolean {
  return error?.name === "QuotaExceededError";
}

/** The typed error of a failed storage `operation` (`error` is what the storage threw). */
export function drawingStorageError(
  operation: DrawingStorageOperation,
  symbolKey: string | null,
  error: Error | null,
  access: DrawingStorageAccess
): DrawingStorageError {
  const quotaExceeded = isQuotaExceeded(error);
  const message = DRAWING_STORAGE_MESSAGES[operation][access];
  return {
    operation,
    symbolKey,
    message: quotaExceeded ? `${message}: ${QUOTA_MESSAGE}` : message,
    error: error === null ? null : error.message,
    quotaExceeded,
  };
}

/**
 * Drawings in browser storage: one `{schemaVersion: 2, drawings}` document per exact symbol
 * key (version 1 documents are read too and rewritten as version 2 on the next save). A read
 * or write that fails (blocked storage, full quota) goes to `onError` and changes nothing: a
 * failed read gives no drawings, a failed write keeps the stored document, and no method
 * rejects. With `events`, `subscribe` reports the writes of other tabs.
 */
export function createBrowserDrawingStorage(
  storage: DrawingStorageArea,
  events?: DrawingStorageEvents,
  onError?: DrawingStorageErrorHandler
): DrawingStorage {
  const report = (
    operation: DrawingStorageOperation,
    symbolKey: string,
    error: Error | null,
    access: DrawingStorageAccess
  ) => onError?.(drawingStorageError(operation, symbolKey, error, access));

  /** The stored drawings, or `null` (reported) when the storage cannot be read. */
  const read = (
    symbolKey: string,
    operation: DrawingStorageOperation
  ): Drawing[] | null => {
    try {
      return decodeDrawingsDocument(
        storage.getItem(drawingsStorageKey(symbolKey))
      );
    } catch (error) {
      report(
        operation,
        symbolKey,
        error instanceof Error ? error : null,
        "read"
      );
      return null;
    }
  };

  const write = (
    symbolKey: string,
    drawings: readonly Drawing[],
    operation: DrawingStorageOperation
  ) => {
    const key = drawingsStorageKey(symbolKey);
    try {
      if (drawings.length === 0) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, encodeDrawingsDocument(drawings));
      }
    } catch (error) {
      report(
        operation,
        symbolKey,
        error instanceof Error ? error : null,
        "write"
      );
    }
  };

  const drawingStorage: DrawingStorage = {
    load: async (symbolKey) => read(symbolKey, "load") ?? [],
    upsert: async (symbolKey, drawing) => {
      const drawings = read(symbolKey, "save");
      if (drawings === null) {
        return;
      }
      const index = drawings.findIndex(({ id }) => id === drawing.id);
      if (index === -1) {
        drawings.push(drawing);
      } else {
        drawings[index] = drawing;
      }
      write(symbolKey, drawings, "save");
    },
    remove: async (symbolKey, ids) => {
      const drawings = read(symbolKey, "remove");
      if (drawings === null) {
        return;
      }
      const removed = new Set(ids);
      const kept = drawings.filter(({ id }) => !removed.has(id));
      if (kept.length !== drawings.length) {
        write(symbolKey, kept, "remove");
      }
    },
  };

  if (events === undefined) {
    return drawingStorage;
  }

  return {
    ...drawingStorage,
    subscribe: (symbolKey, onChange) => {
      const key = drawingsStorageKey(symbolKey);
      // A `null` key is a cleared storage area.
      const listener = (change: DrawingStorageChange) => {
        if (change.key === key || change.key === null) {
          onChange();
        }
      };
      events.addEventListener("storage", listener);
      return () => events.removeEventListener("storage", listener);
    },
  };
}

/** Storage for the page session only, where browser storage is blocked. */
function memoryStorageArea(): DrawingStorageArea {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

let sharedArea: DrawingStorageArea | null = null;

/**
 * The storage area every browser drawing storage of the page uses: `window.localStorage`,
 * or storage for the page session where it is blocked. Call it in effects and handlers, never
 * during render (no window on the server).
 */
export function sharedDrawingStorageArea(): DrawingStorageArea {
  if (sharedArea === null) {
    try {
      sharedArea = window.localStorage;
    } catch {
      // Reading `localStorage` throws where storage is blocked.
      sharedArea = memoryStorageArea();
    }
  }
  return sharedArea;
}
