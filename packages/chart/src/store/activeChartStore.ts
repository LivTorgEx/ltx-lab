import { useEffect, useSyncExternalStore, type RefObject } from "react";
import type { Chart } from "klinecharts";

/** Which chart on the page receives keyboard shortcuts: at most one at a time. */
export type ActiveChartStore = {
  getActiveChartId: () => string | null;
  subscribe: (listener: () => void) => () => void;
  /** Makes the chart active (pointer press or focus inside it). */
  activate: (chartId: string) => void;
  /** A mounted chart. It becomes active while no chart is, so a single chart needs no click. */
  register: (chartId: string) => void;
  /** An unmounted chart. When it was active, no chart is active until the next press or mount. */
  release: (chartId: string) => void;
};

export function createActiveChartStore(): ActiveChartStore {
  let activeChartId: string | null = null;
  const listeners = new Set<() => void>();

  const setActive = (chartId: string | null) => {
    if (chartId === activeChartId) {
      return;
    }
    activeChartId = chartId;
    listeners.forEach((listener) => listener());
  };

  return {
    getActiveChartId: () => activeChartId,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    activate: (chartId) => setActive(chartId),
    register: (chartId) => {
      if (activeChartId === null) {
        setActive(chartId);
      }
    },
    release: (chartId) => {
      if (activeChartId === chartId) {
        setActive(null);
      }
    },
  };
}

const activeChartStore = createActiveChartStore();

/**
 * klinecharts' own hotkeys that stay off: Shift+Left / Shift+Right scroll and Shift+= /
 * Shift+- zoom. The chart's navigation keys (`navigation/useNavigationHotkeys.ts`) replace
 * them, and Shift+Right steps a bar replay.
 */
export const EXCLUDED_LIBRARY_HOTKEYS: readonly string[] = [
  "scrollLeft",
  "scrollRight",
  "zoomIn",
  "zoomOut",
];

/** Turns the library hotkeys of `chart` on while it is the active chart, without the excluded ones. */
export function applyChartHotkeys(
  chart: Pick<Chart, "setHotkey">,
  active: boolean
): void {
  chart.setHotkey({ enabled: active, exclude: [...EXCLUDED_LIBRARY_HOTKEYS] });
}

/**
 * Tracks `chart` as a shortcut target: a pointer press or focus inside `rootRef` makes it the
 * active chart. Only the active chart keeps the library hotkeys on (`setHotkey`), without
 * `EXCLUDED_LIBRARY_HOTKEYS`; the result is the `enabled` flag for the chart's own hotkeys.
 */
export function useActiveChart(
  rootRef: RefObject<HTMLElement | null>,
  chart: Chart | null
): boolean {
  const chartId = chart?.id ?? null;
  const active = useSyncExternalStore(
    activeChartStore.subscribe,
    () => chartId !== null && activeChartStore.getActiveChartId() === chartId,
    () => false
  );

  useEffect(() => {
    if (chartId === null) {
      return;
    }
    const root = rootRef.current;
    const activate = () => activeChartStore.activate(chartId);

    activeChartStore.register(chartId);
    root?.addEventListener("pointerdown", activate, true);
    root?.addEventListener("focusin", activate);

    return () => {
      root?.removeEventListener("pointerdown", activate, true);
      root?.removeEventListener("focusin", activate);
      activeChartStore.release(chartId);
    };
  }, [rootRef, chartId]);

  useEffect(() => {
    if (chart !== null) {
      applyChartHotkeys(chart, active);
    }
  }, [chart, active]);

  return active;
}
