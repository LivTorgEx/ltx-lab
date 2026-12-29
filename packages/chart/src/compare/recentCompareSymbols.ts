// The "Recent symbols" of the Compare dialog: the symbols compared last, newest first, shared
// by every chart in one browser storage entry. A failed read or write keeps the list empty or
// unchanged; the dialog works without it.

import type { DrawingStorageArea } from "../drawings/browserDrawingStorage";
import type { JsonValue } from "../types/client/json";

/** Storage key of the recent compare symbols. */
export const RECENT_COMPARE_SYMBOLS_KEY = "ltx-chart:recent-compare-symbols";

/** Most recent symbols the dialog lists (unverified: TradingView's list length is gated). */
export const RECENT_COMPARE_SYMBOLS_LIMIT = 10;

/** The stored list: distinct non-empty exact keys, newest first, at most the limit. */
export function decodeRecentCompareSymbols(text: string | null): string[] {
  if (text === null) {
    return [];
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const keys: string[] = [];
  for (const entry of parsed) {
    if (
      typeof entry === "string" &&
      entry !== "" &&
      !keys.includes(entry) &&
      keys.length < RECENT_COMPARE_SYMBOLS_LIMIT
    ) {
      keys.push(entry);
    }
  }
  return keys;
}

/** `recents` with `symbolKey` moved to the front, at most the limit. */
export function withRecentCompareSymbol(
  recents: readonly string[],
  symbolKey: string
): string[] {
  return [symbolKey, ...recents.filter((key) => key !== symbolKey)].slice(
    0,
    RECENT_COMPARE_SYMBOLS_LIMIT
  );
}

/** The recent compare symbols in `area`; none when it cannot be read. */
export function readRecentCompareSymbols(area: DrawingStorageArea): string[] {
  try {
    return decodeRecentCompareSymbols(area.getItem(RECENT_COMPARE_SYMBOLS_KEY));
  } catch {
    return [];
  }
}

/** Puts `symbolKey` first in the recent compare symbols of `area`; returns the new list. */
export function rememberCompareSymbol(
  area: DrawingStorageArea,
  symbolKey: string
): string[] {
  const next = withRecentCompareSymbol(
    readRecentCompareSymbols(area),
    symbolKey
  );
  try {
    area.setItem(RECENT_COMPARE_SYMBOLS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the list stays as it was; the compare itself is stored.
  }
  return next;
}
