import { useCallback, useSyncExternalStore } from "react";

/** What a drawn compare's legend row says about its bars (none while they load or once they show). */
export type CompareLineNote = "failed" | "no_data";

/** The state of a drawn compare line that its legend row shows. */
export type CompareLineStatus = {
  note: CompareLineNote | null;
  /** Changes after each recalculation of the line, so the row reads its values again. */
  revision: number;
};

/** The statuses of a chart's drawn compares, by exact symbol key. */
export type CompareLineStatuses = ReadonlyMap<string, CompareLineStatus>;

type StatusStore = {
  statuses: CompareLineStatuses;
  listeners: Set<() => void>;
};

const NO_STATUSES: CompareLineStatuses = new Map();

/**
 * One store per chart instance. The compare lines (`CompareIndicator`) write it and the
 * legend rows (`CompareLegendRows`) read it; both find it through the chart they draw on.
 */
const stores = new WeakMap<object, StatusStore>();

function storeOf(chart: object): StatusStore {
  const known = stores.get(chart);
  if (known !== undefined) {
    return known;
  }
  const created: StatusStore = { statuses: NO_STATUSES, listeners: new Set() };
  stores.set(chart, created);
  return created;
}

function sameStatus(
  a: CompareLineStatus | undefined,
  b: CompareLineStatus | null
): boolean {
  if (a === undefined || b === null) {
    return a === undefined && b === null;
  }
  return a.note === b.note && a.revision === b.revision;
}

/** Sets (or with `null` clears) the status of the compare `symbolKey` drawn on `chart`. */
export function setCompareLineStatus(
  chart: object,
  symbolKey: string,
  status: CompareLineStatus | null
): void {
  const store = storeOf(chart);
  if (sameStatus(store.statuses.get(symbolKey), status)) {
    return;
  }
  const next = new Map(store.statuses);
  if (status === null) {
    next.delete(symbolKey);
  } else {
    next.set(symbolKey, status);
  }
  store.statuses = next;
  store.listeners.forEach((listener) => listener());
}

/** The statuses of the compares drawn on `chart` (none without a chart). */
export function compareLineStatuses(chart: object | null): CompareLineStatuses {
  return chart === null ? NO_STATUSES : storeOf(chart).statuses;
}

/** The statuses of the compares drawn on `chart`; re-renders when one changes. */
export function useCompareLineStatuses(
  chart: object | null
): CompareLineStatuses {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (chart === null) {
        return () => {};
      }
      const { listeners } = storeOf(chart);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    [chart]
  );
  const read = useCallback(() => compareLineStatuses(chart), [chart]);
  return useSyncExternalStore(subscribe, read, () => NO_STATUSES);
}
