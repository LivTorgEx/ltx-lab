import { useEffect } from "react";
import type { Chart, Nullable } from "klinecharts";

import { paneSequence } from "../indicators/indicatorOperations";
import { scrollByWheel } from "./timeScaleActions";

/** Whether `target` is on a price axis of `chart` (its wheel belongs to the price scale). */
function onPriceAxis(
  chart: Pick<Chart, "getDom" | "getPaneOptions">,
  target: EventTarget | null
): boolean {
  return (
    target instanceof Node &&
    paneSequence(chart).some(
      (paneId) => chart.getDom(paneId, "yAxis")?.contains(target) ?? false
    )
  );
}

type Options = {
  chart: Nullable<Chart>;
  /** The wheel gestures are on. */
  enabled: boolean;
};

/**
 * Shift+Scroll moves the chart left or right (wheel down: later bars), as TradingView, whether
 * the browser sends the Shift+wheel vertical or turned horizontal. The plain wheel and
 * Ctrl+Scroll keep klinecharts' own zoom at the cursor, and the price axes keep their own wheel.
 */
export function useWheelModifiers({ chart, enabled }: Options): void {
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (chart === null || root === null || !enabled) {
      return;
    }

    const onWheel = (event: WheelEvent) => {
      if (
        !event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        onPriceAxis(chart, event.target)
      ) {
        return;
      }
      // Ahead of klinecharts' own wheel handler (a zoom, or a scroll by the unconverted
      // horizontal delta) on the same element.
      event.preventDefault();
      event.stopImmediatePropagation();
      scrollByWheel(chart, event);
    };

    root.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      root.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [chart, enabled]);
}
