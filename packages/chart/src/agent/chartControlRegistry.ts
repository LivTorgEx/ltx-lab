import type { Chart } from "klinecharts";

import type { DrawingToolGroup } from "../drawings/types";
import type { ChartControlId } from "./chartCommandTypes";

/** The left toolbar's group buttons by their group. */
const TOOLBAR_GROUP_CONTROLS: {
  readonly [Group in DrawingToolGroup]: `toolbar.${Group}`;
} = {
  cursors: "toolbar.cursors",
  trend: "toolbar.trend",
  gann_fibonacci: "toolbar.gann_fibonacci",
  patterns: "toolbar.patterns",
  forecasting: "toolbar.forecasting",
  shapes: "toolbar.shapes",
  annotations: "toolbar.annotations",
  icons: "toolbar.icons",
};

/** Every control an assistant can point at (`ChartControlId`). */
export const CHART_CONTROL_IDS: readonly ChartControlId[] = [
  "forecast.button",
  "forecast.volatility",
  "forecast.swings",
  "forecast.swing_size",
  "forecast.clear",
  ...Object.values(TOOLBAR_GROUP_CONTROLS),
];

/**
 * The mounted elements of one chart's controls. Two elements of one id (a remount that
 * overlaps) both stay, and the one mounted last answers until it is released.
 */
export type ChartControlRegistry<Target> = {
  /** Registers `target` as the control `id`; the returned function releases it, once. */
  register(id: ChartControlId, target: Target): () => void;
  element(id: ChartControlId): Target | null;
};

export function createChartControlRegistry<
  Target,
>(): ChartControlRegistry<Target> {
  const entries = new Map<ChartControlId, { target: Target }[]>();
  return {
    register: (id, target) => {
      const entry = { target };
      entries.set(id, [...(entries.get(id) ?? []), entry]);
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        const rest = (entries.get(id) ?? []).filter((item) => item !== entry);
        if (rest.length === 0) {
          entries.delete(id);
        } else {
          entries.set(id, rest);
        }
      };
    },
    element: (id) => {
      const list = entries.get(id);
      return list?.[list.length - 1]?.target ?? null;
    },
  };
}

const CHART_CONTROLS = new WeakMap<Chart, ChartControlRegistry<HTMLElement>>();

/** The controls of the mounted chart `chart`, kept as long as the chart. */
export function chartControls(chart: Chart): ChartControlRegistry<HTMLElement> {
  const existing = CHART_CONTROLS.get(chart);
  if (existing !== undefined) {
    return existing;
  }
  const created = createChartControlRegistry<HTMLElement>();
  CHART_CONTROLS.set(chart, created);
  return created;
}
