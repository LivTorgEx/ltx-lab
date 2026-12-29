// The legend parts a pane's bottom edge would cut. A pane's legend (`PaneLegend`) is laid over
// the pane and clipped by it, so in a short pane (a collapsed pane is 46 px) its lower rows
// would show only their top half. Those parts are hidden instead, a whole line at a time, so
// every line the legend shows is shown in full (`useLegendFit`).

/** The top and bottom of a part's box, px. */
export type PartBox = { top: number; bottom: number };

/** How the legend's parts are laid out: the page's layout, or a test's. */
export type LegendLayout<Part> = {
  /** The box of `part`; `null` when it takes no room. */
  box: (part: Part) => PartBox | null;
  /**
   * The parts `part` lays out in lines, in their order (a column, or a row that wraps); none for
   * a part that shows as one piece (a text, a button, a row that does not wrap).
   */
  parts: (part: Part) => readonly Part[];
};

/** How far a part may reach past the pane's bottom and still count as whole (sub-pixel layout), px. */
export const FIT_TOLERANCE = 0.5;

/** One line of parts and the bottom of its lowest part. */
type Line<Part> = { parts: Part[]; bottom: number };

/**
 * The lines of `parts`, top to bottom. A part joins the current line when it reaches up into it
 * (the parts of one line overlap, whatever their height); else it starts the next line, which
 * begins at or below the current line's bottom. Parts that take no room are left out.
 */
function linesOf<Part>(
  parts: readonly Part[],
  layout: LegendLayout<Part>
): Line<Part>[] {
  const lines: Line<Part>[] = [];
  let line: Line<Part> | null = null;
  for (const part of parts) {
    const box = layout.box(part);
    if (box === null) {
      continue;
    }
    if (line !== null && box.top < line.bottom - FIT_TOLERANCE) {
      line.parts.push(part);
      line.bottom = Math.max(line.bottom, box.bottom);
    } else {
      line = { parts: [part], bottom: box.bottom };
      lines.push(line);
    }
  }
  return lines;
}

/**
 * The parts of `part` to hide so that a pane bottom at `limit` (in the boxes' pixels) cuts
 * nothing that shows. A part that fits shows whole. Of a part that does not fit:
 * - one that shows as one piece is hidden;
 * - one that lays out its parts in lines keeps each line that fits and hides each other line
 *   whole, so a row never shows with only some of its parts. A line of one part (a row of a
 *   column, or a wrapping item alone on its line) is checked the same way inside that part, so
 *   its first lines still show while they fit.
 * A part none of whose lines can show is hidden itself, not piece by piece, so it leaves no
 * empty box that takes the pointer.
 */
export function partsCutBy<Part>(
  part: Part,
  limit: number,
  layout: LegendLayout<Part>
): Part[] {
  const box = layout.box(part);
  if (box === null || box.bottom <= limit + FIT_TOLERANCE) {
    return [];
  }
  const hidden: Part[] = [];
  let shows = false;
  for (const line of linesOf(layout.parts(part), layout)) {
    if (line.bottom <= limit + FIT_TOLERANCE) {
      shows = true;
      continue;
    }
    const [first, ...others] = line.parts;
    if (first === undefined || others.length > 0) {
      hidden.push(...line.parts);
      continue;
    }
    const cut = partsCutBy(first, limit, layout);
    if (cut.length !== 1 || cut[0] !== first) {
      shows = true;
    }
    hidden.push(...cut);
  }
  return shows ? hidden : [part];
}
