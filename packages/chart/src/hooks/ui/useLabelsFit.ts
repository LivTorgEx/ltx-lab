import { useCallback, useState } from "react";
import type { ToolbarScrollMetrics } from "@livtorgex/ui-kit";

/** The widths of a row that scrolls sideways: what its items need and the room it has. */
export type RowWidths = { scrollWidth: number; clientWidth: number };

/**
 * The width a row needed with its labels while it shows icons only; `null` while the labels
 * show. A row that overflows with its labels keeps that width and hides them; it shows them
 * again once it is at least that wide, so a row that fits only without its labels does not
 * switch back and forth.
 */
export function nextLabelsWidth(
  labelsWidth: number | null,
  row: RowWidths
): number | null {
  if (labelsWidth === null) {
    return row.scrollWidth > row.clientWidth ? row.scrollWidth : null;
  }
  return row.clientWidth >= labelsWidth ? null : labelsWidth;
}

/** Whether the toolbar's labels fit, and the handler that receives the toolbar's lengths. */
export type LabelsFit = {
  labelsFit: boolean;
  /** The kit `Toolbar` `onScrollMetrics` of the toolbar (with `scroll`). */
  onToolbarMetrics: (metrics: ToolbarScrollMetrics) => void;
};

/**
 * Whether a toolbar has room for its buttons' labels (TradingView's top toolbar shows icons
 * only when it is narrow), from the lengths its kit `Toolbar` (with `scroll`) measures: the
 * items' length (`content`) against the bar's room without its scroll arrows (`frame`). The
 * toolbar measures before paint when the bar or its line of items changes size, and on a
 * scroll; not on every render.
 */
export function useLabelsFit(): LabelsFit {
  const [labelsWidth, setLabelsWidth] = useState<number | null>(null);
  const onToolbarMetrics = useCallback((metrics: ToolbarScrollMetrics) => {
    setLabelsWidth((previous) =>
      nextLabelsWidth(previous, {
        scrollWidth: metrics.content,
        clientWidth: metrics.frame,
      })
    );
  }, []);
  return { labelsFit: labelsWidth === null, onToolbarMetrics };
}
