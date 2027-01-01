import { useEffect } from "react";

import { useChart } from "../context/chart";
import { readPriceScaleMenuView } from "../display/PriceScaleCorner";
import type { ChartQuickSearchSlot } from "./chartQuickSearchSlot";
import {
  readChartQuickSearchOpened,
  useChartQuickSearchCommands,
  type ChartQuickSearchInput,
} from "./useChartQuickSearchCommands";

type Props = {
  slot: ChartQuickSearchSlot;
  /** What Quick search builds its rows from (the header's input of `ChartQuickSearch`). */
  input: ChartQuickSearchInput;
};

/**
 * Publishes the builder of Quick search's rows for the chart's command surface: the same rows
 * from the same input, read when they are asked for. The chart menu's rows act at the last bar
 * and its close (no crosshair), as Quick search does without a crosshair. Draws nothing; its
 * own renders leave the top toolbar out.
 */
export function KLineChartQuickSearchCommands({ slot, input }: Props) {
  const chart = useChart();
  const commands = useChartQuickSearchCommands(
    input,
    readPriceScaleMenuView(chart)
  );
  useEffect(() =>
    slot.publish(() => commands(readChartQuickSearchOpened(chart)))
  );
  return null;
}
