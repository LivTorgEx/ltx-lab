import { useEffect } from "react";
import type { Chart } from "klinecharts";

import { useChart } from "../../context/chart";

/**
 * Esc during a drag on the chart in `ChartContext`: `discard` ends the drag without its action
 * and returns whether there was one. A discarded drag handles the key (`preventDefault`), so
 * none of Esc's other meanings (deselect a drawing, cancel the replay's start pick, close a
 * menu) runs with it; without a drag the key goes on as before. The listener is in the capture
 * phase of `window`, ahead of the chart's and the kit's Esc handlers, and it has no focus
 * check: the press on the chart owns the key wherever focus is.
 */
export function useEscapeDiscardsDrag(
  discard: (chart: Chart) => boolean
): void {
  const chart = useChart();

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const listener = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing
      ) {
        return;
      }
      if (discard(chart)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", listener, { capture: true });
    return () =>
      window.removeEventListener("keydown", listener, { capture: true });
  }, [chart, discard]);
}
