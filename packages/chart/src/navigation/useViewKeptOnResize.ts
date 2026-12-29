import { useEffect } from "react";
import type { Chart, Nullable } from "klinecharts";

import { resizedChartView } from "./resizedChartView";
import { subscribeViewSet } from "./viewSet";

/**
 * A chart whose last bar was in view keeps its right edge through a resize, also after a layout
 * without the width for it (`resizedChartView` has why). The restore waits a frame: klinecharts
 * lays the chart out at the new width after the resize, and a scroll before that layout is held
 * to the bounds of the narrower one. A view the app sets itself (`reportViewSet`: Reset chart
 * view, Reset time scale) counts as the user's, as a scroll or a zoom does.
 */
export function useViewKeptOnResize(chart: Nullable<Chart>): void {
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (chart === null || root === null) {
      return;
    }
    const view = resizedChartView(chart);
    let frame = 0;
    const resize = new ResizeObserver(() => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          view.restore();
        });
      }
    });
    chart.subscribeAction("onVisibleRangeChange", view.visibleRangeChanged);
    chart.subscribeAction("onScroll", view.moved);
    chart.subscribeAction("onZoom", view.moved);
    const stopViewSets = subscribeViewSet(chart, view.moved);
    resize.observe(root);
    return () => {
      resize.disconnect();
      chart.unsubscribeAction("onVisibleRangeChange", view.visibleRangeChanged);
      chart.unsubscribeAction("onScroll", view.moved);
      chart.unsubscribeAction("onZoom", view.moved);
      stopViewSets();
      cancelAnimationFrame(frame);
    };
  }, [chart]);
}
