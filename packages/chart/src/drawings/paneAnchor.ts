import { DRAWINGS_PANE_ID } from "./drawingTools";
import type { DrawingPane } from "./types";

/** An indicator on the chart and the pane it is in (klinecharts `getIndicators`). */
export type PaneIndicator = { id: string; paneId: string };

/**
 * The pane a drawing finished on (`overlay.paneId`), as it is saved: the candle pane, or the
 * pane's indicator by its id (`ChartSettingsIndicator.id`, never the klinecharts pane id, so
 * the drawing follows its indicator when panes are rebuilt or reordered). A pane without an
 * indicator saves as the candle pane.
 */
export function drawingPaneAt(
  paneId: string,
  indicators: readonly PaneIndicator[],
  candlePaneId: string = DRAWINGS_PANE_ID
): DrawingPane {
  if (paneId === candlePaneId) {
    return { kind: "candle" };
  }
  const indicator = indicators.find((entry) => entry.paneId === paneId);
  return indicator === undefined
    ? { kind: "candle" }
    : { kind: "indicator", indicatorId: indicator.id };
}

/**
 * The pane a saved drawing is drawn on now: the candle pane, or the pane its indicator is in;
 * `null` while that indicator is not on the chart (the drawing stays stored, not drawn).
 */
export function drawingPaneId(
  pane: DrawingPane,
  indicators: readonly PaneIndicator[],
  candlePaneId: string = DRAWINGS_PANE_ID
): string | null {
  switch (pane.kind) {
    case "candle":
      return candlePaneId;
    case "indicator":
      return (
        indicators.find((entry) => entry.id === pane.indicatorId)?.paneId ??
        null
      );
  }
}
