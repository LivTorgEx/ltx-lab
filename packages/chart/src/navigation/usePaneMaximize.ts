import { useEffect } from "react";
import type { Chart, Nullable, PaneState } from "klinecharts";

import { paneStates } from "../indicators/indicatorOperations";
import { paneStateChoices, paneStateToggle } from "../legend/legendValues";

type Options = {
  chart: Nullable<Chart>;
  /** The gestures are on. */
  enabled: boolean;
  /** Sets a pane's state (`IndicatorOperations.setPaneState`: one maximized pane at a time). */
  setPaneState: (paneId: string, state: PaneState) => void;
  /** Whether the double-click is on a chart object (a drawing, an order line): it keeps it. */
  isObjectHit?: (event: MouseEvent) => boolean;
};

/** The pane state a double-click sets: maximize or restore; with Ctrl, collapse or expand. */
export function paneDoubleClickState(
  current: PaneState,
  collapse: boolean
): PaneState {
  return paneStateToggle(current, collapse ? "minimize" : "maximize");
}

/**
 * Double-click a pane to maximize or restore it; Ctrl+double-click (Cmd on Apple) collapses
 * or expands it. Only where the pane offers that state (`paneStateChoices`, as its pane buttons
 * do): the only pane neither maximizes nor collapses, and the last expanded pane never collapses.
 */
export function usePaneMaximize({
  chart,
  enabled,
  setPaneState,
  isObjectHit,
}: Options): void {
  useEffect(() => {
    const root = chart?.getDom() ?? null;
    if (chart === null || root === null || !enabled) {
      return;
    }

    const onDoubleClick = (event: MouseEvent) => {
      const panes = paneStates(chart);
      if (isObjectHit?.(event) ?? false) {
        return;
      }
      const pane = panes.find(({ id }) => {
        const rect = chart.getDom(id, "main")?.getBoundingClientRect();
        return (
          rect !== undefined &&
          rect.width > 0 &&
          rect.height > 0 &&
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom
        );
      });
      if (pane === undefined) {
        return;
      }
      const collapse = event.ctrlKey || event.metaKey;
      const choices = paneStateChoices(pane.id, panes);
      if (!(collapse ? choices.collapse : choices.maximize)) {
        return;
      }
      setPaneState(pane.id, paneDoubleClickState(pane.state, collapse));
    };

    root.addEventListener("dblclick", onDoubleClick);
    return () => root.removeEventListener("dblclick", onDoubleClick);
  }, [chart, enabled, setPaneState, isObjectHit]);
}
