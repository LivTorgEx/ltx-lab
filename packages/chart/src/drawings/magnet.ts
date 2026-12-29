import type { Indicator } from "klinecharts";

import type { ChartSettingsDrawings } from "../types/client/chart";
import type { DrawingMagnet } from "./types";

/** A value a point can snap to, and its pixel `y` on the point's pane. */
export type SnapCandidate = { value: number; y: number };

/**
 * The value a point at `pointerY` snaps to: the nearest candidate, within `sensitivity` px for
 * the weak magnet and at any distance for the strong one; `null` with the magnet off or when
 * nothing is near enough (the point keeps the pointer's value).
 */
export function snapValue(
  pointerY: number,
  candidates: readonly SnapCandidate[],
  mode: DrawingMagnet,
  sensitivity: number
): number | null {
  if (mode === "normal") {
    return null;
  }
  let best: SnapCandidate | null = null;
  for (const candidate of candidates) {
    if (
      Number.isFinite(candidate.value) &&
      Number.isFinite(candidate.y) &&
      (best === null ||
        Math.abs(candidate.y - pointerY) < Math.abs(best.y - pointerY))
    ) {
      best = candidate;
    }
  }
  if (best === null) {
    return null;
  }
  return mode === "strong_magnet" || Math.abs(best.y - pointerY) <= sensitivity
    ? best.value
    : null;
}

/** The value of `key` in an indicator result row when it is a finite number. */
function rowNumber(row: object, key: string): number | null {
  const entry = Object.entries(row).find(([name]) => name === key);
  const value = entry === undefined ? undefined : entry[1];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The finite values of an indicator's figures at bar `index` ("Snap to indicators"). */
export function indicatorValuesAt(
  indicator: Pick<Indicator, "result" | "figures">,
  index: number
): number[] {
  const row = indicator.result[index];
  if (typeof row !== "object" || row === null) {
    return [];
  }
  return indicator.figures.flatMap(({ key }) => {
    const value = rowNumber(row, key);
    return value === null ? [] : [value];
  });
}

/**
 * The magnet in effect: the chart's magnet, turned the other way while Ctrl / Cmd is held
 * (TradingView's "Magnet temporarily: Ctrl+Move a point"): off → the chosen magnet, on → off.
 */
export function effectiveMagnet(
  mode: DrawingMagnet,
  choice: ChartSettingsDrawings["magnetChoice"],
  modHeld: boolean
): DrawingMagnet {
  return modHeld ? toggledMagnet(mode, choice) : mode;
}

/** The Magnets button: turns the magnet off, or on with the chosen magnet. */
export function toggledMagnet(
  mode: DrawingMagnet,
  choice: ChartSettingsDrawings["magnetChoice"]
): DrawingMagnet {
  return mode === "normal" ? choice : "normal";
}

/** Whether indicator values are snap candidates: "Snap to indicators" on, with a magnet on. */
export function snapsToIndicators(
  mode: DrawingMagnet,
  snapToIndicators: boolean
): boolean {
  return snapToIndicators && mode !== "normal";
}
