import type { QuickSearchCommand } from "../components/QuickSearchDialog";

/** Builds Quick search's rows as the chart offers them now. */
export type ChartQuickSearchRows = () => readonly QuickSearchCommand[];

/**
 * Where a chart's top toolbar publishes the builder of its Quick search rows, so the chart's
 * command surface lists and runs the same rows (`KLineChartQuickSearchCommands`).
 */
export type ChartQuickSearchSlot = {
  /** Publishes the latest builder; the returned function takes it back. */
  publish: (rows: ChartQuickSearchRows) => () => void;
  /** The rows now; none while no toolbar publishes them. */
  rows: () => readonly QuickSearchCommand[];
};

const NO_ROWS: readonly QuickSearchCommand[] = [];

export function createChartQuickSearchSlot(): ChartQuickSearchSlot {
  let published: ChartQuickSearchRows | null = null;
  return {
    publish: (rows) => {
      published = rows;
      return () => {
        if (published === rows) {
          published = null;
        }
      };
    },
    rows: () => published?.() ?? NO_ROWS,
  };
}
