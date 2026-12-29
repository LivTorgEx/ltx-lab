import assert from "node:assert/strict";
import { test } from "node:test";

import { jsonObject, type JsonValue } from "../types/client/json";
import type { DrawingStorageError } from "../types/client/notice";
import {
  createBrowserDrawingStorage,
  drawingsStorageKey,
  type DrawingStorageArea,
  type DrawingStorageChange,
  type DrawingStorageEvents,
} from "./browserDrawingStorage";
import { newDrawing, newDrawingBase, type LegacyDrawing } from "./serialize";
import type { Drawing, DrawingTool } from "./types";

const SYMBOL = "Exchange#Base-QUOTE#swap";
const OTHER_SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";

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

function storageEvents() {
  const listeners = new Set<(change: DrawingStorageChange) => void>();
  const events: DrawingStorageEvents = {
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  const emit = (key: string | null) =>
    listeners.forEach((listener) => listener({ key }));
  return { events, emit, listeners };
}

function drawing(
  id: string,
  tool: DrawingTool,
  points: Array<{ timestamp: number; value: number }>
): Drawing {
  const made = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1 }),
    tool,
    points
  );
  assert.ok(made !== null);
  return made;
}

function line(id: string, value: number): Drawing {
  return drawing(id, "horizontalLine", [{ timestamp: 60_000, value }]);
}

function quotaError(): Error {
  const error = new Error("The quota has been exceeded.");
  error.name = "QuotaExceededError";
  return error;
}

test("drawings are kept per exact symbol key", async () => {
  const { area, items } = memoryArea();
  const storage = createBrowserDrawingStorage(area);

  await storage.upsert(SYMBOL, line("a", 1));
  await storage.upsert(OTHER_SYMBOL, line("b", 2));

  assert.deepEqual(
    [...items.keys()],
    [`ltx-chart:drawings:${SYMBOL}`, `ltx-chart:drawings:${OTHER_SYMBOL}`]
  );
  assert.equal(drawingsStorageKey(SYMBOL), `ltx-chart:drawings:${SYMBOL}`);
  assert.deepEqual(await storage.load(SYMBOL), [line("a", 1)]);
  assert.deepEqual(await storage.load(OTHER_SYMBOL), [line("b", 2)]);
});

test("upsert replaces by id; removing the last drawing removes the document", async () => {
  const { area, items } = memoryArea();
  const storage = createBrowserDrawingStorage(area);

  await storage.upsert(SYMBOL, line("a", 1));
  await storage.upsert(SYMBOL, line("b", 2));
  await storage.upsert(SYMBOL, line("a", 3));
  assert.deepEqual(await storage.load(SYMBOL), [line("a", 3), line("b", 2)]);

  await storage.remove(SYMBOL, ["a", "missing"]);
  assert.deepEqual(await storage.load(SYMBOL), [line("b", 2)]);

  await storage.remove(SYMBOL, ["b"]);
  assert.equal(items.has(drawingsStorageKey(SYMBOL)), false);
});

test("a corrupt document reads as no drawings and is replaced on the next save", async () => {
  const { area, items } = memoryArea();
  items.set(drawingsStorageKey(SYMBOL), "{corrupt");
  const storage = createBrowserDrawingStorage(area);

  assert.deepEqual(await storage.load(SYMBOL), []);
  await storage.upsert(SYMBOL, line("a", 1));
  assert.deepEqual(await storage.load(SYMBOL), [line("a", 1)]);
});

test("a version 1 document is read and saved again as version 2", async () => {
  const { area, items } = memoryArea();
  const v1: LegacyDrawing = {
    id: "old",
    tool: "verticalLine",
    locked: true,
    updatedAt: 3,
    points: [{ timestamp: 120_000, value: 5 }],
  };
  items.set(
    drawingsStorageKey(SYMBOL),
    JSON.stringify({ schemaVersion: 1, drawings: [v1] })
  );
  const storage = createBrowserDrawingStorage(area);

  const [old] = await storage.load(SYMBOL);
  assert.equal(old?.tool, "verticalLine");
  assert.equal(old?.locked, true);
  await storage.upsert(SYMBOL, line("new", 1));

  const saved: JsonValue = JSON.parse(
    items.get(drawingsStorageKey(SYMBOL)) ?? "{}"
  );
  assert.equal(jsonObject(saved)?.["schemaVersion"], 2);
  assert.deepEqual(await storage.load(SYMBOL), [old, line("new", 1)]);
});

test("a full quota keeps the previous document, reports a typed error and does not reject", async () => {
  const { area, items } = memoryArea();
  const errors: DrawingStorageError[] = [];
  const storage = createBrowserDrawingStorage(
    {
      ...area,
      setItem: (key, value) => {
        if (items.has(key)) {
          throw quotaError();
        }
        area.setItem(key, value);
      },
    },
    undefined,
    (error) => errors.push(error)
  );

  await storage.upsert(SYMBOL, line("a", 1));
  await storage.upsert(SYMBOL, line("b", 2));

  assert.deepEqual(await storage.load(SYMBOL), [line("a", 1)]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.operation, "save");
  assert.equal(errors[0]?.symbolKey, SYMBOL);
  assert.equal(errors[0]?.quotaExceeded, true);
  assert.equal(errors[0]?.error, "The quota has been exceeded.");
  assert.match(errors[0]?.message ?? "", /storage is full/);
});

test("blocked storage reads as no drawings, reports each failure and writes nothing", async () => {
  const errors: DrawingStorageError[] = [];
  let writes = 0;
  const storage = createBrowserDrawingStorage(
    {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        writes += 1;
      },
      removeItem: () => {
        writes += 1;
      },
    },
    undefined,
    (error) => errors.push(error)
  );

  assert.deepEqual(await storage.load(SYMBOL), []);
  await storage.upsert(SYMBOL, line("a", 1));
  await storage.remove(SYMBOL, ["a"]);

  assert.equal(writes, 0);
  assert.deepEqual(
    errors.map(({ operation, quotaExceeded }) => [operation, quotaExceeded]),
    [
      ["load", false],
      ["save", false],
      ["remove", false],
    ]
  );
});

test("without an error handler failures stay silent", async () => {
  const warn = console.warn;
  let warned = 0;
  console.warn = () => {
    warned += 1;
  };
  try {
    const storage = createBrowserDrawingStorage({
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    assert.deepEqual(await storage.load(SYMBOL), []);
  } finally {
    console.warn = warn;
  }
  assert.equal(warned, 0);
});

test("another tab's write of the symbol, or a cleared storage, reloads", () => {
  const { area } = memoryArea();
  const { events, emit, listeners } = storageEvents();
  const storage = createBrowserDrawingStorage(area, events);
  let changes = 0;

  const unsubscribe = storage.subscribe?.(SYMBOL, () => {
    changes += 1;
  });
  emit(drawingsStorageKey(SYMBOL));
  emit(drawingsStorageKey(OTHER_SYMBOL));
  emit("chart-settings");
  emit(null);
  assert.equal(changes, 2);

  unsubscribe?.();
  emit(drawingsStorageKey(SYMBOL));
  assert.equal(changes, 2);
  assert.equal(listeners.size, 0);
});

test("without an event target there is no cross-tab subscription", () => {
  const { area } = memoryArea();

  assert.equal(createBrowserDrawingStorage(area).subscribe, undefined);
});
