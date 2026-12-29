import { useEffect, useState, type ReactNode } from "react";

import { useLegendFit } from "./useLegendFit";

/** What the row's last layout says about the room for its pane buttons. */
type ButtonsRoom = {
  /**
   * The row wraps and its buttons sit on its first line, beside the legend: they fit there,
   * whatever the pane's height.
   */
  beside: boolean;
  /**
   * The height the row takes with its buttons under its legend: the space above the legend (the
   * row's top padding), the legend, the row's gap, the buttons, then the same space under them.
   * `0` when the row has no buttons (Hidden): nothing goes under the legend.
   */
  stacked: number;
};

const NO_BUTTONS: ButtonsRoom = { beside: false, stacked: 0 };

function buttonsRoom(row: HTMLElement): ButtonsRoom {
  const legend = row.firstElementChild;
  const buttons = row.lastElementChild;
  if (
    !(legend instanceof HTMLElement) ||
    !(buttons instanceof HTMLElement) ||
    legend === buttons
  ) {
    return NO_BUTTONS;
  }
  const style = getComputedStyle(row);
  const gap = Number.parseFloat(style.rowGap);
  const edge = legend.offsetTop;
  return {
    // A row that does not wrap keeps its buttons on its first line; only a wrapping row tells
    // whether they fit there.
    beside:
      style.flexWrap === "wrap" &&
      buttons.offsetTop < legend.offsetTop + legend.offsetHeight,
    stacked:
      edge +
      legend.offsetHeight +
      (Number.isFinite(gap) ? gap : 0) +
      buttons.offsetHeight +
      edge,
  };
}

type Props = {
  /** The height of the pane the row is laid over (`usePaneBounds`). */
  paneHeight: number;
  /** The pane's legend (`PaneLegend`), the row's first element. */
  legend: ReactNode;
  /**
   * The pane's buttons (`PaneButtons`), the row's last element; none while they are Hidden.
   * `keepPlace`: while hidden until mouse over, they keep their place in the row.
   */
  buttons: (keepPlace: boolean) => ReactNode;
};

/**
 * The top row of a pane over the chart (`ChartLegend`): the pane's legend, then its pane
 * buttons at the right end. When the legend's least width (`PaneLegend`: its widest indicator
 * row on one line) does not fit beside the buttons (a narrow pane), the buttons go under the
 * legend, so they cover none of its rows, row buttons and values; but only while the pane is
 * tall enough for them there. A shorter pane (a collapsed pane, or a narrow pane made short by a
 * separator drag or by many panes) keeps them on the top line at the right end: the pane's
 * bottom never cuts the buttons, so a collapsed pane always shows Expand pane. There, while the
 * buttons show, the legend shrinks to the room left of them. While the buttons are hidden until
 * mouse over they take no room, so the legend keeps the pane's whole width and stays readable.
 * Wherever the legend is narrower than a row on one line, the row wraps (`IndicatorLegendRow`):
 * it keeps its name's last word, its row buttons and its values, and moves what does not fit to
 * the next line.
 * Where they fit beside or under the legend, hidden buttons keep their place, so the legend does
 * not re-wrap as the pointer enters and leaves the pane.
 * The row is measured again whenever its legend or its buttons change size or come and go.
 * A legend taller than its pane shows only the lines the pane's bottom does not cut
 * (`useLegendFit`).
 */
export function PaneTopRow({ paneHeight, legend, buttons }: Props) {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<ButtonsRoom>(NO_BUTTONS);
  useLegendFit(row, paneHeight);

  useEffect(() => {
    if (row === null) {
      return;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = buttonsRoom(row);
      setRoom((previous) =>
        previous.beside === next.beside && previous.stacked === next.stacked
          ? previous
          : next
      );
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(measure);
      }
    };
    const resize = new ResizeObserver(schedule);
    const observe = () => {
      resize.disconnect();
      Array.from(row.children).forEach((item) => resize.observe(item));
    };
    // The buttons come and go with Settings → Canvas → Buttons → Pane (Hidden renders none).
    const items = new MutationObserver(() => {
      observe();
      schedule();
    });
    items.observe(row, { childList: true });
    observe();
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      items.disconnect();
    };
  }, [row]);

  // The choice does not flip back and forth. Buttons that fit beside the legend stay there.
  // Under the legend, the legend has the row's whole width, as it has in a row that does not
  // wrap while its buttons take no room; beside shown buttons the legend is as narrow or
  // narrower, so as tall or taller (its rows wrap at the legend's width). A height measured in a
  // row that does not wrap therefore never lets the buttons go under the legend where they do not
  // fit.
  const wraps = room.beside || room.stacked <= paneHeight;
  return (
    <div
      ref={setRow}
      className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-1 pl-2 pr-1 pt-1"
      style={{ flexWrap: wraps ? "wrap" : "nowrap" }}
    >
      {legend}
      {buttons(wraps)}
    </div>
  );
}
