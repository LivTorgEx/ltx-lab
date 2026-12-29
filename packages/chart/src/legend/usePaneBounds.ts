import { useEffect, useState } from "react";
import type { Chart, Nullable } from "klinecharts";

import { useChartSettings } from "../context/chartSettings";
import { paneSequence } from "../indicators/indicatorOperations";

/** The drawing area of one pane (beside its price axis), relative to the legend's root. */
export type PaneBounds = {
  paneId: string;
  top: number;
  left: number;
  width: number;
  height: number;
};

const NO_PANES: PaneBounds[] = [];

function sameBounds(
  previous: readonly PaneBounds[],
  next: readonly PaneBounds[]
): boolean {
  return (
    previous.length === next.length &&
    previous.every((pane, index) => {
      const other = next[index];
      return (
        other !== undefined &&
        pane.paneId === other.paneId &&
        pane.top === other.top &&
        pane.left === other.left &&
        pane.width === other.width &&
        pane.height === other.height
      );
    })
  );
}

/**
 * The shown panes of `chart`, top to bottom, measured against `root` (the legend layer over
 * the chart). A maximized chart hides the other panes (height 0): they are left out. The
 * panes are measured again when one is added, removed, moved, resized or dragged, and when
 * the price scale moves to the other side.
 */
export function usePaneBounds(
  chart: Nullable<Chart>,
  root: HTMLElement | null
): PaneBounds[] {
  const [bounds, setBounds] = useState<PaneBounds[]>([]);
  // Move scale puts every pane's drawing area on the other side of its price axis at the same
  // size, so neither observer below sees it: a new position measures the panes again. The
  // chart lays the axes out in a microtask (`useChartDisplay` applies the position), before
  // the measuring frame.
  const scalePosition = useChartSettings().scale.position;

  useEffect(() => {
    if (chart === null || root === null) {
      return;
    }
    const chartRoot = chart.getDom();
    let frame = 0;

    const measure = () => {
      frame = 0;
      const origin = root.getBoundingClientRect();
      const next = paneSequence(chart).flatMap((paneId): PaneBounds[] => {
        const main = chart.getDom(paneId, "main");
        if (main === null) {
          return [];
        }
        const rect = main.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return [];
        }
        return [
          {
            paneId,
            top: rect.top - origin.top,
            left: rect.left - origin.left,
            width: rect.width,
            height: rect.height,
          },
        ];
      });
      setBounds((previous) => (sameBounds(previous, next) ? previous : next));
    };

    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(measure);
      }
    };

    const resize = new ResizeObserver(schedule);
    // klinecharts moves every widget on each redraw, so only sizes and pane lists are watched.
    const observe = () => {
      resize.disconnect();
      resize.observe(root);
      paneSequence(chart).forEach((paneId) => {
        const main = chart.getDom(paneId, "main");
        if (main !== null) {
          resize.observe(main);
        }
      });
    };
    const panes = new MutationObserver(() => {
      observe();
      schedule();
    });
    if (chartRoot !== null) {
      panes.observe(chartRoot, { childList: true });
    }
    observe();
    schedule();
    chart.subscribeAction("onPaneDrag", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      panes.disconnect();
      chart.unsubscribeAction("onPaneDrag", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [chart, root, scalePosition]);

  return chart === null || root === null ? NO_PANES : bounds;
}
