import { useHotkey, type UseHotkeyOptions } from "@livtorgex/ui-kit";

import { useChart } from "../../context/chart";
import { keyReachesChart } from "./chartKeyTarget";

/**
 * The kit's `useHotkey` for a shortcut of the chart in `ChartContext`: the key is ignored
 * while focus is in a dialog, menu or option list that does not hold the chart
 * (`keyReachesChart`), so those keep their own Delete, Esc and arrow keys. Text fields are
 * left out as in `useHotkey` (`allowInInputs`).
 */
export function useChartHotkey(
  combo: string,
  handler: (event: KeyboardEvent) => void,
  options?: UseHotkeyOptions
): void {
  const chart = useChart();
  useHotkey(
    combo,
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (keyReachesChart(target, chart?.getDom() ?? null)) {
        handler(event);
      }
    },
    options
  );
}
