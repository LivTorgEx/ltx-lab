import { useEffect } from "react";
import type { Chart, Nullable } from "klinecharts";

import { redrawMainSeries } from "../indicators/mainSeries";
import {
  NO_LEGEND,
  subscribeLineLabelMoves,
  updateLegendBoxes,
  type LegendBoxes,
  type PaneBox,
} from "./legendArea";

/** The computed background colour of an element that paints none. */
const NO_BACKGROUND = "rgba(0, 0, 0, 0)";

/** Whether `element` shows text of its own, not only through its child elements. */
function hasOwnText(element: Element): boolean {
  return Array.from(element.childNodes).some(
    (node) =>
      node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""
  );
}

/** Adds the box of `element` to `boxes`, in the pixels of the pane at `origin`, unless empty. */
function addBox(element: Element, origin: DOMRect, boxes: PaneBox[]): void {
  const rect = element.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    boxes.push({
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top,
    });
  }
}

/** Whether `element` shows: a legend line its pane's bottom would cut is hidden (`useLegendFit`). */
function isShown(element: Element): boolean {
  return getComputedStyle(element).visibility === "visible";
}

/** Whether `element` paints a background (a row with Status line Background). */
function paintsBackground(element: Element): boolean {
  return getComputedStyle(element).backgroundColor !== NO_BACKGROUND;
}

/**
 * Adds the boxes of `element` and of the elements in it that cover the canvas beyond their
 * texts: one that takes the pointer (an indicator row, an item of the symbol row, the collapse
 * chevron, the pane buttons), with all it holds, and one that paints a background (each row
 * with Status line Background, in its own box: the room right of a shorter row and the gaps
 * between the rows stay free). A hidden element covers nothing, unless `whileHidden` (the pane
 * buttons, while they wait for the pointer).
 */
function addCovers(
  element: Element,
  origin: DOMRect,
  boxes: PaneBox[],
  whileHidden: boolean
): void {
  const style = getComputedStyle(element);
  const takesPointer = style.pointerEvents !== "none";
  const shown = whileHidden || style.visibility === "visible";
  if (shown && (takesPointer || paintsBackground(element))) {
    addBox(element, origin, boxes);
  }
  // What an element that takes the pointer holds takes it too, inside its box.
  if (!takesPointer || !shown) {
    Array.from(element.children).forEach((child) =>
      addCovers(child, origin, boxes, whileHidden)
    );
  }
}

/**
 * The other items of the pane's top row (`PaneTopRow`), whose first item is `legend`: the
 * pane's buttons (`PaneButtons`), beside the legend at the row's right end or under it; none
 * while they are Hidden.
 */
function paneButtonsBeside(legend: HTMLElement): Element[] {
  const row = legend.parentElement;
  return row === null
    ? []
    : Array.from(row.children).filter((item) => item !== legend);
}

/**
 * The boxes of `legend` (`LegendBoxes`), in the pixels of the pane it is laid over (its
 * positioned parent, the pane's top row, which starts at the pane's top left). The pane buttons
 * beside or under it (they take the pointer, and their box is opaque) are its `buttons` and are
 * in its covers too. They are measured while they wait for the pointer too (Visible on mouse
 * over): they show as soon as the pointer comes to a label, so the labels do not move as it
 * enters and leaves the pane. The legend lines hidden because the pane's bottom would cut them
 * (`useLegendFit`) are not boxes. The shown parts that paint a background (each row with Status
 * line Background) are its `backgrounds`, and in its covers too.
 */
function measureLegend(legend: HTMLElement): LegendBoxes {
  const pane = legend.offsetParent;
  if (pane === null) {
    return NO_LEGEND;
  }
  const origin = pane.getBoundingClientRect();
  const texts: PaneBox[] = [];
  const backgrounds: PaneBox[] = [];
  [legend, ...Array.from(legend.querySelectorAll("*"))].forEach((element) => {
    if (!isShown(element)) {
      return;
    }
    if (element instanceof SVGSVGElement || hasOwnText(element)) {
      addBox(element, origin, texts);
    }
    if (paintsBackground(element)) {
      addBox(element, origin, backgrounds);
    }
  });
  const buttons: PaneBox[] = [];
  paneButtonsBeside(legend).forEach((item) =>
    addCovers(item, origin, buttons, true)
  );
  const covers = [...texts];
  addCovers(legend, origin, covers, false);
  covers.push(...buttons);
  return { texts, covers, buttons, backgrounds };
}

/**
 * Keeps the price pane legend's boxes of `chart` (`legendArea.ts`) up to date with `legend`,
 * the price pane's `PaneLegend`, and the pane buttons beside it: measured in the next frame
 * after its texts, its rows, its background or its size change, after the buttons come, go,
 * show, hide, move under the legend or back, or change size, and the candle pane drawn again
 * when a chart label must move: for the legend's change, or for a line label stacked under the
 * legend whose neighbours moved, came or went (`subscribeLineLabelMoves`).
 */
export function useLegendArea(
  chart: Nullable<Chart>,
  legend: HTMLElement | null
): void {
  useEffect(() => {
    if (chart === null || legend === null) {
      return;
    }
    // The pane's top row: the legend, then the pane buttons.
    const row = legend.parentElement;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (updateLegendBoxes(chart, measureLegend(legend))) {
        redrawMainSeries(chart);
      }
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(measure);
      }
    };
    const resize = new ResizeObserver(schedule);
    // The row's own size changes with the pane's width and with its items' wrapping.
    const observeSizes = () => {
      resize.disconnect();
      resize.observe(legend);
      if (row !== null) {
        resize.observe(row);
      }
      paneButtonsBeside(legend).forEach((buttons) => resize.observe(buttons));
    };
    const mutations = new MutationObserver((records) => {
      // The buttons come and go with Settings → Canvas → Buttons → Pane (Hidden renders none).
      if (
        records.some(
          (record) => record.type === "childList" && record.target === row
        )
      ) {
        observeSizes();
      }
      schedule();
    });
    mutations.observe(row ?? legend, {
      subtree: true,
      childList: true,
      characterData: true,
      // Inline styles: the rows' background comes and goes with Status line Background, the
      // buttons show and hide with the pointer, and the row wraps them under the legend.
      attributes: true,
      attributeFilter: ["style"],
    });
    observeSizes();
    schedule();
    const unsubscribeLineMoves = subscribeLineLabelMoves(chart, () =>
      redrawMainSeries(chart)
    );
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resize.disconnect();
      unsubscribeLineMoves();
      // Without the legend the labels take their own places from their next draw on.
      updateLegendBoxes(chart, NO_LEGEND);
    };
  }, [chart, legend]);
}
