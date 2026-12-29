import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingStorageArea } from "../drawings/browserDrawingStorage";
import {
  RECENT_COMPARE_SYMBOLS_KEY,
  RECENT_COMPARE_SYMBOLS_LIMIT,
  decodeRecentCompareSymbols,
  readRecentCompareSymbols,
  rememberCompareSymbol,
  withRecentCompareSymbol,
} from "./recentCompareSymbols";

function memoryArea(options: { failRead?: boolean; failWrite?: boolean } = {}) {
  const items = new Map<string, string>();
  const area: DrawingStorageArea = {
    getItem: (key) => {
      if (options.failRead === true) {
        throw new Error("blocked");
      }
      return items.get(key) ?? null;
    },
    setItem: (key, value) => {
      if (options.failWrite === true) {
        throw new Error("quota");
      }
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
  return { area, items };
}

const keys = (count: number) =>
  Array.from({ length: count }, (_, index) => `EXCHANGE#S${index}-QUOTE#SWAP`);

test("a stored list keeps distinct non-empty keys exactly, newest first, up to the limit", () => {
  assert.deepEqual(decodeRecentCompareSymbols(null), []);
  assert.deepEqual(decodeRecentCompareSymbols("not json"), []);
  assert.deepEqual(decodeRecentCompareSymbols('{"a":1}'), []);
  assert.deepEqual(
    decodeRecentCompareSymbols(
      JSON.stringify(["Ex#A-B#Swap", "", 3, "Ex#A-B#Swap", null, "ex#a-b#swap"])
    ),
    ["Ex#A-B#Swap", "ex#a-b#swap"]
  );
  const many = keys(RECENT_COMPARE_SYMBOLS_LIMIT + 3);
  assert.deepEqual(
    decodeRecentCompareSymbols(JSON.stringify(many)),
    many.slice(0, RECENT_COMPARE_SYMBOLS_LIMIT)
  );
});

test("comparing a symbol moves it to the front and drops the oldest past the limit", () => {
  assert.deepEqual(withRecentCompareSymbol(["a", "b", "c"], "c"), [
    "c",
    "a",
    "b",
  ]);
  assert.deepEqual(withRecentCompareSymbol([], "a"), ["a"]);
  const full = keys(RECENT_COMPARE_SYMBOLS_LIMIT);
  const next = withRecentCompareSymbol(full, "new");
  assert.equal(next.length, RECENT_COMPARE_SYMBOLS_LIMIT);
  assert.equal(next[0], "new");
  assert.equal(
    next.includes(full[RECENT_COMPARE_SYMBOLS_LIMIT - 1] ?? ""),
    false
  );
});

test("the recents are shared through storage: what one dialog remembers the next one reads", () => {
  const { area, items } = memoryArea();
  assert.deepEqual(readRecentCompareSymbols(area), []);

  rememberCompareSymbol(area, "a");
  rememberCompareSymbol(area, "b");
  assert.deepEqual(rememberCompareSymbol(area, "a"), ["a", "b"]);
  assert.deepEqual(readRecentCompareSymbols(area), ["a", "b"]);
  assert.equal(items.get(RECENT_COMPARE_SYMBOLS_KEY), '["a","b"]');
});

test("a blocked storage gives no recents and a failed write keeps the compare working", () => {
  assert.deepEqual(
    readRecentCompareSymbols(memoryArea({ failRead: true }).area),
    []
  );

  const { area, items } = memoryArea({ failWrite: true });
  assert.deepEqual(rememberCompareSymbol(area, "a"), ["a"]);
  assert.equal(items.size, 0);
  assert.deepEqual(readRecentCompareSymbols(area), []);
});
