import { useSyncExternalStore } from "react";

import type { CopiedIndicator } from "../indicators/indicatorOperations";
import type { Drawing, DrawingPane, DrawingSync } from "./types";

/**
 * What the chart clipboard holds: drawings (Ctrl+C on selected drawings, Copy in their menu)
 * or one indicator (legend More → Copy). It is page memory, shared by every chart of the page,
 * so a copy pastes on another chart or symbol. It is not the system clipboard.
 */
export type ChartClipboardContent =
  | { kind: "drawings"; drawings: readonly Drawing[] }
  | { kind: "indicator"; indicator: CopiedIndicator };

export type ChartClipboard = {
  read: () => ChartClipboardContent | null;
  copyDrawings: (drawings: readonly Drawing[]) => void;
  copyIndicator: (indicator: CopiedIndicator) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createChartClipboard(): ChartClipboard {
  let content: ChartClipboardContent | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ChartClipboardContent) => {
    content = next;
    listeners.forEach((listener) => listener());
  };

  return {
    read: () => content,
    copyDrawings: (drawings) => {
      if (drawings.length > 0) {
        set({ kind: "drawings", drawings: [...drawings] });
      }
    },
    copyIndicator: (indicator) => set({ kind: "indicator", indicator }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The clipboard every chart of the page shares. */
export const chartClipboard: ChartClipboard = createChartClipboard();

/** The chart clipboard's content, re-rendering when it changes (Paste rows and keys). */
export function useChartClipboard(
  clipboard: ChartClipboard = chartClipboard
): ChartClipboardContent | null {
  return useSyncExternalStore(clipboard.subscribe, clipboard.read, () => null);
}

/** How pasted drawings fit the chart they are pasted on. */
export type DrawingPasteTarget = {
  createId: () => string;
  now: number;
  /** Visual order of the first pasted drawing; the others follow it, in copied order. */
  firstZIndex: number;
  /** Sync of the pasted drawings: the chart's choice for new drawings. */
  sync: DrawingSync;
  /** The pane a copied drawing goes to on this chart (its own pane, when the chart has it). */
  pane: (copied: DrawingPane) => DrawingPane;
};

/**
 * Copies of `drawings` to paste: new ids, the same times, prices and properties, on top in
 * copied order, shown, unlocked and outside any group.
 */
export function pastedDrawings(
  drawings: readonly Drawing[],
  target: DrawingPasteTarget
): Drawing[] {
  return drawings.map((drawing, index) => ({
    ...drawing,
    id: target.createId(),
    pane: target.pane(drawing.pane),
    locked: false,
    hidden: false,
    zIndex: target.firstZIndex + index,
    group: null,
    sync: target.sync,
    updatedAt: target.now,
  }));
}
