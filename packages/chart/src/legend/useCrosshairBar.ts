import { useEffect, useState } from "react";
import type { ActionCallback, Chart, Nullable } from "klinecharts";

/**
 * The bar under the crosshair (`index`, `null` without a crosshair: the legend shows the last
 * bar), the pane under the pointer, and a counter that changes whenever the bars change.
 */
export type CrosshairBar = {
  /**
   * The crosshair's data index, not clamped to the bars: right of the last bar it is an empty
   * slot. Forecast candles are bars of the data, so the crosshair over them is inside the bars.
   * Each row clamps it to its own values (`legendBarIndex`).
   */
  index: number | null;
  paneId: string | null;
  revision: number;
};

const NO_CROSSHAIR: CrosshairBar = { index: null, paneId: null, revision: 0 };

/**
 * Follows the crosshair of `chart` for the legend. Leaving the chart clears it, unless the
 * pointer moves onto `legendRoot` (the legend's rows and buttons over the chart). Updates are
 * applied once per animation frame, after klinecharts has recalculated its indicators.
 */
export function useCrosshairBar(
  chart: Nullable<Chart>,
  legendRoot: HTMLElement | null
): CrosshairBar {
  const [state, setState] = useState<CrosshairBar>(NO_CROSSHAIR);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const chartRoot = chart.getDom();
    let frame = 0;
    let pointer: Pick<CrosshairBar, "index" | "paneId"> | null = null;
    let barsChanged = false;

    const flush = () => {
      frame = 0;
      const next = pointer;
      const bumped = barsChanged;
      pointer = null;
      barsChanged = false;
      setState((previous) => {
        const index = next === null ? previous.index : next.index;
        const paneId = next === null ? previous.paneId : next.paneId;
        if (!bumped && index === previous.index && paneId === previous.paneId) {
          return previous;
        }
        return {
          index,
          paneId,
          revision: bumped ? previous.revision + 1 : previous.revision,
        };
      });
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(flush);
      }
    };

    // The library passes the crosshair untyped: read only its x and pane.
    const onCrosshair: ActionCallback = (crosshair) => {
      if (
        typeof crosshair !== "object" ||
        crosshair === null ||
        !("x" in crosshair) ||
        typeof crosshair.x !== "number"
      ) {
        return;
      }
      const paneId =
        "paneId" in crosshair && typeof crosshair.paneId === "string"
          ? crosshair.paneId
          : null;
      const points = chart.convertFromPixel(
        [{ x: crosshair.x }],
        paneId === null ? {} : { paneId }
      );
      const point = Array.isArray(points) ? points[0] : points;
      const dataIndex = point?.dataIndex;
      pointer = {
        index:
          typeof dataIndex === "number" && Number.isFinite(dataIndex)
            ? dataIndex
            : null,
        paneId,
      };
      schedule();
    };
    const onBars = () => {
      barsChanged = true;
      schedule();
    };
    const onLeave = (event: MouseEvent) => {
      const next = event.relatedTarget;
      if (
        next instanceof Node &&
        ((legendRoot?.contains(next) ?? false) ||
          (chartRoot?.contains(next) ?? false))
      ) {
        return;
      }
      pointer = { index: null, paneId: null };
      schedule();
    };

    chart.subscribeAction("onCrosshairChange", onCrosshair);
    chart.subscribeAction("onVisibleRangeChange", onBars);
    chartRoot?.addEventListener("mouseleave", onLeave);
    legendRoot?.addEventListener("mouseleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      chart.unsubscribeAction("onCrosshairChange", onCrosshair);
      chart.unsubscribeAction("onVisibleRangeChange", onBars);
      chartRoot?.removeEventListener("mouseleave", onLeave);
      legendRoot?.removeEventListener("mouseleave", onLeave);
    };
  }, [chart, legendRoot]);

  return chart === null ? NO_CROSSHAIR : state;
}
