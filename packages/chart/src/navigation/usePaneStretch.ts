import { useEffect } from "react";
import type { Chart, Nullable } from "klinecharts";

import { paneSequence } from "../indicators/indicatorOperations";
import { paneStretch } from "./paneStretch";

/**
 * The panes of `chart` share its height (`paneStretch`): again after a frame whenever a pane is
 * added, removed or resized (the chart resized, a pane collapsed, expanded or restored), and a
 * separator drag sets the shares the panes keep.
 */
export function usePaneStretch(chart: Nullable<Chart>): void {
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (chart === null || root === null) {
      return;
    }
    const stretch = paneStretch(chart);
    let frame = 0;

    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          stretch.fit();
        });
      }
    };

    const resize = new ResizeObserver(schedule);
    const observe = () => {
      resize.disconnect();
      paneSequence(chart).forEach((paneId) => {
        const pane = chart.getDom(paneId);
        if (pane !== null) {
          resize.observe(pane);
        }
      });
    };
    // klinecharts appends the panes again when one is added, removed or moved.
    const panes = new MutationObserver(() => {
      observe();
      schedule();
    });
    panes.observe(root, { childList: true });
    observe();
    schedule();
    chart.subscribeAction("onPaneDrag", stretch.dragged);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      panes.disconnect();
      chart.unsubscribeAction("onPaneDrag", stretch.dragged);
    };
  }, [chart]);
}
