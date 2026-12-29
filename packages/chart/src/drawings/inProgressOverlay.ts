import type { Overlay } from "klinecharts";

import type { DrawingChart } from "./types";

/** Klinecharts `currentStep` of a finished overlay. */
const FINISHED_STEP = -1;

/** Whether the overlay is still being drawn (klinecharts `currentStep !== -1`). */
export function isOverlayInProgress(
  overlay: Pick<Overlay, "currentStep">
): boolean {
  return overlay.currentStep !== FINISHED_STEP;
}

/**
 * Removes the overlay that is still being drawn, whichever tool started it (a drawing tool,
 * measure, the forecast path, replay start picking). Klinecharts keeps one overlay in
 * progress per chart and orphans it when another one starts (its `onDrawEnd` never fires),
 * so every tool calls this before it starts drawing, and Esc calls it to cancel. The
 * overlay's `onRemoved` runs. Returns whether an overlay was removed.
 */
export function removeInProgressOverlay(
  chart: Pick<DrawingChart, "getOverlays" | "removeOverlay">
): boolean {
  const inProgress = chart.getOverlays().filter(isOverlayInProgress);
  inProgress.forEach(({ id }) => chart.removeOverlay({ id }));
  return inProgress.length > 0;
}
