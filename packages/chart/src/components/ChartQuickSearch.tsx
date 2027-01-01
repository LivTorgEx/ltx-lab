import { useState } from "react";

import {
  readChartQuickSearchOpened,
  useChartQuickSearchCommands,
  type ChartQuickSearchInput,
} from "../agent/useChartQuickSearchCommands";
import { useChart } from "../context/chart";
import { QuickSearchDialog } from "./QuickSearchDialog";

type Props = ChartQuickSearchInput & {
  /** Quick search closes (`false`): the header unmounts it. */
  onOpenChange: (open: boolean) => void;
};

/**
 * Quick search of a chart (main menu, Ctrl+K), as TradingView's: the rows of the chart's menus
 * from the menus' own builders (`useChartQuickSearchCommands`), so on touch too every menu
 * action is reachable: the main menu, the chart menu (Add alert, Copy price and the cursor
 * line lock at the crosshair or the last bar), Go to, the price-axis and time-axis menus, the
 * Display menu, the intervals, the chart types, the left toolbar's tools and options, and the
 * snapshot menu. Mount it while Quick search is open: what the menus read when they open (the
 * crosshair, the price axis' ratio, the time zones) is read when it mounts.
 */
export function ChartQuickSearch({ onOpenChange, ...input }: Props) {
  const chart = useChart();
  // What the menus read when they open, read once when Quick search opens.
  const [opened] = useState(() =>
    readChartQuickSearchOpened(chart, input.crosshairPrice, input.crosshairTime)
  );
  const commands = useChartQuickSearchCommands(input, opened.priceAxis);

  return (
    <QuickSearchDialog
      open
      onOpenChange={onOpenChange}
      commands={commands(opened)}
    />
  );
}
