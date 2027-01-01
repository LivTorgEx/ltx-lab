import { useCallback, type RefCallback } from "react";

import { useChart } from "../context/chart";
import type { ChartControlId } from "./chartCommandTypes";
import { chartControls } from "./chartControlRegistry";

/**
 * The ref of the element of the chart's control `id`: while the element is mounted, the
 * chart's command surface finds the control there (`locate`).
 */
export function useChartControlTarget(
  id: ChartControlId
): RefCallback<HTMLElement> {
  const chart = useChart();
  return useCallback(
    (element: HTMLElement | null) =>
      chart === null || element === null
        ? undefined
        : chartControls(chart).register(id, element),
    [chart, id]
  );
}
