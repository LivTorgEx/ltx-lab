import type { Chart, PaneState } from "klinecharts";

import {
  CANDLE_PANE_ID,
  paneSequence,
} from "../indicators/indicatorOperations";

/** What the pane stretch uses of a chart (a klinecharts `Chart` is one). */
export type PaneStretchChart = Pick<
  Chart,
  "getPaneOptions" | "getSize" | "setPaneOptions"
>;

/**
 * The stretch factors panes start with (unverified): the price pane 2, every other pane 1. The
 * panes share the chart's height in these proportions, as TradingView's panes do, so a new pane
 * takes its part from every pane and the price pane stays the largest.
 */
export const PANE_STRETCH: Readonly<{ price: number; other: number }> = {
  price: 2,
  other: 1,
};

/**
 * The least height of every pane (the chart's `layout.pane.minHeight`; klinecharts' default is
 * 30 px): the pane buttons (`legend/PaneButtons.tsx`, a compact floating kit toolbar of `xs`
 * buttons, 38 px tall, 4 px under the pane's top) with 4 px under them. klinecharts gives a
 * collapsed (minimized) pane its `minHeight`, so the collapsed pane's legend row and its buttons
 * beside it stay inside it, and no separator drag makes a pane shorter than its buttons. The
 * buttons go under a legend too wide for both side by side only while the pane is tall enough
 * for them there (`legend/PaneTopRow.tsx`); a collapsed or shorter pane keeps them beside it.
 */
export const PANE_MIN_HEIGHT = 46;

/** The panes' share of the chart height: `paneStretch`. */
export type PaneStretch = {
  /**
   * Call after the chart laid its panes out (a pane added, removed, collapsed or expanded, or
   * the chart resized): every shown pane gets its share of the height again.
   */
  fit: () => void;
  /** Call on every `onPaneDrag`: the dragged heights become the panes' shares. */
  dragged: () => void;
};

type PaneView = {
  id: string;
  state: PaneState;
  minHeight: number;
  height: number;
};

/** The content panes of `chart`, top to bottom, with their state and laid-out height. */
function paneViews(chart: PaneStretchChart): PaneView[] {
  const options = chart.getPaneOptions();
  const panes = Array.isArray(options) ? options : [];
  return paneSequence(chart).flatMap((id): PaneView[] => {
    const pane = panes.find((item) => item.id === id);
    const height = chart.getSize(id)?.height;
    return pane === undefined || height === undefined
      ? []
      : [{ id, state: pane.state, minHeight: pane.minHeight, height }];
  });
}

/**
 * Gives the panes of `chart` a share of its height. klinecharts gives every pane but the price
 * pane its own `height` option (100 px by default) and the price pane what is left, so each new
 * pane takes its 100 px from the price pane alone. Here every pane keeps a stretch factor
 * (`PANE_STRETCH`, then what a separator drag leaves) and its `height` option is set to its share
 * of the height the expanded panes have. The pane klinecharts gives what is left (the price pane,
 * or the first expanded pane while the price pane is collapsed) is not set. A maximized pane has
 * the whole height: nothing is set then.
 */
export function paneStretch(chart: PaneStretchChart): PaneStretch {
  const stretch = new Map<string, number>();
  const stretchOf = (id: string) =>
    stretch.get(id) ??
    (id === CANDLE_PANE_ID ? PANE_STRETCH.price : PANE_STRETCH.other);

  /** The expanded panes and the height they share; `null` while a pane is maximized. */
  const expanded = () => {
    const panes = paneViews(chart);
    if (panes.some(({ state }) => state === "maximize")) {
      return null;
    }
    const normal = panes.filter(({ state }) => state === "normal");
    return {
      normal,
      height: normal.reduce((sum, pane) => sum + pane.height, 0),
      stretch: normal.reduce((sum, pane) => sum + stretchOf(pane.id), 0),
    };
  };

  const fit = () => {
    const panes = expanded();
    if (panes === null || panes.height <= 0 || panes.normal.length < 2) {
      return;
    }
    const rest =
      panes.normal.find(({ id }) => id === CANDLE_PANE_ID) ?? panes.normal[0];
    panes.normal.forEach((pane) => {
      if (pane === rest) {
        return;
      }
      const height = Math.max(
        pane.minHeight,
        Math.round((panes.height * stretchOf(pane.id)) / panes.stretch)
      );
      if (height !== pane.height) {
        chart.setPaneOptions({ id: pane.id, height });
      }
    });
  };

  const dragged = () => {
    const panes = expanded();
    if (panes === null || panes.height <= 0) {
      return;
    }
    panes.normal.forEach((pane) => {
      stretch.set(pane.id, (pane.height * panes.stretch) / panes.height);
    });
  };

  return { fit, dragged };
}
