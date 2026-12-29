import { useLayoutEffect } from "react";

import { partsCutBy, type LegendLayout } from "./legendFit";

/**
 * Whether `element` lays out its child elements in lines: a column or a wrapping row of flex
 * items, with no text of its own beside them. Any other element shows as one piece.
 */
function laysOutLines(element: Element): boolean {
  const style = getComputedStyle(element);
  const flex = style.display === "flex" || style.display === "inline-flex";
  return (
    flex &&
    (style.flexDirection.startsWith("column") || style.flexWrap !== "nowrap") &&
    Array.from(element.childNodes).every(
      (node) =>
        node.nodeType !== Node.TEXT_NODE ||
        (node.textContent ?? "").trim() === ""
    )
  );
}

/** The page's layout of the legend's parts, in viewport pixels. */
const PAGE_LAYOUT: LegendLayout<Element> = {
  box: (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0
      ? { top: rect.top, bottom: rect.bottom }
      : null;
  },
  parts: (element) =>
    laysOutLines(element) ? Array.from(element.children) : [],
};

/** Hides `element` in its place (it keeps its room, so the legend's layout does not change). */
function setHidden(element: Element, hidden: boolean): void {
  if (element instanceof HTMLElement || element instanceof SVGElement) {
    element.style.visibility = hidden ? "hidden" : "";
  }
}

/**
 * Hides the parts of the legend in the pane's top row `row` (`PaneTopRow`, its first element is
 * the legend) that the bottom of its pane, `paneHeight` below the row's top, would cut
 * (`partsCutBy`): in a short pane, such as a collapsed one, the legend shows only its whole
 * lines. Hidden parts keep their room (`visibility: hidden`), so hiding them changes neither
 * the legend's size nor its wrapping. Fitted before the row is first painted at a new height,
 * and again in the next frame after the row, the legend or the pane buttons change size or
 * content.
 */
export function useLegendFit(
  row: HTMLElement | null,
  paneHeight: number
): void {
  useLayoutEffect(() => {
    if (row === null) {
      return;
    }
    let hidden: readonly Element[] = [];
    let frame = 0;
    const fit = () => {
      frame = 0;
      const legend = row.firstElementChild;
      const next =
        legend === null
          ? []
          : partsCutBy(
              legend,
              row.getBoundingClientRect().top + paneHeight,
              PAGE_LAYOUT
            );
      hidden
        .filter((element) => !next.includes(element))
        .forEach((element) => setHidden(element, false));
      next
        .filter((element) => !hidden.includes(element))
        .forEach((element) => setHidden(element, true));
      hidden = next;
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(fit);
      }
    };
    const resize = new ResizeObserver(schedule);
    const observe = () => {
      resize.disconnect();
      resize.observe(row);
      Array.from(row.children).forEach((item) => resize.observe(item));
    };
    // Its own `visibility` changes are attribute changes, which it does not watch.
    const mutations = new MutationObserver((records) => {
      if (
        records.some(
          (record) => record.type === "childList" && record.target === row
        )
      ) {
        observe();
      }
      schedule();
    });
    mutations.observe(row, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    observe();
    fit();
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resize.disconnect();
      hidden.forEach((element) => setHidden(element, false));
    };
  }, [row, paneHeight]);
}
