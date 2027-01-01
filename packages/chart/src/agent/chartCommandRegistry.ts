import type {
  AgentDrawingToolInfo,
  ChartCommandSurface,
} from "./chartCommandTypes";
import { DRAWING_TOOL_LIST } from "../drawings/drawingTools";

/**
 * The page's mounted charts by their settings name. A chart registers while it is mounted
 * (`KLineChartCommandSurface`); two charts of one name (a remount that overlaps) both stay,
 * and the one mounted last answers until it is released.
 */
type ChartCommandRegistryState = {
  surfaces: Map<string, ChartCommandSurface[]>;
  list: readonly ChartCommandSurface[];
  listeners: Set<() => void>;
};

const state: ChartCommandRegistryState = {
  surfaces: new Map(),
  list: [],
  listeners: new Set(),
};

function changed(): void {
  state.list = [...state.surfaces.values()].flatMap((entries) => {
    const last = entries[entries.length - 1];
    return last === undefined ? [] : [last];
  });
  state.listeners.forEach((listener) => listener());
}

/**
 * Registers a mounted chart's commands under its `chartId`; the returned function releases
 * them (on unmount) and does nothing a second time.
 */
export function registerChartCommandSurface(
  surface: ChartCommandSurface
): () => void {
  const { chartId } = surface;
  state.surfaces.set(chartId, [
    ...(state.surfaces.get(chartId) ?? []),
    surface,
  ]);
  changed();
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const rest = (state.surfaces.get(chartId) ?? []).filter(
      (entry) => entry !== surface
    );
    if (rest.length === 0) {
      state.surfaces.delete(chartId);
    } else {
      state.surfaces.set(chartId, rest);
    }
    changed();
  };
}

/**
 * The commands of the page's mounted charts. An assistant acts on the chart it names
 * (`get(chartId)`), never on the one that has the focus. `list()` keeps its array until a
 * chart registers or is released, so it can be read with `useSyncExternalStore`.
 */
export const chartCommandRegistry: {
  get(chartId: string): ChartCommandSurface | null;
  list(): readonly ChartCommandSurface[];
  subscribe(listener: () => void): () => void;
} = {
  get: (chartId) => {
    const entries = state.surfaces.get(chartId);
    return entries?.[entries.length - 1] ?? null;
  },
  list: () => state.list,
  subscribe: (listener) => {
    state.listeners.add(listener);
    return () => {
      state.listeners.delete(listener);
    };
  },
};

/**
 * Every saved drawing tool of the left toolbar with the point counts it takes (an open tool:
 * two or more), in fly-out order.
 */
export const AGENT_DRAWING_TOOLS: readonly AgentDrawingToolInfo[] =
  DRAWING_TOOL_LIST.map(({ tool, label, points }) =>
    points.kind === "fixed"
      ? { tool, label, minPoints: points.count, maxPoints: points.count }
      : { tool, label, minPoints: points.min, maxPoints: null }
  );
