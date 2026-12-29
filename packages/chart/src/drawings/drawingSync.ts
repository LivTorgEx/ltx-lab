import type { ChartSettingsDrawings } from "../types/client/chart";
import type { DrawingSync } from "./types";

/** The chart that shows the drawings: its settings name and its multi-chart layout. */
export type DrawingSyncTarget = {
  /** `chartSettingName` of the chart. */
  chartId: string;
  /** The `layoutId` prop: the multi-chart layout the chart is in; `null` outside one. */
  layoutId: string | null;
};

/** A choice of the Sync drawings menu (`ChartSettingsDrawings.newDrawingSync`). */
export type DrawingSyncChoice = ChartSettingsDrawings["newDrawingSync"];

/** The Sync drawings menu in TradingView's order (TradingView docs; labels partly unverified). */
export const DRAWING_SYNC_CHOICES: readonly DrawingSyncChoice[] = [
  "chart",
  "layout",
  "global",
];

export const DRAWING_SYNC_LABELS: Readonly<Record<DrawingSyncChoice, string>> =
  {
    chart: "Not synced",
    layout: "Sync in layout",
    global: "Sync globally",
  };

/**
 * Whether the chart `target` draws a drawing synced as `sync`: every chart of the symbol
 * draws a global drawing; a layout drawing shows on the charts of its layout; a chart drawing
 * only on its own chart.
 */
export function drawingShownOn(
  sync: DrawingSync,
  target: DrawingSyncTarget
): boolean {
  switch (sync.kind) {
    case "global":
      return true;
    case "layout":
      return target.layoutId === sync.layoutId;
    case "chart":
      return target.chartId === sync.chartId;
  }
}

/**
 * The sync of a drawing made on `target` with the choice `choice`. Outside a multi-chart
 * layout (no `layoutId`) the Sync menu never shows, so every new drawing syncs globally
 * (today's behaviour). A chart alone in its layout keeps the layout's choice.
 */
export function drawingSyncFor(
  choice: DrawingSyncChoice,
  target: DrawingSyncTarget
): DrawingSync {
  if (target.layoutId === null) {
    return { kind: "global" };
  }
  switch (choice) {
    case "global":
      return { kind: "global" };
    case "layout":
      return { kind: "layout", layoutId: target.layoutId };
    case "chart":
      return { kind: "chart", chartId: target.chartId };
  }
}

/** The menu choice that matches a drawing's sync. */
export function drawingSyncChoice(sync: DrawingSync): DrawingSyncChoice {
  switch (sync.kind) {
    case "global":
      return "global";
    case "layout":
      return "layout";
    case "chart":
      return "chart";
  }
}

/**
 * The charts mounted in each multi-chart layout (`layoutId`). A layout that holds one chart
 * (the trade page before "Add chart") is a single-chart page: Sync drawings shows from the
 * second chart on.
 */
export type DrawingSyncLayouts = {
  /** Adds the chart `chartKey` to the layout `layoutId`; returns the function that removes it. */
  join: (layoutId: string, chartKey: string) => () => void;
  /** The number of charts mounted in the layout `layoutId`. */
  chartCount: (layoutId: string) => number;
  /** Calls `listener` after every chart that joins or leaves; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
};

export function createDrawingSyncLayouts(): DrawingSyncLayouts {
  const layouts = new Map<string, Set<string>>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  return {
    join: (layoutId, chartKey) => {
      const charts = layouts.get(layoutId) ?? new Set<string>();
      layouts.set(layoutId, charts);
      charts.add(chartKey);
      changed();
      return () => {
        if (!charts.delete(chartKey)) {
          return;
        }
        if (charts.size === 0) {
          layouts.delete(layoutId);
        }
        changed();
      };
    },
    chartCount: (layoutId) => layouts.get(layoutId)?.size ?? 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const SHARED_DRAWING_SYNC_LAYOUTS = createDrawingSyncLayouts();

/** The layouts of every chart on the page. */
export function sharedDrawingSyncLayouts(): DrawingSyncLayouts {
  return SHARED_DRAWING_SYNC_LAYOUTS;
}

/**
 * Whether the chart shows Sync drawings: it is in a multi-chart layout that holds another
 * chart. Outside a layout (`null`), or alone in it, the chart shows no Sync button and no
 * Sync › row.
 */
export function drawingSyncAvailable(
  layoutId: string | null,
  layouts: DrawingSyncLayouts
): boolean {
  return layoutId !== null && layouts.chartCount(layoutId) > 1;
}
