// The price pane legend's boxes, in pane pixels, for the chart's own labels at the top of the
// price pane: the in-pane high and low marks (`display/highLowMarks.ts`), the forecast's
// "Forecast · HH:MM" (`forecast/forecastStartOverlay.ts`), the fill marker labels and the
// position, order and alert line labels (`placeLineLabel`). The legend is HTML over the canvas
// (`ChartLegend`), so a canvas label under its text cannot be read; nor under the pane buttons
// beside it (the high and low marks keep clear of those too, and of the rows' Status line
// Background, which dims what lies under it). Each label is placed clear of the legend's boxes,
// and the legend draws the chart again when its boxes move a label (`useLegendArea`).
//
// A position, order (open, trigger or TP/SL) or alert line's label stays on its own line: its
// middle is on the line's row. Only near the pane's top or bottom edge does it lie up to half its
// row off the line, so that it is whole inside the pane; while its line is outside the pane it is
// not drawn (`startRow`). An open or trigger order's label is fixed there, at its own place: no
// other label, the legend or a button moves, hides or swaps it, and fixed labels may overlap
// (`StackedLineLabel.fixed`); the chart draws the one under the pointer over the others. Where
// any other one would touch the legend, a fixed label or another line's label, it moves
// sideways along its line, to the first free place right of its own place before the price axis,
// else left of it. With no free place on its line it is not drawn, and its line still is
// (`placeOnLines`). The labels are placed one at a time in a fixed order, each clear of those
// placed before it, and a label keeps its place until a change of at least half its row frees
// its own place or takes the one it has, so lines that come and go by less do not move it back
// and forth. The label of a line being dragged keeps its place while that is free, and the
// others keep clear of it. A label whose text changes width with the price ticks (a position's
// P&L) takes the room of its widest text at its own place, kept while the pane's size, its Label
// alignment and its row height stay and its overlay draws (also while its line is outside the
// pane), so only a tick that draws a text wider than any before can move, hide or show a label
// (`settleLineLabel`). A button shown beside a label only at times (a position's TP/SL
// button) takes the room the labels leave beside it, so it never covers a label nor costs one
// its place; it keeps its side while it has room there, and changes side, hides or shows only
// for a change of at least half its row; without room it is not drawn (`placeLineButton`). Each
// draw places all the line labels at once, from every line's current row (`LineLabelSource`), so
// no label is drawn where the last draw's rows put it. The legend covers these labels keep clear
// of are at the widest the legend has been since its rows last changed, so a legend value that
// changes width with each price tick moves none of them (`settleCovers`).
//
// A backtest run's open position label (the Simulation and backtest charts) keeps its own rule:
// where it would touch the legend or another label it moves off its line, down under them, or up
// above them without room below (`movedRow`). A preview ("SIM") line's label is drawn only near
// its line, at most one label row away, and gives way to the other labels (`previewBox`). No line
// is drawn through another line's label; a run's position line only has gaps at the preview line
// labels (`drawnLineParts`). The high and low marks keep clear of the line labels too (drawn over
// them), and the chart draws again when a line label that moves, comes or goes moves a mark. A
// mark with no place clear of the preview line labels is placed clear of the others, and the
// preview line labels give way to it (`PlacedLabel.previewsGiveWay`), as they do to the position,
// order and alert line labels. The high and low marks also keep clear of the chart's other controls over
// the price pane, opaque HTML too, such as the "Scroll to the most recent bar" button at its
// bottom right (`setPaneControlBox`). The navigation buttons and that button, HTML over the price
// pane too, keep clear of all the legend covers (`legendCovers`, `subscribeLegendBoxes`).

import type { Bounding, Chart } from "klinecharts";

/** A box in the price pane's pixels: its drawing area, as an indicator draws on it. */
export type PaneBox = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** The price pane legend's boxes, in pane pixels (`useLegendArea` measures them). */
export type LegendBoxes = {
  /** Its texts and icons: a canvas label under them cannot be read. */
  texts: readonly PaneBox[];
  /**
   * All it lays over the canvas: its texts and icons, each part that takes the pointer (its
   * rows and the collapse chevron: a click there goes to the legend, not to the chart), each
   * part that paints a background (its rows with Status line Background: it dims what is drawn
   * under it) and the pane buttons beside or under it in the pane's top row (`PaneButtons`: a
   * click there goes to them). The position, order and alert line labels keep clear of these.
   */
  covers: readonly PaneBox[];
  /**
   * The pane buttons beside or under it in the pane's top row (`PaneButtons`), also in
   * `covers`: their box is opaque, so a canvas label under it cannot be read. The in-pane high
   * and low marks keep clear of these as well as of the texts.
   */
  buttons: readonly PaneBox[];
  /**
   * Each part that paints a background (each row with Status line Background, in its own box),
   * also in `covers`: it dims what is drawn under it, so a canvas label there is hard to read.
   * The in-pane high and low marks keep clear of these too.
   */
  backgrounds: readonly PaneBox[];
};

/** No legend: nothing to keep clear of. */
export const NO_LEGEND: LegendBoxes = {
  texts: [],
  covers: [],
  buttons: [],
  backgrounds: [],
};

/** The size of a label's text, px. */
export type LabelSize = { width: number; height: number };

/**
 * A placed label: the box its text takes. `previewsGiveWay`: the preview ("SIM") line labels
 * keep clear of that box (`stackLineLabels`), as they do of the other line labels; a label that
 * has no place clear of them sets it (the high and low marks), so it is placed with them where
 * they are drawn when they give way to no label (`LineLabelLayers`).
 */
export type PlacedLabel = { box: PaneBox; previewsGiveWay?: boolean };

/** The space a label keeps from the legend's texts and icons, px. */
export const LEGEND_CLEARANCE = 2;

/** Whether `box` comes closer than `clearance` to `other`. */
function touchesWithin(
  box: PaneBox,
  other: PaneBox,
  clearance: number
): boolean {
  return (
    box.left < other.right + clearance &&
    other.left - clearance < box.right &&
    box.top < other.bottom + clearance &&
    other.top - clearance < box.bottom
  );
}

/** Whether `box` comes closer than `LEGEND_CLEARANCE` to `other`. */
function touchesBox(box: PaneBox, other: PaneBox): boolean {
  return touchesWithin(box, other, LEGEND_CLEARANCE);
}

/** Whether `box` keeps clear of every legend box. */
export function clearOfLegend(
  box: PaneBox,
  legend: readonly PaneBox[]
): boolean {
  return !legend.some((other) => touchesBox(box, other));
}

/**
 * The top of `box` once it is moved down under each legend box it touches (its left and right
 * stay), or `null` when it would then end below `limit` (the pane's height). A box clear of the
 * legend keeps its top.
 */
export function topBelowLegend(
  box: PaneBox,
  legend: readonly PaneBox[],
  limit: number
): number | null {
  const height = box.bottom - box.top;
  let top = box.top;
  // Each move ends under the box it touched, so no box is touched twice.
  for (;;) {
    const at: PaneBox = { ...box, top, bottom: top + height };
    const touched = legend.find((other) => touchesBox(at, other));
    if (touched === undefined) {
      break;
    }
    top = touched.bottom + LEGEND_CLEARANCE;
  }
  return top + height <= limit ? top : null;
}

/**
 * The bottom of `box` once it is moved up above each box of `legend` it touches (its left and
 * right stay), or `null` when it would then start above the pane's top. A box clear of them
 * keeps its bottom. The mirror of `topBelowLegend`, for boxes at the pane's bottom.
 */
export function bottomAboveLegend(
  box: PaneBox,
  legend: readonly PaneBox[]
): number | null {
  const height = box.bottom - box.top;
  let bottom = box.bottom;
  // Each move ends above the box it touched, so no box is touched twice.
  for (;;) {
    const at: PaneBox = { ...box, top: bottom - height, bottom };
    const touched = legend.find((other) => touchesBox(at, other));
    if (touched === undefined) {
      break;
    }
    bottom = touched.top - LEGEND_CLEARANCE;
  }
  return bottom - height >= 0 ? bottom : null;
}

/** What a line's label is for: a position, an order (open, trigger or TP/SL) or an alert. */
export type LineLabelKind = "position" | "order" | "alert";

/**
 * A line's label at its own place on its line's row: the box it takes there, with the button
 * that goes with it (the box's middle is the line's row), and the size of the pane it is drawn
 * on.
 */
export type LineLabelRow = { row: PaneBox; height: number; width: number };

/**
 * The part of a line label's own place that stays where it is while the label's width changes
 * (its Label alignment): its left edge, its middle or its right edge, at `x` in pane pixels.
 */
export type LineLabelAnchor = { edge: "left" | "middle" | "right"; x: number };

/**
 * A line label of the price pane (`stackLineLabels`): a position, order or alert line's label,
 * which stays on its line (`placeOnLines`), a backtest run's open position label (`movesOffLine`,
 * on the Simulation and backtest charts), which keeps its own rule and moves off its line where
 * it would touch the legend or another label (`movedRow`), or a preview ("SIM") line's label
 * (`preview`), which is drawn only near its line and gives way to the other labels
 * (`previewBox`). Each of them is drawn only whole inside the pane (`startRow`). `kind` orders
 * the labels placed for the first time (an order's when missing); `dragging`: its line is being
 * dragged, so while its label is drawn it is placed first and keeps its place while that is free
 * (`placeOnLines`). `anchor`: its text changes width with the price ticks (a live position's
 * P&L), so it keeps the room of its widest text at its own place (`settleLineLabel`). `fixed`:
 * it is drawn at its own place on its line whatever lies there (an open or trigger order's
 * label), so it never moves, hides or swaps for another label, the legend or a button; the
 * labels that move keep clear of it (`placeOnLines`).
 */
export type StackedLineLabel = LineLabelRow & {
  preview?: boolean;
  movesOffLine?: boolean;
  kind?: LineLabelKind;
  dragging?: boolean;
  anchor?: LineLabelAnchor;
  fixed?: boolean;
};

/**
 * A line's label as it is drawn: the box it takes, the row of its text (the box's middle), and
 * how far right of its own place along its line it is drawn (`shift`, px), so its text and the
 * buttons that go with it move by as much.
 */
export type PlacedLineLabel = PlacedLabel & { y: number; shift: number };

/** A part of a line on its row, from `left` to `right`, in pane pixels. */
export type LinePart = { left: number; right: number };

/** A line with a label on the row `y` of the price pane, from `left` to `right`. */
export type LabelledLine = LinePart & { y: number };

/**
 * The parts of a line on the row `y`, from `left` to `right`, left once each box of `labels`
 * that its row runs through (`top < y < bottom`) is cut out of it, from left to right. A row
 * along a box's top or bottom edge is not cut, so a label on its own line keeps that line whole.
 */
export function linePartsClearOf(
  left: number,
  right: number,
  y: number,
  labels: readonly PaneBox[]
): LinePart[] {
  const cuts = labels
    .filter(
      (box) =>
        box.top < y && y < box.bottom && box.left < right && left < box.right
    )
    .sort((a, b) => a.left - b.left);
  const parts: LinePart[] = [];
  let from = left;
  cuts.forEach((cut) => {
    if (cut.left > from) {
      parts.push({ left: from, right: cut.left });
    }
    from = Math.max(from, cut.right);
  });
  if (from < right) {
    parts.push({ left: from, right });
  }
  return parts;
}

/** The pixel row of a line label's line: the middle of its row. */
function lineRowOf({ row }: LineLabelRow): number {
  return (row.top + row.bottom) / 2;
}

/** Whether a line label's line is outside the pane: its label does not come into view without it. */
function outOfPane(label: LineLabelRow): boolean {
  const y = lineRowOf(label);
  return y < 0 || y > label.height;
}

/**
 * The row a line label is drawn on (`stackLineLabels`): its line's row, moved down or up so the
 * label lies whole inside the pane when its line is near the pane's top or bottom edge (the line
 * stays at its price); `null` when its line is outside the pane, so it is not drawn. A label
 * taller than the pane cannot lie whole inside it: a preview ("SIM") line's label is then not
 * drawn, and any other label keeps its line's row.
 */
function startRow(label: StackedLineLabel): PaneBox | null {
  const { row, height } = label;
  const size = row.bottom - row.top;
  if (outOfPane(label)) {
    return null;
  }
  if (size > height) {
    return label.preview === true ? null : row;
  }
  const top = Math.min(Math.max(row.top, 0), height - size);
  return { ...row, top, bottom: top + size };
}

/**
 * The top of `box` once it is moved down under each box of `taken` it touches, as
 * `topBelowLegend` does, or `null` when it would then start below `lowest`.
 */
function topBelowWithin(
  box: PaneBox,
  taken: readonly PaneBox[],
  lowest: number
): number | null {
  const size = box.bottom - box.top;
  let top = box.top;
  // Each move ends under the box it touched, so the top only goes down.
  while (top <= lowest) {
    const at: PaneBox = { ...box, top, bottom: top + size };
    const touched = taken.find((other) => touchesBox(at, other));
    if (touched === undefined) {
      return top;
    }
    top = touched.bottom + LEGEND_CLEARANCE;
  }
  return null;
}

/**
 * The bottom of `box` once it is moved up above each box of `taken` it touches, as
 * `bottomAboveLegend` does, or `null` when it would then end above `highest`.
 */
function bottomAboveWithin(
  box: PaneBox,
  taken: readonly PaneBox[],
  highest: number
): number | null {
  const size = box.bottom - box.top;
  let bottom = box.bottom;
  // Each move ends above the box it touched, so the bottom only goes up.
  while (bottom >= highest) {
    const at: PaneBox = { ...box, top: bottom - size, bottom };
    const touched = taken.find((other) => touchesBox(at, other));
    if (touched === undefined) {
      return bottom;
    }
    bottom = touched.top - LEGEND_CLEARANCE;
  }
  return null;
}

/**
 * Where a preview ("SIM") line's label is drawn, clear of `taken` (the legend covers and the
 * labels placed before it): on its row inside the pane (`startRow`), or stacked at most one
 * label row away from its line's row, right under the boxes it touches or, without room for
 * that, right above them, always whole inside the pane; `null` when it has no such place, so it
 * is not drawn.
 */
function previewBox(
  label: StackedLineLabel,
  taken: readonly PaneBox[]
): PaneBox | null {
  const start = startRow(label);
  if (start === null) {
    return null;
  }
  const { row, height } = label;
  const size = start.bottom - start.top;
  const top = topBelowWithin(
    start,
    taken,
    Math.min(row.bottom + LEGEND_CLEARANCE, height - size)
  );
  if (top !== null) {
    return { ...start, top, bottom: top + size };
  }
  const bottom = bottomAboveWithin(
    start,
    taken,
    Math.max(row.top - LEGEND_CLEARANCE, size)
  );
  return bottom === null ? null : { ...start, top: bottom - size, bottom };
}

/**
 * The box a backtest run's position label on `row` moves to in a pane `height` px tall, clear of
 * `taken`: down under the boxes it touches (`topBelowLegend`), or, without room for that above
 * the pane's bottom, up above them (`bottomAboveLegend`); its row when there is no room either
 * way.
 */
function movedRow(
  row: PaneBox,
  height: number,
  taken: readonly PaneBox[]
): PaneBox {
  const size = row.bottom - row.top;
  const top = topBelowLegend(row, taken, height);
  if (top !== null) {
    return { ...row, top, bottom: top + size };
  }
  const bottom = bottomAboveLegend(row, taken);
  return bottom === null ? row : { ...row, top: bottom - size, bottom };
}

/** Orders keys the same way every time. */
function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Orders line labels by their rows, the highest line's first, and by their keys on one row. */
function compareRows(
  [keyA, a]: readonly [string, LineLabelRow],
  [keyB, b]: readonly [string, LineLabelRow]
): number {
  return a.row.top - b.row.top || compareKeys(keyA, keyB);
}

/**
 * Where a position, order or alert line's label was drawn in a draw (`placeOnLines`): its box,
 * and whether that is its own place on its line (`home`); `null` when its line had no free room
 * for it, so it was not drawn (its line still was).
 */
export type LinePlace = { box: PaneBox; home: boolean } | null;

/** The order of the kinds of line labels placed for the first time: positions first. */
const KIND_ORDER: Record<LineLabelKind, number> = {
  position: 0,
  order: 1,
  alert: 2,
};

/**
 * When a line label is placed among the others (`placeOnLines`), from where it was drawn in the
 * last draw (`last`): the one whose line is being dragged first, while its label is drawn, then
 * those drawn at their own place, those drawn elsewhere on their line, those drawn for the first
 * time (none in the last draw, or their line was outside the pane), and last those that had no
 * room. So a drag that starts moves no label, and a dragged line whose label had no room takes
 * no other label's place.
 */
function placeGroup(
  label: StackedLineLabel,
  last: LinePlace | undefined
): number {
  if (last === undefined) {
    return 3;
  }
  if (last === null) {
    return 4;
  }
  if (label.dragging === true) {
    return 0;
  }
  return last.home ? 1 : 2;
}

/** A line label to place on its line (`placeOnLines`), with where it comes in the order. */
type LabelOnLine = {
  key: string;
  label: StackedLineLabel;
  /** Its own place on its line's row inside the pane (`startRow`). */
  start: PaneBox;
  group: number;
  /** Its place in the order of the last draw; after all of them when it was not in it. */
  rank: number;
};

/**
 * The order line labels are placed in (`placeOnLines`): by group (`placeGroup`), then as in the
 * last draw, so the same rows and covers give the same places; the ones placed for the first
 * time positions first, then orders, then alerts, each the highest line's first, and by key.
 */
function comparePlaceOrder(a: LabelOnLine, b: LabelOnLine): number {
  return (
    a.group - b.group ||
    a.rank - b.rank ||
    KIND_ORDER[a.label.kind ?? "order"] - KIND_ORDER[b.label.kind ?? "order"] ||
    lineRowOf(a.label) - lineRowOf(b.label) ||
    compareKeys(a.key, b.key)
  );
}

/**
 * The first place from `from` along a line's row, while `inPane(x)`, where a label on the row of
 * `start`, as wide as it, with its left edge at `x`, keeps `clearance` from each box of `taken`:
 * each step moves it past the box it touches (`past`). The steps all go one way, so it never
 * touches that box again: it is passed. `null` when there is none.
 */
function sweepAlongLine(
  start: PaneBox,
  from: number,
  inPane: (x: number) => boolean,
  past: (hit: PaneBox) => number,
  taken: readonly PaneBox[],
  clearance: number
): number | null {
  const width = start.right - start.left;
  const passed = new Set<PaneBox>();
  let x = from;
  while (inPane(x)) {
    const box: PaneBox = { ...start, left: x, right: x + width };
    const hit = taken.find(
      (other) => !passed.has(other) && touchesWithin(box, other, clearance)
    );
    if (hit === undefined) {
      return x;
    }
    passed.add(hit);
    x = past(hit);
  }
  return null;
}

/**
 * The left edge of the first place along a line's row where a label at `start` (its own place)
 * keeps `clearance` from each box of `taken`, inside a pane `paneWidth` wide
 * (`sweepAlongLine`): right from its own place, until it would run under the price axis; then
 * left from its own place, or from where it ends at the price axis when its own place already
 * runs past it, until it would start left of the pane. `null` when there is none.
 */
function freePlaceAlongLine(
  start: PaneBox,
  paneWidth: number,
  taken: readonly PaneBox[],
  clearance: number
): number | null {
  const width = start.right - start.left;
  return (
    sweepAlongLine(
      start,
      Math.max(start.left, 0),
      (x) => x + width <= paneWidth,
      (hit) => hit.right + clearance,
      taken,
      clearance
    ) ??
    sweepAlongLine(
      start,
      Math.min(start.left, paneWidth - width),
      (x) => x >= 0,
      (hit) => hit.left - clearance - width,
      taken,
      clearance
    )
  );
}

/**
 * Where a position, order or alert line's label goes on its line's row `start` (`startRow`),
 * clear of `taken` (the legend covers and the labels placed before it) and whole inside the
 * pane's width; `last`: where it was drawn in the last draw. The first of these that is free
 * wins: its own place (with half its row to spare when it was drawn elsewhere or had no room);
 * where it was drawn in the last draw; the first free place along its line with half its row to
 * spare (`freePlaceAlongLine`); the first free place along its line, unless it had no room in the
 * last draw. Without any, it has no room on its line (`null`): it is not drawn until a place on
 * its line is free with half its row to spare. So a label moves only for a change of at least
 * half its row, and never back and forth. The label of a line being dragged (placed first) keeps
 * where it was drawn while that is free, also when its own place frees, so it stays under the
 * pointer; once the drag ends, its own place is tried first again.
 */
function placeOnLine(
  label: StackedLineLabel,
  start: PaneBox,
  taken: readonly PaneBox[],
  last: LinePlace | undefined
): LinePlace {
  const width = start.right - start.left;
  const own = start.left;
  const spare = (start.bottom - start.top) / 2;
  const at = (x: number): PaneBox => ({ ...start, left: x, right: x + width });
  const freeAt = (x: number, clearance: number) => {
    const box = at(x);
    return (
      box.left >= 0 &&
      box.right <= label.width &&
      !taken.some((other) => touchesWithin(box, other, clearance))
    );
  };
  const placedAt = (x: number): LinePlace => ({ box: at(x), home: x === own });
  const kept =
    last !== undefined &&
    last !== null &&
    !last.home &&
    freeAt(last.box.left, LEGEND_CLEARANCE)
      ? last.box.left
      : null;
  if (label.dragging === true && kept !== null) {
    return placedAt(kept);
  }
  const wasHome = last === undefined || (last !== null && last.home);
  if (freeAt(own, wasHome ? LEGEND_CLEARANCE : LEGEND_CLEARANCE + spare)) {
    return placedAt(own);
  }
  if (kept !== null) {
    return placedAt(kept);
  }
  const along = (clearance: number) =>
    freePlaceAlongLine(start, label.width, taken, clearance);
  const found =
    along(LEGEND_CLEARANCE + spare) ??
    (last === null ? null : along(LEGEND_CLEARANCE));
  return found === null ? null : placedAt(found);
}

/**
 * The box a fixed line label (`StackedLineLabel.fixed`) at `start` (`startRow`) is drawn in, in a
 * pane `paneWidth` wide: its own place, moved left until it ends at the pane's right edge (the
 * price axis) where it would run past it, and right to the pane's left edge where it would start
 * left of it, so it is whole inside the pane; one wider than the pane starts at its left edge.
 * Only its own row and the pane set it, never another label.
 */
function fixedBox(start: PaneBox, paneWidth: number): PaneBox {
  const width = start.right - start.left;
  const left = Math.max(0, Math.min(start.left, paneWidth - width));
  return { ...start, left, right: left + width };
}

/**
 * Where the position, order and alert line labels of `labels` go on their lines (the preview
 * ones and a backtest run's position labels are left out), whole inside the pane, each on its
 * line's row (`startRow`). A label whose line is outside the pane gets no entry. A fixed label
 * (`StackedLineLabel.fixed`: an open or trigger order's) is at its own place, whatever lies
 * there (`fixedBox`): fixed labels may overlap each other and the legend. The others keep clear
 * of `covers` (the legend covers), of the fixed labels and of each other: each at its own place
 * or moved sideways along its line, or with no room on its line (`null`: not drawn). `last`:
 * where each was drawn in the last draw, in the order they were placed then (none for a label
 * drawn for the first time). They are placed one at a time after the fixed ones
 * (`comparePlaceOrder`), each clear of those placed before it (`placeOnLine`): a label that comes
 * never moves one that was there, the label of the line being dragged keeps its place and the
 * others keep clear of it, and the same rows and covers drawn again give the same places. The
 * result is in the order they were placed.
 */
export function placeOnLines(
  labels: ReadonlyMap<string, StackedLineLabel>,
  covers: readonly PaneBox[],
  last: ReadonlyMap<string, LinePlace>
): Map<string, LinePlace> {
  const ranks = new Map(Array.from(last.keys(), (key, index) => [key, index]));
  const fixed: [string, PaneBox][] = [];
  const onLines: LabelOnLine[] = [];
  labels.forEach((label, key) => {
    const start =
      label.preview === true || label.movesOffLine === true
        ? null
        : startRow(label);
    if (start === null) {
      return;
    }
    if (label.fixed === true) {
      fixed.push([key, fixedBox(start, label.width)]);
      return;
    }
    onLines.push({
      key,
      label,
      start,
      group: placeGroup(label, last.get(key)),
      rank: ranks.get(key) ?? ranks.size,
    });
  });
  onLines.sort(comparePlaceOrder);
  const taken: PaneBox[] = [...covers];
  const places = new Map<string, LinePlace>();
  fixed.forEach(([key, box]) => {
    places.set(key, { box, home: true });
    taken.push(box);
  });
  onLines.forEach(({ key, label, start }) => {
    const place = placeOnLine(label, start, taken, last.get(key));
    places.set(key, place);
    if (place !== null) {
      taken.push(place.box);
    }
  });
  return places;
}

/**
 * The boxes the line labels of `labels` are drawn in, by key: the position, order and alert
 * line labels at their `places` (`placeOnLines`; none for one with no room); then a backtest
 * run's position labels (`StackedLineLabel.movesOffLine`), each from its line's row inside the
 * pane (`startRow`; none while its line is outside the pane), the highest line's first (on one
 * row, by key): one keeps that row while it is clear of `covers`, of the labels on their lines
 * and of the run's labels that keep their rows before it; the others move off their lines, the
 * highest line's first, under all of these and the run's labels moved before them (`movedRow`);
 * then the preview ("SIM") line labels, the highest line's first, each clear of `covers`, of the
 * other labels, of `giveWayTo` (the boxes of the labels they give way to:
 * `PlacedLabel.previewsGiveWay`) and of the preview labels placed before it, whole inside the
 * pane and at most one label row away from its line (`previewBox`). A preview label without such
 * a place is not drawn (no entry).
 */
function lineLabelBoxesAt(
  labels: ReadonlyMap<string, StackedLineLabel>,
  places: ReadonlyMap<string, LinePlace>,
  covers: readonly PaneBox[],
  giveWayTo: readonly PaneBox[]
): Map<string, PaneBox> {
  const boxes = new Map<string, PaneBox>();
  const taken: PaneBox[] = [...covers];
  places.forEach((place, key) => {
    if (place !== null) {
      boxes.set(key, place.box);
      taken.push(place.box);
    }
  });
  const kept: PaneBox[] = [];
  const moving: [string, StackedLineLabel, PaneBox][] = [];
  Array.from(labels)
    .filter(
      ([, label]) => label.movesOffLine === true && label.preview !== true
    )
    .sort(compareRows)
    .forEach(([key, label]) => {
      const start = startRow(label);
      if (start === null) {
        return;
      }
      if (clearOfLegend(start, taken) && clearOfLegend(start, kept)) {
        boxes.set(key, start);
        kept.push(start);
      } else {
        moving.push([key, label, start]);
      }
    });
  taken.push(...kept);
  moving.forEach(([key, label, start]) => {
    const box = movedRow(start, label.height, taken);
    boxes.set(key, box);
    taken.push(box);
  });
  taken.push(...giveWayTo);
  Array.from(labels)
    .filter(([, label]) => label.preview === true)
    .sort(compareRows)
    .forEach(([key, label]) => {
      const box = previewBox(label, taken);
      if (box !== null) {
        boxes.set(key, box);
        taken.push(box);
      }
    });
  return boxes;
}

/**
 * Where the line labels of the price pane are drawn (by key), with all the legend lays over the
 * canvas, `covers` (`LegendBoxes.covers`): under its rows a label is dimmed by their background,
 * and under them or the pane buttons its button gets no click. The position, order and alert
 * line labels each stay on their line, placed as for a first draw (`placeOnLines`); one with no
 * room on its line, or whose line is outside the pane, is not drawn (no entry). A backtest run's
 * position labels move off their lines where they would touch the others, and the preview
 * ("SIM") line labels give way to all of these and to `giveWayTo` (`lineLabelBoxesAt`).
 */
export function stackLineLabels(
  labels: ReadonlyMap<string, StackedLineLabel>,
  covers: readonly PaneBox[],
  giveWayTo: readonly PaneBox[] = []
): Map<string, PaneBox> {
  return lineLabelBoxesAt(
    labels,
    placeOnLines(labels, covers, new Map()),
    covers,
    giveWayTo
  );
}

/**
 * The legend covers the position, order and alert line labels keep clear of once the legend
 * measured `measured`: while the covers keep their number and their rows (each one's top and
 * bottom), each one at the widest it has been (`known`); else as measured. A legend value
 * changes width with each price tick and while the pointer moves over the candles, so a cover
 * that shrinks would free a place that the next tick takes back.
 */
function settleCovers(
  known: readonly PaneBox[],
  measured: readonly PaneBox[]
): readonly PaneBox[] {
  const sameRows =
    known.length === measured.length &&
    measured.every((box, index) => {
      const before = known[index];
      return (
        before !== undefined &&
        before.top === box.top &&
        before.bottom === box.bottom
      );
    });
  if (!sameRows) {
    return measured;
  }
  return measured.map((box, index) => {
    const before = known[index];
    return before === undefined
      ? box
      : {
          ...box,
          left: Math.min(box.left, before.left),
          right: Math.max(box.right, before.right),
        };
  });
}

/** The left edge of a label `width` wide whose own place stays at `anchor`. */
function anchoredLeft({ edge, x }: LineLabelAnchor, width: number): number {
  switch (edge) {
    case "left":
      return x;
    case "middle":
      return x - width / 2;
    case "right":
      return x - width;
  }
}

/** Whether two anchors, each maybe none, are the same. */
function sameAnchor(
  a: LineLabelAnchor | undefined,
  b: LineLabelAnchor | undefined
): boolean {
  return a === undefined || b === undefined
    ? a === b
    : a.edge === b.edge && a.x === b.x;
}

/**
 * The room a line label takes in the layout, once its source gave `label` and the last draw
 * had `known`: a label with an anchor (`StackedLineLabel.anchor`) is as wide as the widest it
 * has been while its anchor, its row's height and the pane stayed, laid out from its anchor, on
 * its row now; any other label as it is. A position's P&L text changes width with each price
 * tick, so a label that shrank would free room that the next tick takes back, and the labels
 * beside it would move, hide or show back and forth; its text is drawn in that room where its
 * own place puts it (`PlacedLineLabel.shift`).
 */
function settleLineLabel(
  known: StackedLineLabel | undefined,
  label: StackedLineLabel
): StackedLineLabel {
  const { anchor, row } = label;
  if (anchor === undefined) {
    return label;
  }
  const width = row.right - row.left;
  const widest =
    known !== undefined &&
    sameAnchor(known.anchor, anchor) &&
    known.width === label.width &&
    known.height === label.height &&
    known.row.bottom - known.row.top === row.bottom - row.top
      ? Math.max(width, known.row.right - known.row.left)
      : width;
  const left = anchoredLeft(anchor, widest);
  return { ...label, row: { ...row, left, right: left + widest } };
}

/**
 * The price pane a line label is placed on in a draw: its size, and the pixel row of a price on
 * its price axis.
 */
export type LineLabelPane = {
  width: number;
  height: number;
  toPixel: (price: number) => number;
};

/**
 * The price pane of an overlay's draw (`createPointFigures`), for its line label: its bounding,
 * and its price axis (the row 0 without one, as klinecharts draws a point then).
 */
export function lineLabelPane(
  bounding: Pick<Bounding, "width" | "height">,
  yAxis: { convertToPixel: (value: number) => number } | null
): LineLabelPane {
  return {
    width: bounding.width,
    height: bounding.height,
    toPixel: (price) => yAxis?.convertToPixel(price) ?? 0,
  };
}

/**
 * Where a line's label goes in a draw on `pane`, read from its overlay's current data; `null`
 * while it has no label (a preview line out of view, or one whose label does not fit the pane).
 * It only reads: each draw calls every line's source once, so all the line labels are placed
 * from their lines' current rows (`placeLineLabel`).
 */
export type LineLabelSource = (pane: LineLabelPane) => StackedLineLabel | null;

/**
 * A line label of an overlay's draw (`placeLineLabel`): the pane, where its label goes there
 * (`source(pane)`, which the overlay already has), and its source.
 */
export type LineLabelDraw = {
  pane: LineLabelPane;
  label: StackedLineLabel | null;
  source: LineLabelSource;
};

/**
 * The line labels of the price pane in two layers, for a label that the preview ("SIM") line
 * labels may give way to (`PlacedLabel.previewsGiveWay`): `fixed`, the boxes of the position,
 * order and alert line labels, which keep their places; `previews`, the boxes of the preview
 * line labels where they are drawn when they give way to no label. Such a label is placed with
 * these, never with where the preview labels go once they give way to it.
 */
export type LineLabelLayers = {
  fixed: readonly PaneBox[];
  previews: readonly PaneBox[];
};

/**
 * A label of the last draw: how it is placed against legend boxes, the line labels' boxes (where
 * they are drawn next, and in their layers), and the other controls' boxes
 * (`setPaneControlBox`); the box it took, and whether the preview line labels give way to it.
 */
type LabelRecord = {
  place: (
    legend: LegendBoxes,
    lines: readonly PaneBox[],
    controls: readonly PaneBox[],
    layers: LineLabelLayers
  ) => PlacedLabel;
  box: PaneBox;
  previewsGiveWay: boolean;
  /** The redraw round it was placed in (`LegendArea.round`). */
  round: number;
};

/**
 * Where the line labels go with the current covers and the last draw's places: the places of
 * the position, order and alert line labels on their lines (`placeOnLines`), and the boxes of
 * all of them with the preview line labels giving way to no label.
 */
type FreeLineLayout = {
  places: Map<string, LinePlace>;
  boxes: Map<string, PaneBox>;
};

type LegendArea = {
  boxes: LegendBoxes;
  /**
   * The legend covers the position, order and alert line labels keep clear of: `boxes.covers`
   * at their widest since they last changed in number or rows (`settleCovers`), or since the
   * pane's width changed.
   */
  lineCovers: readonly PaneBox[];
  /** The pane's width `lineCovers` are for; `null` before the first draw. */
  lineCoversWidth: number | null;
  /** The pane's width changed: the next legend measure gives `lineCovers` as it is. */
  resettle: boolean;
  /** Counts the redraws the legend asked for. */
  round: number;
  labels: Map<string, LabelRecord>;
  /** Told whenever the boxes change (`subscribeLegendBoxes`). */
  listeners: Set<() => void>;
  /** The line label sources of the overlays drawn in the last draw and the draw going on, by key. */
  sources: Map<string, LineLabelSource>;
  /** Where each line label goes, from its source's last call, by key; none without a label. */
  lines: Map<string, StackedLineLabel>;
  /**
   * Where the position, order and alert line labels were drawn in the last draw, in the order
   * they were placed (`placeOnLines`).
   */
  places: Map<string, LinePlace>;
  /** The boxes the line labels were drawn in in the last draw, by key. */
  drawnBoxes: Map<string, PaneBox>;
  /**
   * Where `lines` go with `lineCovers`, `places` and the covers, when the preview line labels
   * give way to no label; `null` since a line label, the covers or the places changed.
   */
  freeLayout: FreeLineLayout | null;
  /**
   * The boxes of `lines` with the preview line labels giving way to the labels that ask for it
   * (`giveWayBoxes`), while there are such labels; `null` since a line label, the covers, the
   * places or those labels changed.
   */
  lineLayout: Map<string, PaneBox> | null;
  /** The keys of the line labels placed in the draw going on; `null` between draws. */
  drawing: Set<string> | null;
  /** The box each line label of the draw going on was drawn in (`null`: none), by key. */
  given: Map<string, PaneBox | null>;
  /** The lines drawn in the draw going on, with the parts drawn, by label key (`drawnLineParts`). */
  drawnLines: Map<string, LabelledLine & { parts: readonly LinePart[] }>;
  /**
   * The buttons placed beside line labels in the draw going on, with where they went, by label
   * key (`placeLineButton`).
   */
  drawnButtons: Map<string, LineButton & { place: LineButtonSpot | null }>;
  /**
   * Where each button placed in the last draw went, by label key: the name of its spot, or
   * `null` when it had no room (`buttonPlace`). A button not placed in it has no entry.
   */
  buttonSpots: Map<string, string | null>;
  /**
   * Told when a label of the last draw must take another place while the legend stayed: a line
   * label, or a mark for a line label (`subscribeLineLabelMoves`).
   */
  lineMoves: Set<() => void>;
  /** The boxes of the other controls over the price pane, by key (`setPaneControlBox`). */
  controls: Map<string, PaneBox>;
};

/** The legend area of each chart; a chart is only a key here. */
type LegendAreaChart = Pick<Chart, "id">;

const AREAS = new WeakMap<LegendAreaChart, LegendArea>();

function areaOf(chart: LegendAreaChart): LegendArea {
  const known = AREAS.get(chart);
  if (known !== undefined) {
    return known;
  }
  const area: LegendArea = {
    boxes: NO_LEGEND,
    lineCovers: [],
    lineCoversWidth: null,
    resettle: false,
    round: 0,
    labels: new Map(),
    listeners: new Set(),
    sources: new Map(),
    lines: new Map(),
    places: new Map(),
    drawnBoxes: new Map(),
    freeLayout: null,
    lineLayout: null,
    drawing: null,
    given: new Map(),
    drawnLines: new Map(),
    drawnButtons: new Map(),
    buttonSpots: new Map(),
    lineMoves: new Set(),
    controls: new Map(),
  };
  AREAS.set(chart, area);
  return area;
}

function sameBox(a: PaneBox, b: PaneBox): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

/** Whether two boxes, each maybe none, are the same. */
function sameMaybeBox(
  a: PaneBox | null | undefined,
  b: PaneBox | null | undefined
): boolean {
  return a == null || b == null ? (a == null) === (b == null) : sameBox(a, b);
}

function sameBoxes(a: readonly PaneBox[], b: readonly PaneBox[]): boolean {
  return (
    a.length === b.length &&
    a.every((box, index) => {
      const other = b[index];
      return other !== undefined && sameBox(box, other);
    })
  );
}

/** Whether two line labels go to the same place in the same way. */
function sameLineLabel(a: StackedLineLabel, b: StackedLineLabel): boolean {
  return (
    sameBox(a.row, b.row) &&
    a.height === b.height &&
    a.width === b.width &&
    (a.preview === true) === (b.preview === true) &&
    (a.movesOffLine === true) === (b.movesOffLine === true) &&
    (a.kind ?? "order") === (b.kind ?? "order") &&
    (a.dragging === true) === (b.dragging === true) &&
    sameAnchor(a.anchor, b.anchor) &&
    (a.fixed === true) === (b.fixed === true)
  );
}

/** Drops the line layouts of `area`: a line label, the covers or the places changed. */
function linesChanged(area: LegendArea): void {
  area.freeLayout = null;
  area.lineLayout = null;
}

/**
 * Records where the line label `key` of `area` goes now, in the room it takes
 * (`settleLineLabel`); `null` while it has no label.
 */
function setLineLabel(
  area: LegendArea,
  key: string,
  label: StackedLineLabel | null
): void {
  const known = area.lines.get(key);
  if (label === null) {
    if (known !== undefined) {
      area.lines.delete(key);
      linesChanged(area);
    }
    return;
  }
  const settled = settleLineLabel(known, label);
  if (known === undefined || !sameLineLabel(known, settled)) {
    area.lines.set(key, settled);
    linesChanged(area);
  }
}

/**
 * Where the line labels of `area` go with its current covers and the places of its last draw,
 * when the preview line labels give way to no label (`LegendArea.freeLayout`).
 */
function freeLayoutOf(area: LegendArea): FreeLineLayout {
  if (area.freeLayout === null) {
    const places = placeOnLines(area.lines, area.lineCovers, area.places);
    area.freeLayout = {
      places,
      boxes: lineLabelBoxesAt(area.lines, places, area.boxes.covers, []),
    };
  }
  return area.freeLayout;
}

/** The box the preview line labels give way to for the label `label`; `null` when none. */
function giveWayBox(
  label: Pick<LabelRecord, "box" | "previewsGiveWay"> | undefined
): PaneBox | null {
  return label?.previewsGiveWay === true ? label.box : null;
}

/** The boxes of the labels of `area` that the preview line labels give way to. */
function giveWayBoxes(area: LegendArea): PaneBox[] {
  const boxes: PaneBox[] = [];
  area.labels.forEach((label) => {
    const box = giveWayBox(label);
    if (box !== null) {
      boxes.push(box);
    }
  });
  return boxes;
}

/**
 * The boxes the line labels of `area` are drawn in with its current covers and the places of its
 * last draw, the preview line labels giving way to the labels that ask for it
 * (`LegendArea.lineLayout`).
 */
function lineLayoutOf(area: LegendArea): Map<string, PaneBox> {
  const free = freeLayoutOf(area);
  const giveWayTo = giveWayBoxes(area);
  if (giveWayTo.length === 0) {
    return free.boxes;
  }
  area.lineLayout ??= lineLabelBoxesAt(
    area.lines,
    free.places,
    area.boxes.covers,
    giveWayTo
  );
  return area.lineLayout;
}

/**
 * The boxes the position, order, alert and preview line labels of `area` take where they are
 * drawn next (`lineLayoutOf`).
 */
function lineLabelBoxes(area: LegendArea): PaneBox[] {
  return Array.from(lineLayoutOf(area).values());
}

/**
 * The line labels of `area` where they are drawn next, in their layers (`LineLabelLayers`): the
 * preview line labels where they are drawn when they give way to no label (`freeLayoutOf`).
 */
function lineLabelLayers(area: LegendArea): LineLabelLayers {
  const fixed: PaneBox[] = [];
  const previews: PaneBox[] = [];
  freeLayoutOf(area).boxes.forEach((box, key) => {
    (area.lines.get(key)?.preview === true ? previews : fixed).push(box);
  });
  return { fixed, previews };
}

/**
 * The line label boxes the line of the label `key` of `area` is not drawn through, where they
 * are drawn next (`lineLayoutOf`): every other line's label; for a backtest run's position line
 * (`StackedLineLabel.movesOffLine`), the preview ("SIM") line labels only, as before. Its own
 * label is drawn over its line.
 */
function lineGapBoxes(area: LegendArea, key: string): PaneBox[] {
  const previewsOnly = area.lines.get(key)?.movesOffLine === true;
  const boxes: PaneBox[] = [];
  lineLayoutOf(area).forEach((box, other) => {
    if (
      other !== key &&
      (!previewsOnly || area.lines.get(other)?.preview === true)
    ) {
      boxes.push(box);
    }
  });
  return boxes;
}

/** The parts of `line` of the label `key` of `area` that are drawn (`lineGapBoxes`). */
function partsOf(
  area: LegendArea,
  key: string,
  line: LabelledLine
): LinePart[] {
  return linePartsClearOf(
    line.left,
    line.right,
    line.y,
    lineGapBoxes(area, key)
  );
}

function sameParts(a: readonly LinePart[], b: readonly LinePart[]): boolean {
  return (
    a.length === b.length &&
    a.every((part, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        part.left === other.left &&
        part.right === other.right
      );
    })
  );
}

/**
 * Whether a line drawn in the draw going on in `area` would now be drawn in other parts: a label
 * that came in the draw after it was drawn took a place.
 */
function linePartsMove(area: LegendArea): boolean {
  return Array.from(area.drawnLines).some(
    ([key, line]) => !sameParts(line.parts, partsOf(area, key, line))
  );
}

/**
 * A place of a button beside a line's label (`LineButton`): its box on its line's row, and its
 * name, the same from draw to draw for the same side of the label.
 */
export type LineButtonSpot = { name: string; box: PaneBox };

/**
 * A button shown beside a line's label only at times (a position's TP/SL button, while the
 * pointer is on its line), in a pane `width` px wide: its places beside its label where the
 * label is drawn, best first (`placeLineButton`).
 */
export type LineButton = { width: number; spots: readonly LineButtonSpot[] };

/**
 * Where the button `button` of the line label `key` goes in `area`, with where it went in the
 * last draw (`LegendArea.buttonSpots`): a spot is free when it lies inside the pane and keeps
 * the clearance from the legend covers the line labels keep clear of (`LegendArea.lineCovers`)
 * and from every other line label where it is drawn next (`lineLayoutOf`; its spots lie beside
 * its own label, which it keeps no more room from than they leave). As a label keeps its
 * place (`placeOnLine`), the first of these that is free wins: its best spot (with half its row
 * to spare when it went elsewhere or had no room); the spot it took in the last draw; the first
 * spot free with half its row to spare; the first free spot, unless it had no room in the last
 * draw. `null` when none is: it is not drawn until a spot is free with half its row to spare. So
 * it keeps its side while it has room there and changes side, hides or shows only for a change
 * of at least half its row, never back and forth.
 */
function buttonPlace(
  area: LegendArea,
  key: string,
  button: LineButton
): LineButtonSpot | null {
  const taken = [...area.lineCovers];
  lineLayoutOf(area).forEach((box, other) => {
    if (other !== key) {
      taken.push(box);
    }
  });
  const last = area.buttonSpots.get(key);
  const freeAt = ({ box }: LineButtonSpot, spared: boolean) => {
    const clearance =
      LEGEND_CLEARANCE + (spared ? (box.bottom - box.top) / 2 : 0);
    return (
      box.left >= 0 &&
      box.right <= button.width &&
      !taken.some((other) => touchesWithin(box, other, clearance))
    );
  };
  const [best] = button.spots;
  if (best === undefined) {
    return null;
  }
  if (freeAt(best, last !== undefined && last !== best.name)) {
    return best;
  }
  const kept = button.spots.find((spot) => spot.name === last);
  if (kept !== undefined && freeAt(kept, false)) {
    return kept;
  }
  return (
    button.spots.find((spot) => freeAt(spot, true)) ??
    (last === null
      ? null
      : (button.spots.find((spot) => freeAt(spot, false)) ?? null))
  );
}

/**
 * Where each button placed in the draw going on in `area` goes now (`buttonPlace`), by label
 * key, kept for the next draw (`LegendArea.buttonSpots`); returns whether one of them now goes
 * elsewhere than the draw put it: a label that came in the draw after it was placed took its
 * room or left it.
 */
function settleButtons(area: LegendArea): boolean {
  let moved = false;
  const spots = new Map<string, string | null>();
  area.drawnButtons.forEach((button, key) => {
    const place = buttonPlace(area, key, button);
    spots.set(key, place?.name ?? null);
    if (!sameMaybeBox(place?.box, button.place?.box)) {
      moved = true;
    }
  });
  area.buttonSpots = spots;
  return moved;
}

/** The boxes of the other controls over the price pane of `area` (`setPaneControlBox`). */
function controlBoxes(area: LegendArea): PaneBox[] {
  return Array.from(area.controls.values());
}

/**
 * Places the label `key` of a draw with the current legend boxes (`place` gets its texts and
 * icons, then all it covers, then the pane buttons: `LegendBoxes`), then the boxes of the
 * position, order, alert and preview line labels where they are drawn next (`placeLineLabel`,
 * drawn over it), then the boxes of the other controls over the pane (`setPaneControlBox`),
 * then the legend's background boxes (`LegendBoxes.backgrounds`) and then the line labels in
 * their layers (`LineLabelLayers`: a label that the preview line labels may give way to is
 * placed with these instead), and keeps how it was placed, so a later legend, line label or
 * control change can tell whether the label must move. When the placed label asks the preview
 * line labels to give way to it (`PlacedLabel.previewsGiveWay`), they are placed again with its
 * box.
 */
export function placeClearOfLegend<P extends PlacedLabel>(
  chart: LegendAreaChart,
  key: string,
  place: (
    texts: readonly PaneBox[],
    covers: readonly PaneBox[],
    buttons: readonly PaneBox[],
    lines: readonly PaneBox[],
    controls: readonly PaneBox[],
    backgrounds: readonly PaneBox[],
    layers: LineLabelLayers
  ) => P
): P {
  const area = areaOf(chart);
  const placed = place(
    area.boxes.texts,
    area.boxes.covers,
    area.boxes.buttons,
    lineLabelBoxes(area),
    controlBoxes(area),
    area.boxes.backgrounds,
    lineLabelLayers(area)
  );
  const record: LabelRecord = {
    place: (legend, lines, controls, layers) =>
      place(
        legend.texts,
        legend.covers,
        legend.buttons,
        lines,
        controls,
        legend.backgrounds,
        layers
      ),
    box: placed.box,
    previewsGiveWay: placed.previewsGiveWay === true,
    round: area.round,
  };
  const before = giveWayBox(area.labels.get(key));
  const after = giveWayBox(record);
  if (
    before === null || after === null
      ? before !== after
      : !sameBox(before, after)
  ) {
    area.lineLayout = null;
  }
  area.labels.set(key, record);
  return placed;
}

/** Whether a line label of `area` would now be drawn elsewhere than its last draw put it. */
function lineLabelsMove(area: LegendArea): boolean {
  const placed = lineLayoutOf(area);
  return Array.from(area.lines.keys()).some(
    (key) => !sameMaybeBox(placed.get(key), area.drawnBoxes.get(key))
  );
}

/**
 * Whether a label of the last draw of `area` now takes another place: a label placed clear of
 * the legend (`placeClearOfLegend`), with the current legend boxes, the line labels where they
 * are drawn next (`lineLabelBoxes`) and in their layers (`lineLabelLayers`) and the current
 * controls (`controlBoxes`), or that now asks the preview line labels to give way to it or no
 * longer does; or a line label (`lineLabelsMove`). A label that the redraw asked for last time
 * did not place again is no longer drawn, so it is dropped, and the preview line labels no
 * longer give way to it. When a label moves, the chart must draw again: the next draw is a new
 * redraw round.
 */
function labelsMove(area: LegendArea): boolean {
  let moved = false;
  const lines = lineLabelBoxes(area);
  const layers = lineLabelLayers(area);
  const controls = controlBoxes(area);
  for (const [key, label] of area.labels) {
    if (label.round < area.round) {
      area.labels.delete(key);
      if (label.previewsGiveWay) {
        area.lineLayout = null;
      }
      continue;
    }
    const placed = label.place(area.boxes, lines, controls, layers);
    if (
      !sameBox(placed.box, label.box) ||
      (placed.previewsGiveWay === true) !== label.previewsGiveWay
    ) {
      moved = true;
    }
  }
  if (lineLabelsMove(area)) {
    moved = true;
  }
  if (moved) {
    area.round += 1;
  }
  return moved;
}

/**
 * Ends the draw going on in `area`: the line labels of overlays it did not draw are no longer
 * drawn, so they are dropped. The places the line labels and the buttons beside them took are
 * kept for the next draw (`LegendArea.places`, `settleButtons`). When a label drawn in it would
 * now take another place (a line label that came in the draw after another was drawn, or one of
 * an overlay that did not draw), a line drawn in it would now be drawn in other parts
 * (`linePartsMove`), a button placed in it would now go elsewhere (`settleButtons`), or a high or
 * low mark moves for a line label, the chart's subscribers are told (`subscribeLineLabelMoves`).
 */
function endLineDraw(area: LegendArea): void {
  const drawn = area.drawing;
  area.drawing = null;
  if (drawn === null) {
    return;
  }
  for (const key of Array.from(area.sources.keys())) {
    if (!drawn.has(key)) {
      area.sources.delete(key);
      setLineLabel(area, key, null);
    }
  }
  const layout = lineLayoutOf(area);
  const buttonsMoved = settleButtons(area);
  const stale =
    Array.from(area.given).some(
      ([key, box]) => !sameMaybeBox(box, layout.get(key))
    ) ||
    linePartsMove(area) ||
    buttonsMoved;
  area.given.clear();
  area.drawnLines.clear();
  area.drawnButtons.clear();
  area.places = freeLayoutOf(area).places;
  area.drawnBoxes = new Map(layout);
  linesChanged(area);
  if (labelsMove(area) || stale) {
    area.lineMoves.forEach((listener) => listener());
  }
}

/**
 * Where each line label of `area` goes in a draw on `pane`: every overlay drawn in the last draw
 * gives its label from its current data (`LineLabelSource`). The legend covers the line labels
 * keep clear of are measured again from the next legend measure when the pane's width changed.
 */
function collectLineLabels(area: LegendArea, pane: LineLabelPane): void {
  if (pane.width !== area.lineCoversWidth) {
    area.lineCoversWidth = pane.width;
    area.lineCovers = area.boxes.covers;
    area.resettle = true;
    linesChanged(area);
  }
  area.sources.forEach((source, key) => {
    setLineLabel(area, key, source(pane));
  });
}

/**
 * Starts a draw in `area` on `pane` (none for a draw started by a line alone): all its line
 * labels are placed at once, from their lines' current rows (`collectLineLabels`). The chart
 * draws all the price pane's overlays in one go, so the draw ends with the next microtask,
 * unless a label that comes again started a new one before.
 */
function beginLineDraw(
  area: LegendArea,
  pane: LineLabelPane | null
): Set<string> {
  const drawing = new Set<string>();
  area.drawing = drawing;
  if (pane !== null) {
    collectLineLabels(area, pane);
  }
  queueMicrotask(() => {
    if (area.drawing === drawing) {
      endLineDraw(area);
    }
  });
  return drawing;
}

/**
 * The keys of the line labels placed in the draw going on in `area` on `pane`, for the label
 * `key`. The chart draws all the price pane's overlays in one go, so a draw ends with the next
 * microtask, or when a label comes again: then a new draw starts.
 */
function lineDrawOf(
  area: LegendArea,
  key: string,
  pane: LineLabelPane
): Set<string> {
  if (area.drawing !== null && !area.drawing.has(key)) {
    return area.drawing;
  }
  endLineDraw(area);
  return beginLineDraw(area, pane);
}

/**
 * Places the line label `key` of an overlay's draw: a position, order or alert line's label on
 * its line (`placeOnLines`), or a preview ("SIM") line's label near its line (`previewBox`),
 * with all the chart's line labels of the draw placed at once from their lines' current rows,
 * and the line labels of the last draw where they were drawn then. `draw.label`: where it goes
 * on `draw.pane`; `draw.source` gives that again from the overlay's data, for the next draws.
 * `null` while it is not drawn: its line is outside the pane, it has no room on its line, or it
 * has no label (`draw.label` null); its line still is. Its box is the room it takes
 * (`settleLineLabel`), and its text is drawn `shift` px right of its own place. An overlay that
 * comes in a draw is placed after the others; when a label drawn before it in that draw then
 * takes another place, the draw asks the chart to draw again (`subscribeLineLabelMoves`).
 */
export function placeLineLabel(
  chart: LegendAreaChart,
  key: string,
  draw: LineLabelDraw
): PlacedLineLabel | null {
  const area = areaOf(chart);
  lineDrawOf(area, key, draw.pane).add(key);
  area.sources.set(key, draw.source);
  setLineLabel(area, key, draw.label);
  const room = draw.label === null ? undefined : area.lines.get(key);
  const box = room === undefined ? null : (lineLayoutOf(area).get(key) ?? null);
  area.given.set(key, box);
  return box === null || room === undefined
    ? null
    : { box, y: (box.top + box.bottom) / 2, shift: box.left - room.row.left };
}

/**
 * The parts of the line of the label `key` (`line`) that a draw draws, after its label is
 * placed (`placeLineLabel`; also when its label is not drawn): no line is drawn through another
 * line's label, which lies across it where its own line is within half a label row, or where a
 * preview ("SIM") label moved off its line. When the draw ends, a line that would then be drawn
 * in other parts asks the chart to draw again (`subscribeLineLabelMoves`). Empty when the labels
 * cover all of it.
 */
export function drawnLineParts(
  chart: LegendAreaChart,
  key: string,
  line: LabelledLine
): LinePart[] {
  const area = areaOf(chart);
  if (area.drawing === null) {
    beginLineDraw(area, null);
  }
  const parts = partsOf(area, key, line);
  area.drawnLines.set(key, { ...line, parts });
  return parts;
}

/**
 * The parts of the line of the label `key` (`line`) clear of the labels of the other lines that
 * move or hide for others (all but the fixed ones, `StackedLineLabel.fixed`): position, TP/SL,
 * alert and preview ("SIM") line labels, where they are drawn next (`lineLayoutOf`). So it runs
 * where the line is drawn (`drawnLineParts`) and also under the fixed labels of other lines. It
 * changes no draw. Empty when those labels cover all of it.
 */
export function linePartsClearOfMovingLabels(
  chart: LegendAreaChart,
  key: string,
  line: LabelledLine
): LinePart[] {
  const area = areaOf(chart);
  const moving: PaneBox[] = [];
  lineLayoutOf(area).forEach((box, other) => {
    if (other !== key && area.lines.get(other)?.fixed !== true) {
      moving.push(box);
    }
  });
  return linePartsClearOf(line.left, line.right, line.y, moving);
}

/**
 * Places a button shown beside the line label `key` of `chart` only at times (a position's TP/SL
 * button, while the pointer is on its line), after its label is placed (`placeLineLabel`): at
 * one of `button.spots` (its places beside the label where the label is drawn, best first) that
 * lies inside the pane and keeps clear of the legend covers and of every line label, keeping
 * the spot it took in the last draw while that is free (`buttonPlace`). The labels are placed
 * without it, so it never costs a label its place, and it never covers one; `null` when no spot
 * is free, so it is not drawn. When the draw ends and it would then go elsewhere (a label that
 * came in the draw after it was placed), the chart is asked to draw again
 * (`subscribeLineLabelMoves`).
 */
export function placeLineButton(
  chart: LegendAreaChart,
  key: string,
  button: LineButton
): LineButtonSpot | null {
  const area = areaOf(chart);
  if (area.drawing === null) {
    beginLineDraw(area, null);
  }
  const place = buttonPlace(area, key, button);
  area.drawnButtons.set(key, { ...button, place });
  return place;
}

/**
 * Drops the line label `key` of `chart`: its overlay is removed, so no draw places it again and
 * the other labels no longer keep clear of it. A draw that places no line label at all cannot
 * drop it. When a label of the last draw then takes another place, the chart's subscribers are
 * told (`subscribeLineLabelMoves`); during a draw, its end tells them.
 */
export function dropLineLabel(chart: LegendAreaChart, key: string): void {
  const area = areaOf(chart);
  const known = area.sources.delete(key);
  const drawn = area.lines.has(key);
  area.places.delete(key);
  area.drawnBoxes.delete(key);
  area.buttonSpots.delete(key);
  setLineLabel(area, key, null);
  if (!known && !drawn) {
    return;
  }
  linesChanged(area);
  if (area.drawing === null && labelsMove(area)) {
    area.lineMoves.forEach((listener) => listener());
  }
}

/**
 * Drops the label `key` of `chart` placed clear of the legend (`placeClearOfLegend`): its draw
 * no longer draws it, so the preview line labels no longer give way to it
 * (`PlacedLabel.previewsGiveWay`). When a label of the last draw then takes another place, the
 * chart's subscribers are told (`subscribeLineLabelMoves`); during a draw of the line labels,
 * its end tells them.
 */
export function dropPlacedLabel(chart: LegendAreaChart, key: string): void {
  const area = areaOf(chart);
  const label = area.labels.get(key);
  if (label === undefined) {
    return;
  }
  area.labels.delete(key);
  if (!label.previewsGiveWay) {
    return;
  }
  area.lineLayout = null;
  if (area.drawing === null && labelsMove(area)) {
    area.lineMoves.forEach((listener) => listener());
  }
}

/**
 * Calls `listener` when a label of the last draw of `chart` must take another place while the
 * legend stayed: a line label (`placeLineLabel`), or a high or low mark for a line label that
 * moved, came or went (`placeClearOfLegend`). The listener draws the chart again. Returns the
 * unsubscribe.
 */
export function subscribeLineLabelMoves(
  chart: LegendAreaChart,
  listener: () => void
): () => void {
  const { lineMoves } = areaOf(chart);
  lineMoves.add(listener);
  return () => {
    lineMoves.delete(listener);
  };
}

/**
 * All the price pane legend of `chart` lays over the canvas (`LegendBoxes.covers`), from its
 * last measure.
 */
export function legendCovers(chart: LegendAreaChart): readonly PaneBox[] {
  return areaOf(chart).boxes.covers;
}

/**
 * Calls `listener` whenever the price pane legend's boxes of `chart` change. Returns the
 * unsubscribe.
 */
export function subscribeLegendBoxes(
  chart: LegendAreaChart,
  listener: () => void
): () => void {
  const { listeners } = areaOf(chart);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Stores the price pane legend's boxes of `chart` and tells its subscribers when they changed
 * (`subscribeLegendBoxes`). The position, order and alert line labels keep clear of its covers
 * at their widest since its rows last changed (`settleCovers`). Returns whether a label of the
 * last draw now takes another place (a line label too, `placeLineLabel`): the caller then draws
 * the chart again. A label that the redraw asked for last time did not place again is no longer
 * drawn, so it is dropped.
 */
export function updateLegendBoxes(
  chart: LegendAreaChart,
  boxes: LegendBoxes
): boolean {
  const area = areaOf(chart);
  if (
    sameBoxes(area.boxes.texts, boxes.texts) &&
    sameBoxes(area.boxes.covers, boxes.covers) &&
    sameBoxes(area.boxes.buttons, boxes.buttons) &&
    sameBoxes(area.boxes.backgrounds, boxes.backgrounds)
  ) {
    return false;
  }
  area.boxes = boxes;
  area.lineCovers = area.resettle
    ? boxes.covers
    : settleCovers(area.lineCovers, boxes.covers);
  area.resettle = false;
  linesChanged(area);
  area.listeners.forEach((listener) => listener());
  return labelsMove(area);
}

/**
 * Stores the box of the control `key` of `chart` over the price pane, outside its legend (such
 * as the "Scroll to the most recent bar" button), in pane pixels; `null` while it is not shown.
 * The control is opaque HTML over the canvas, so the high and low marks keep clear of it
 * (`placeClearOfLegend`). Returns whether a label of the last draw now takes another place: the
 * caller then draws the chart again. A label that the redraw asked for last time did not place
 * again is no longer drawn, so it is dropped.
 */
export function setPaneControlBox(
  chart: LegendAreaChart,
  key: string,
  box: PaneBox | null
): boolean {
  const area = areaOf(chart);
  if (box === null) {
    if (!area.controls.delete(key)) {
      return false;
    }
  } else {
    const known = area.controls.get(key);
    if (known !== undefined && sameBox(known, box)) {
      return false;
    }
    area.controls.set(key, box);
  }
  return labelsMove(area);
}
