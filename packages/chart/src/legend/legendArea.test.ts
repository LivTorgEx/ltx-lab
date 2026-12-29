import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LEGEND_CLEARANCE,
  NO_LEGEND,
  bottomAboveLegend,
  clearOfLegend,
  drawnLineParts,
  dropLineLabel,
  dropPlacedLabel,
  legendCovers,
  linePartsClearOf,
  linePartsClearOfMovingLabels,
  placeClearOfLegend,
  placeLineButton,
  placeLineLabel,
  setPaneControlBox,
  stackLineLabels,
  subscribeLegendBoxes,
  subscribeLineLabelMoves,
  topBelowLegend,
  updateLegendBoxes,
  type LegendBoxes,
  type LineLabelLayers,
  type LineLabelPane,
  type PaneBox,
  type StackedLineLabel,
} from "./legendArea";
import {
  tradingActionPlaces,
  tradingLabelAnchor,
  tradingLineLayout,
  type TradingLineAlignment,
} from "../position/tradingLabels";

function box(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom };
}

/** A legend whose texts are `texts` and which covers no more than them (no pane buttons). */
function textLegend(...texts: PaneBox[]): LegendBoxes {
  return { texts, covers: texts, buttons: [], backgrounds: [] };
}

/** A label 40 px wide and 10 px high at the top of the pane, moved down under the legend. */
function topLabel(x: number) {
  return (legend: readonly PaneBox[]) => {
    const at = box(x, 4, x + 40, 14);
    const top = topBelowLegend(at, legend, 300) ?? at.top;
    return { box: { ...at, top, bottom: top + 10 } };
  };
}

test("a label touches a legend box closer than the clearance, not at the clearance", () => {
  const row = box(10, 10, 100, 24);
  assert.equal(clearOfLegend(box(100, 30, 140, 40), [row]), true);
  assert.equal(clearOfLegend(box(100, 25, 140, 35), [row]), false);
  assert.equal(
    clearOfLegend(box(100 + LEGEND_CLEARANCE, 12, 140, 22), [row]),
    true
  );
  assert.equal(clearOfLegend(box(101, 12, 140, 22), [row]), false);
  assert.equal(clearOfLegend(box(0, 0, 500, 500), []), true);
});

test("a label clear of the legend keeps its top; one under legend text moves under it", () => {
  const symbolRow = box(8, 4, 300, 20);
  const volumeRow = box(8, 22, 90, 38);
  // Right of the short volume row, under the symbol row: it moves under the symbol row only.
  assert.equal(
    topBelowLegend(box(120, 4, 160, 14), [symbolRow, volumeRow], 300),
    20 + LEGEND_CLEARANCE
  );
  // Under both rows: it moves under the lower one.
  assert.equal(
    topBelowLegend(box(40, 4, 80, 14), [volumeRow, symbolRow], 300),
    38 + LEGEND_CLEARANCE
  );
  // Right of every row: it stays.
  assert.equal(
    topBelowLegend(box(320, 4, 360, 14), [symbolRow, volumeRow], 300),
    4
  );
});

test("a label that would end below the pane under the legend has no place", () => {
  const rows = [box(8, 4, 300, 20), box(8, 22, 300, 38)];
  assert.equal(topBelowLegend(box(40, 4, 80, 14), rows, 50), 40);
  assert.equal(topBelowLegend(box(40, 4, 80, 14), rows, 49), null);
});

test("a label clear of the boxes keeps its bottom; one over a box at the pane's bottom moves above it", () => {
  const button = box(250, 268, 278, 296);
  const row = box(8, 240, 300, 256);
  // Left of the button: it stays.
  assert.equal(bottomAboveLegend(box(100, 286, 140, 296), [button]), 296);
  // Over the button: it moves above it.
  assert.equal(
    bottomAboveLegend(box(240, 286, 280, 296), [button]),
    268 - LEGEND_CLEARANCE
  );
  // Above the button it touches the row: it moves above the row too.
  assert.equal(
    bottomAboveLegend(box(240, 286, 280, 296), [button, row]),
    240 - LEGEND_CLEARANCE
  );
  // No room above them: no place.
  assert.equal(
    bottomAboveLegend(box(240, 286, 280, 296), [button, box(8, 8, 300, 256)]),
    null
  );
});

test("a legend change asks for a redraw only when a drawn label takes another place", () => {
  const chart = { id: "chart-1" };
  const row = box(8, 4, 100, 20);
  // Drawn before the legend is measured: at the top.
  assert.deepEqual(
    placeClearOfLegend(chart, "label", topLabel(60)).box,
    box(60, 4, 100, 14)
  );
  // The legend's row covers it: it moves, in the redraw.
  assert.equal(updateLegendBoxes(chart, textLegend(row)), true);
  assert.equal(
    placeClearOfLegend(chart, "label", topLabel(60)).box.top,
    20 + LEGEND_CLEARANCE
  );
  // The same boxes, or a change that leaves it where it is: no redraw.
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 100, 20))), false);
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 90, 20))), false);
  // The row moves away from it: it moves back up.
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 30, 20))), true);
});

test("a label the asked-for redraw did not draw again is dropped", () => {
  const chart = { id: "chart-2" };
  placeClearOfLegend(chart, "label", topLabel(60));
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 100, 20))), true);
  // The redraw drew no label (the forecast was removed): the next change drops it.
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 30, 20))), false);
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 100, 20))), false);
  // Labels of other charts are their own.
  const other = { id: "chart-3" };
  placeClearOfLegend(other, "label", topLabel(60));
  assert.equal(updateLegendBoxes(other, textLegend(box(8, 4, 100, 20))), true);
});

test("a label placed with all the legend covers keeps clear of them, the other labels of its texts", () => {
  const chart = { id: "chart-4" };
  const text = box(8, 4, 100, 20);
  /** The legend: the text, in a row from its left to `right` and down to `bottom`. */
  const legend = (right: number, bottom: number): LegendBoxes => ({
    texts: [text],
    covers: [text, box(8, 4, right, bottom)],
    buttons: [],
    backgrounds: [],
  });
  /** A label placed with all the legend covers. */
  const lineLabel = (_texts: readonly PaneBox[], covers: readonly PaneBox[]) =>
    topLabel(120)(covers);
  placeClearOfLegend(chart, "line", lineLabel);
  placeClearOfLegend(chart, "mark", topLabel(120));
  // Right of the text, in its row, which takes the pointer and has a background down to 40:
  // the label placed with the covers moves under the row, in the redraw; the other one stays.
  assert.equal(updateLegendBoxes(chart, legend(300, 40)), true);
  assert.equal(
    placeClearOfLegend(chart, "line", lineLabel).box.top,
    40 + LEGEND_CLEARANCE
  );
  assert.equal(placeClearOfLegend(chart, "mark", topLabel(120)).box.top, 4);
  // A cover change that moves no label: no redraw.
  assert.equal(updateLegendBoxes(chart, legend(310, 40)), false);
  // The row's background goes and the row ends at its text: that label moves back up.
  assert.equal(updateLegendBoxes(chart, legend(100, 20)), true);
});

test("bug 00222: a label placed with the pane buttons moves under them, the other labels of its texts stay", () => {
  const chart = { id: "chart-8" };
  const text = box(8, 4, 100, 20);
  /** The pane buttons at the row's right end, over a label at 140. */
  const buttons = box(130, 4, 228, 42);
  /** A label placed, as the high and low marks are, with the texts and the pane buttons. */
  const markLabel = (
    texts: readonly PaneBox[],
    _covers: readonly PaneBox[],
    paneButtons: readonly PaneBox[]
  ) => topLabel(140)([...texts, ...paneButtons]);
  placeClearOfLegend(chart, "mark", markLabel);
  placeClearOfLegend(chart, "fill", topLabel(140));
  // The buttons come beside the legend: the mark moves under them, in the redraw.
  assert.equal(
    updateLegendBoxes(chart, {
      texts: [text],
      covers: [text, buttons],
      buttons: [buttons],
      backgrounds: [],
    }),
    true
  );
  assert.equal(
    placeClearOfLegend(chart, "mark", markLabel).box.top,
    42 + LEGEND_CLEARANCE
  );
  assert.equal(placeClearOfLegend(chart, "fill", topLabel(140)).box.top, 4);
  // Buttons Hidden: the mark moves back up.
  assert.equal(updateLegendBoxes(chart, textLegend(text)), true);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 4);
});

test("a legend change tells its subscribers and gives its new covers; the same boxes tell none", () => {
  const chart = { id: "chart-5" };
  let changes = 0;
  const unsubscribe = subscribeLegendBoxes(chart, () => {
    changes += 1;
  });
  assert.deepEqual(legendCovers(chart), []);
  const row = box(8, 4, 100, 20);
  updateLegendBoxes(chart, textLegend(row));
  updateLegendBoxes(chart, textLegend(box(8, 4, 100, 20)));
  assert.equal(changes, 1);
  assert.deepEqual(legendCovers(chart), [row]);
  // The pane buttons show beside the row: a new cover.
  const buttons = box(140, 4, 228, 32);
  updateLegendBoxes(chart, {
    texts: [row],
    covers: [row, buttons],
    buttons: [buttons],
    backgrounds: [],
  });
  assert.equal(changes, 2);
  assert.deepEqual(legendCovers(chart), [row, buttons]);
  // Other charts are their own.
  updateLegendBoxes({ id: "chart-6" }, textLegend(box(8, 4, 30, 20)));
  assert.equal(changes, 2);
  unsubscribe();
  updateLegendBoxes(chart, textLegend(box(8, 4, 30, 20)));
  assert.equal(changes, 2);
});

/** The price pane legend's texts in a 716 px wide pane: its symbol row (two lines), its Vol row. */
const LEGEND_TEXTS = [
  { left: 8, top: 4, right: 300, bottom: 20 },
  { left: 8, top: 22, right: 140, bottom: 38 },
  { left: 8, top: 42, right: 26, bottom: 58 },
  { left: 116, top: 42, right: 160, bottom: 58 },
];
/** The legend's rows, which take the pointer, and its collapse chevron. */
const LEGEND_ROWS = [
  { left: 8, top: 4, right: 626, bottom: 40 },
  { left: 8, top: 42, right: 160, bottom: 58 },
  { left: 8, top: 60, right: 28, bottom: 80 },
];
/** The rows' block with Status line Background on. */
const LEGEND_BACKGROUND = { left: 8, top: 4, right: 626, bottom: 58 };
/** All that legend covers (`LegendBoxes.covers`). */
const LEGEND = [...LEGEND_TEXTS, ...LEGEND_ROWS, LEGEND_BACKGROUND];
/** That legend with Status line Background on. */
const FULL_LEGEND: LegendBoxes = {
  texts: LEGEND_TEXTS,
  covers: LEGEND,
  buttons: [],
  backgrounds: [LEGEND_BACKGROUND],
};
/** That pane's width (the price axis starts there) and height. */
const PANE_WIDTH = 716;
const PANE_HEIGHT = 377;

/** A label box from `left` to `right` on the row `y`, `height` px tall. */
function rowBox(left: number, right: number, y: number, height: number) {
  return { left, top: y - height / 2, right, bottom: y + height / 2 };
}

/**
 * A position, order or alert line's label in that pane, 22 px tall (an order's or alert's with
 * its button), from `left` to `right` on its line's row `y`; `extra` changes the rest. An order's
 * label here is a TP/SL line's, which moves sideways where it would touch another; an open or
 * trigger order's is fixed at its own place (`orderAt`).
 */
function onLine(
  left: number,
  right: number,
  y: number,
  extra: Partial<StackedLineLabel> = {}
): StackedLineLabel {
  return {
    row: rowBox(left, right, y, 22),
    height: PANE_HEIGHT,
    width: PANE_WIDTH,
    ...extra,
  };
}

/** Where a line label is drawn with no other line label. */
function placeAlone(label: StackedLineLabel, covers: readonly PaneBox[]) {
  return stackLineLabels(new Map([["label", label]]), covers).get("label");
}

test("a position, order or alert label under the legend moves sideways along its line past it; without room there it is not drawn", () => {
  // A position label at 20 % on a line under the symbol row, 158 px wide: right of the row
  // (626 px) the pane has 90 px left, and left of it none, so it is not drawn; its line is.
  assert.equal(
    placeAlone(onLine(143, 301, 8, { row: rowBox(143, 301, 8, 18) }), LEGEND),
    undefined
  );
  // A 60 px label there goes right of the row, half its row clear of it, on its line's row
  // (inside the pane: the line is 8 px under the pane's top).
  assert.deepEqual(
    placeAlone(onLine(143, 203, 8, { row: rowBox(143, 203, 8, 18) }), LEGEND),
    box(637, 0, 697, 18)
  );
  // An alert label with its delete button on a line at the Vol row, right of the Vol value: in
  // the rows' background it would be dimmed, and the background leaves no room on its line.
  assert.equal(placeAlone(onLine(170, 485, 50), LEGEND), undefined);
  // Without a background, right of the Vol row and under the symbol row, it keeps its place.
  const besideVol = onLine(170, 485, 51, { row: rowBox(170, 485, 51, 18) });
  assert.deepEqual(
    placeAlone(besideVol, [...LEGEND_TEXTS, ...LEGEND_ROWS]),
    besideVol.row
  );
});

test("a line label's middle is on its line; near the pane's top or bottom edge it lies whole inside, out of the pane it is not drawn", () => {
  // Lower in the pane, or right of every legend row: on its line. On a line 8 px under the
  // pane's top, the row would start 1 px above the pane, so it starts at the pane's top.
  const lower = onLine(143, 301, 200, { row: rowBox(143, 301, 200, 18) });
  assert.deepEqual(placeAlone(lower, LEGEND), lower.row);
  const right = onLine(640, 700, 8, { row: rowBox(640, 700, 8, 18) });
  assert.deepEqual(placeAlone(right, LEGEND), box(640, 0, 700, 18));
  // The line just above the pane: its label does not come into view without it.
  assert.equal(placeAlone(onLine(143, 301, -4), LEGEND), undefined);
  // A pane shorter than the label: it keeps its line's row.
  assert.deepEqual(
    placeAlone(onLine(116, 317, 8, { height: 15 }), []),
    box(116, -3, 317, 19)
  );
  // A TP/SL line 3 px above the pane's bottom and an alert line on the pane's bottom edge,
  // apart: each label moves up until it ends at the bottom edge; the lines stay.
  const atBottom = stackLineLabels(
    new Map([
      ["order", onLine(52, 250, 374)],
      ["alert", onLine(400, 560, 377, { kind: "alert" })],
    ]),
    LEGEND
  );
  assert.deepEqual(atBottom.get("order"), box(52, 355, 250, 377));
  assert.deepEqual(atBottom.get("alert"), box(400, 355, 560, 377));
  // Two TP/SL lines 2 px apart near the bottom: side by side, both whole; the higher line's
  // label at its own place.
  const sideBySide = stackLineLabels(
    new Map([
      ["low", onLine(52, 250, 372)],
      ["high", onLine(52, 250, 370)],
    ]),
    LEGEND
  );
  assert.deepEqual(sideBySide.get("high"), box(52, 355, 250, 377));
  assert.deepEqual(sideBySide.get("low"), box(263, 355, 461, 377));
  // A line 3 px under the pane's bottom: its label is not drawn, and the label of a line just
  // inside the pane does not keep clear of it.
  const placed = stackLineLabels(
    new Map([
      ["out", onLine(52, 250, 380)],
      ["in", onLine(52, 250, 368)],
    ]),
    LEGEND
  );
  assert.equal(placed.has("out"), false);
  assert.deepEqual(placed.get("in"), box(52, 355, 250, 377));
});

/** The pane buttons beside that legend, at the right end of the pane's top row. */
const PANE_BUTTONS = { left: 634, top: 4, right: 712, bottom: 28 };

test("a line label keeps clear of the pane buttons beside or under the legend: sideways where its line has room, else it is not drawn", () => {
  // A right-aligned order or position label right of every legend row, on a line at the pane
  // buttons: a click there goes to the buttons, and its line has no room left of them.
  const right = onLine(640, 700, 8, { row: rowBox(640, 700, 8, 18) });
  assert.equal(placeAlone(right, [...LEGEND, PANE_BUTTONS]), undefined);
  // A 306 px wide pane: the pane buttons wrap under the legend, at its right end. A label on
  // a line at their row moves left of them; one too wide for that is not drawn.
  const narrow = [
    { left: 8, top: 4, right: 300, bottom: 40 },
    { left: 8, top: 42, right: 160, bottom: 58 },
    { left: 8, top: 60, right: 28, bottom: 80 },
    { left: 224, top: 84, right: 302, bottom: 108 },
  ];
  const inNarrow = (left: number, right: number) =>
    onLine(left, right, 96, { width: 306 });
  assert.deepEqual(
    placeAlone(inNarrow(180, 240), narrow),
    box(151, 85, 211, 107)
  );
  assert.equal(placeAlone(inNarrow(52, 280), narrow), undefined);
  // Left of the buttons, under the legend, it keeps its place.
  const leftOfButtons = inNarrow(52, 200);
  assert.deepEqual(placeAlone(leftOfButtons, narrow), leftOfButtons.row);
});

test("labels of lines within a row of each other: the later one moves sideways along its line, each middle on its line", () => {
  // A TP/SL line and an alert line a pixel apart in the middle of the pane: the TP/SL label
  // keeps its own place, and the alert's goes right of it, half its row clear of it.
  const near = stackLineLabels(
    new Map([
      ["alert", onLine(220, 450, 175, { kind: "alert" })],
      ["order", onLine(116, 317, 176)],
    ]),
    LEGEND
  );
  assert.deepEqual(near.get("order"), rowBox(116, 317, 176, 22));
  assert.deepEqual(near.get("alert"), rowBox(330, 560, 175, 22));
  // Placed for the first time, a position's label goes first, then the TP/SL lines', then the
  // alerts'; on one row, by their keys.
  const first = stackLineLabels(
    new Map([
      ["order", onLine(116, 317, 200)],
      ["position", onLine(116, 317, 205, { kind: "position" })],
    ]),
    LEGEND
  );
  assert.deepEqual(first.get("position"), rowBox(116, 317, 205, 22));
  assert.deepEqual(first.get("order"), rowBox(330, 531, 200, 22));
  const same = stackLineLabels(
    new Map([
      ["b", onLine(116, 317, 200)],
      ["a", onLine(116, 317, 200)],
    ]),
    LEGEND
  );
  assert.deepEqual(same.get("a"), rowBox(116, 317, 200, 22));
  assert.deepEqual(same.get("b"), rowBox(330, 531, 200, 22));
  // A third one on that row has no room left on its line: it is not drawn.
  const three = stackLineLabels(
    new Map([
      ["a", onLine(116, 317, 200)],
      ["b", onLine(116, 317, 200)],
      ["c", onLine(116, 317, 200)],
    ]),
    LEGEND
  );
  assert.equal(three.has("c"), false);
  // Labels on one row that do not run into each other keep their places.
  const apart = stackLineLabels(
    new Map([
      ["order", onLine(52, 250, 200)],
      ["alert", onLine(400, 560, 200, { kind: "alert" })],
    ]),
    LEGEND
  );
  assert.deepEqual(apart.get("order"), rowBox(52, 250, 200, 22));
  assert.deepEqual(apart.get("alert"), rowBox(400, 560, 200, 22));
});

/**
 * An open or trigger order line's label in that pane, 22 px tall with its cancel button, from
 * `left` to `right` on its line's row `y`: fixed at its own place (`StackedLineLabel.fixed`).
 */
function orderAt(
  left: number,
  right: number,
  y: number,
  extra: Partial<StackedLineLabel> = {}
): StackedLineLabel {
  return onLine(left, right, y, { fixed: true, ...extra });
}

test("an open or trigger order's label stays at its own place on its line: labels 0 to 10 px apart overlap, the legend and the pane buttons lie over it, and the labels that move keep clear of it", () => {
  // Four order lines 0, 3 and 10 px apart: each label at its own place, over each other.
  const close = stackLineLabels(
    new Map([
      ["a", orderAt(116, 317, 200)],
      ["b", orderAt(116, 317, 200)],
      ["c", orderAt(116, 317, 203)],
      ["d", orderAt(116, 317, 210)],
    ]),
    LEGEND
  );
  assert.deepEqual(Object.fromEntries(close), {
    a: rowBox(116, 317, 200, 22),
    b: rowBox(116, 317, 200, 22),
    c: rowBox(116, 317, 203, 22),
    d: rowBox(116, 317, 210, 22),
  });
  // In the legend's rows, and at the pane buttons, it keeps its place: they lie over it.
  assert.deepEqual(
    placeAlone(orderAt(170, 485, 50), LEGEND),
    rowBox(170, 485, 50, 22)
  );
  assert.deepEqual(
    placeAlone(orderAt(640, 700, 16), [...LEGEND, PANE_BUTTONS]),
    rowBox(640, 700, 16, 22)
  );
  // Near the pane's top edge it lies whole inside the pane, as every line label does.
  assert.deepEqual(
    placeAlone(orderAt(143, 301, 8), LEGEND),
    box(143, 0, 301, 22)
  );
  // A 300 px wide tile: it ends at the price axis. A 150 px one: it starts at the pane's left
  // edge, still drawn.
  assert.deepEqual(
    placeAlone(orderAt(116, 317, 200, { width: 300 }), []),
    rowBox(99, 300, 200, 22)
  );
  assert.deepEqual(
    placeAlone(orderAt(116, 317, 200, { width: 150 }), []),
    rowBox(0, 201, 200, 22)
  );
  // A position line 2 px and a TP/SL line 5 px under the order line: their labels keep clear of
  // the order's, sideways along their lines, the position's first; the order's keeps its place.
  const beside = stackLineLabels(
    new Map<string, StackedLineLabel>([
      ["tpsl", onLine(116, 317, 205)],
      ["position", positionAt(116, 202)],
      ["order", orderAt(116, 317, 200)],
    ]),
    LEGEND
  );
  assert.deepEqual(Object.fromEntries(beside), {
    order: rowBox(116, 317, 200, 22),
    position: rowBox(329, 487, 202, 20),
    tpsl: rowBox(500, 701, 205, 22),
  });
});

/**
 * A live position's label, 20 px tall and `labelWidth` wide from `left`, on its line's row `y`
 * in a pane `paneWidth` wide.
 */
function positionAt(
  left: number,
  y: number,
  labelWidth = 158,
  paneWidth = PANE_WIDTH
): StackedLineLabel {
  return onLine(left, left + labelWidth, y, {
    row: rowBox(left, left + labelWidth, y, 20),
    kind: "position",
    width: paneWidth,
  });
}

/** Lets the microtasks queued so far run: a draw of the chart's line labels ends. */
function drawEnds(): Promise<void> {
  return Promise.resolve();
}

/** The price pane of the test charts' draws; the test lines' labels do not read it. */
const PANE: LineLabelPane = {
  width: PANE_WIDTH,
  height: PANE_HEIGHT,
  toPixel: () => 0,
};

/**
 * A chart whose line overlays place their labels as the trading overlays do
 * (`placeLineLabel`): each line's label is where `lines` puts it now, which is what its source
 * gives. `asked.redraws` counts the redraws the chart is asked for.
 */
function lineChart(id: string, legend: LegendBoxes = NO_LEGEND) {
  const chart = { id };
  const lines = new Map<string, StackedLineLabel | null>();
  const asked = { redraws: 0 };
  subscribeLineLabelMoves(chart, () => {
    asked.redraws += 1;
  });
  updateLegendBoxes(chart, legend);
  /** The overlay of the line `key` draws on `pane`: where its label is drawn. */
  const draw = (key: string, pane: LineLabelPane = PANE) =>
    placeLineLabel(chart, key, {
      pane,
      label: lines.get(key) ?? null,
      source: () => lines.get(key) ?? null,
    });
  /**
   * A draw of the chart: its line overlays in the order `keys`. Where each label is drawn (the
   * left edge of its box and its row), `null` for one that is not.
   */
  const frame = async (keys: readonly string[], pane: LineLabelPane = PANE) => {
    const drawn: Record<string, { left: number; y: number } | null> = {};
    keys.forEach((key) => {
      const placed = draw(key, pane);
      drawn[key] =
        placed === null ? null : { left: placed.box.left, y: placed.y };
    });
    await drawEnds();
    return drawn;
  };
  return { chart, lines, asked, draw, frame };
}

/**
 * A draw of the chart `on` (`lineChart`) on `pane`, its line overlays in the order `keys`, with
 * the TP/SL button of its line "position" shown, 38 px wide and 20 px tall, beside its label by
 * the Label alignment `alignment` (`tradingActionPlaces`), placed as the position overlay places
 * it (`placeLineButton`): the left edge of each label and of the button (`null`: not drawn).
 */
async function frameWithButton(
  on: ReturnType<typeof lineChart>,
  alignment: TradingLineAlignment,
  keys: readonly string[],
  pane: LineLabelPane = PANE
): Promise<Record<string, number | null>> {
  const drawn: Record<string, number | null> = {};
  let button: number | null = null;
  for (const key of keys) {
    const placed = on.draw(key, pane);
    drawn[key] = placed?.box.left ?? null;
    const label = on.lines.get(key);
    if (key === "position" && placed !== null && label != null) {
      const y = (label.row.top + label.row.bottom) / 2;
      const spots = tradingActionPlaces(
        pane.width,
        placed.box.left,
        placed.box.right - placed.box.left,
        alignment,
        38
      ).map(({ side, x }) => ({ name: side, box: rowBox(x, x + 38, y, 20) }));
      button =
        placeLineButton(on.chart, key, { width: pane.width, spots })?.box
          .left ?? null;
    }
  }
  await drawEnds();
  return { ...drawn, button };
}

/**
 * `frameWithButton` once the labels drawn for the first time have settled: the draw that draws
 * them first places each new line after the ones drawn before it in that draw, and asks for a
 * redraw (`subscribeLineLabelMoves`).
 */
async function settledWithButton(
  on: ReturnType<typeof lineChart>,
  alignment: TradingLineAlignment,
  keys: readonly string[],
  pane: LineLabelPane = PANE
): Promise<Record<string, number | null>> {
  await frameWithButton(on, alignment, keys, pane);
  return frameWithButton(on, alignment, keys, pane);
}

test("a position's TP/SL button takes the room the labels leave beside its label: it covers no label, costs none its place, and without room it is not drawn", async () => {
  // Left alignment, alone: the label at 20 %, the button at 55 % of the pane.
  const alone = lineChart("chart-button-alone");
  alone.lines.set("position", positionAt(143, 200));
  assert.deepEqual(await frameWithButton(alone, "left", ["position"]), {
    position: 143,
    button: 393.8,
  });
  // Order lines 7 px over and 5 px under the position line: the labels go side by side on their
  // lines as without the button, and the button, which has no room at 55 % nor right after the
  // label, goes right before it.
  const crowded = (id: string) => {
    const on = lineChart(id);
    on.lines.set("position", positionAt(143, 200));
    on.lines.set("over", onLine(122, 317, 193));
    on.lines.set("under", onLine(122, 317, 205));
    return on;
  };
  const keys = ["over", "under", "position"];
  assert.deepEqual(
    await settledWithButton(crowded("chart-button-crowded"), "left", keys),
    { over: 314, under: 511, position: 143, button: 101 }
  );
  const off = crowded("chart-button-crowded-off");
  await off.frame(keys);
  const noButton = await off.frame(keys);
  assert.deepEqual(
    [noButton.over?.left, noButton.under?.left, noButton.position?.left],
    [314, 511, 143]
  );
  // A 640 px tile, the position line in the legend's rows: its label goes right of them, and
  // the button right after it, both in the pane.
  const tile = lineChart("chart-button-tile", textLegend(box(0, 0, 400, 40)));
  const tilePane: LineLabelPane = { ...PANE, width: 640 };
  tile.lines.set("position", positionAt(128, 20, 170, 640));
  assert.deepEqual(
    await frameWithButton(tile, "left", ["position"], tilePane),
    { position: 412, button: 586 }
  );
  // Center: an order line 5 px under goes right of the label, so the button goes before it.
  const center = lineChart("chart-button-center");
  center.lines.set("position", positionAt(279, 200));
  center.lines.set("order", onLine(250, 445, 205));
  assert.deepEqual(
    await settledWithButton(center, "center", ["order", "position"]),
    { order: 450, position: 279, button: 237 }
  );
  // Right: the order's label goes left of the label at the price axis, and the button has no
  // room on either side: it is not drawn, and the order's label keeps its place.
  const right = lineChart("chart-button-right");
  right.lines.set("position", positionAt(558, 200));
  right.lines.set("order", onLine(521, 716, 205));
  assert.deepEqual(
    await settledWithButton(right, "right", ["order", "position"]),
    { order: 350, position: 558, button: null }
  );
  // A line that comes in a draw after the button was placed takes its room: the draw asks for
  // a redraw, which places the button where there is room.
  const comes = lineChart("chart-button-comes");
  comes.lines.set("position", positionAt(143, 200));
  assert.equal(
    (await frameWithButton(comes, "left", ["position"])).button,
    393.8
  );
  comes.lines.set("order", onLine(122, 317, 193));
  assert.deepEqual(
    await frameWithButton(comes, "left", ["position", "order"]),
    { position: 143, order: 314, button: 393.8 }
  );
  assert.equal(comes.asked.redraws, 1);
  assert.deepEqual(
    await frameWithButton(comes, "left", ["position", "order"]),
    { position: 143, order: 314, button: 101 }
  );
  assert.equal(comes.asked.redraws, 1);
});

/**
 * A live position's label as its overlay gives it (`positionLine`): its text `textWidth` wide and
 * 20 px tall at its Label alignment place (`tradingLineLayout`) on its line's row `y`, in a pane
 * `paneWidth` wide, its own place staying at its anchor while its P&L text changes width
 * (`tradingLabelAnchor`).
 */
function livePositionAt(
  alignment: TradingLineAlignment,
  y: number,
  textWidth: number,
  paneWidth = PANE_WIDTH
): StackedLineLabel {
  const { labelX } = tradingLineLayout(
    paneWidth,
    textWidth,
    { extendLeft: false, alignment },
    38
  );
  return {
    ...positionAt(labelX, y, textWidth, paneWidth),
    anchor: tradingLabelAnchor(paneWidth, alignment),
  };
}

/**
 * Where the overlay of the line "position" of `on` (`lineChart`) draws its text in a draw on
 * `pane` whose line overlays are `keys`, its text `textWidth` wide (`PlacedLineLabel.shift`):
 * its left and right edges, and where each label's box is (its left edge; `null`: not drawn).
 */
async function textFrame(
  on: ReturnType<typeof lineChart>,
  keys: readonly string[],
  textWidth: number,
  pane: LineLabelPane
): Promise<{
  text: [number, number] | null;
  boxes: Record<string, number | null>;
}> {
  const boxes: Record<string, number | null> = {};
  let text: [number, number] | null = null;
  for (const key of keys) {
    const placed = on.draw(key, pane);
    boxes[key] = placed?.box.left ?? null;
    const label = on.lines.get(key);
    if (key === "position" && placed !== null && label != null) {
      const left = label.row.left + placed.shift;
      text = [left, left + textWidth];
    }
  }
  await drawEnds();
  return { text, boxes };
}

test("a live position's label keeps the room of its widest P&L text, so a price tick that changes the text's width moves, hides or shows no label, the position's included", async () => {
  // A 450 px tile, Left: the P&L text comes and goes with the ticks (110 or 160 px), and an order
  // line is 6 px under the position line.
  const tile: LineLabelPane = { ...PANE, width: 450 };
  const left = lineChart("chart-pnl-left");
  left.lines.set("order", onLine(69, 290, 206, { width: 450 }));
  const leftTick = (textWidth: number) => {
    left.lines.set("position", livePositionAt("left", 200, textWidth, 450));
    return textFrame(left, ["order", "position"], textWidth, tile);
  };
  await leftTick(110);
  // The narrow text first: the order's label goes right of the position's, on its line.
  assert.deepEqual(await leftTick(110), {
    text: [90, 200],
    boxes: { order: 213, position: 90 },
  });
  // The wide text takes that room: the order's label has none left on its line, and hides. The
  // narrow text that comes back on the next tick does not show it again, nor any later tick.
  for (const textWidth of [160, 110, 160, 110, 110, 160, 110]) {
    assert.deepEqual(
      await leftTick(textWidth),
      { text: [90, 90 + textWidth], boxes: { order: null, position: 90 } },
      String(textWidth)
    );
  }
  // A 330 px phone pane, Right: the text ends at the price axis whatever its width, its room
  // is that of its widest text, and the order's label, left of it, keeps its place.
  const phone: LineLabelPane = { ...PANE, width: 330 };
  const right = lineChart("chart-pnl-right");
  right.lines.set("order", onLine(149, 330, 206, { width: 330 }));
  const rightTick = (textWidth: number) => {
    right.lines.set("position", livePositionAt("right", 200, textWidth, 330));
    return textFrame(right, ["order", "position"], textWidth, phone);
  };
  await rightTick(100);
  await rightTick(150);
  for (const textWidth of [100, 150, 100, 100, 150]) {
    assert.deepEqual(
      await rightTick(textWidth),
      { text: [330 - textWidth, 330], boxes: { order: null, position: 180 } },
      String(textWidth)
    );
  }
  // The order line was there before the position opened: the position's label, placed after it,
  // goes right of it while its text is narrow, and once the wide text has no room on its line
  // it stays hidden on every tick, its line still drawn.
  const late = lineChart("chart-pnl-late");
  late.lines.set("order", onLine(69, 290, 206, { width: 450 }));
  await late.frame(["order"], tile);
  const lateTick = (textWidth: number) => {
    late.lines.set("position", livePositionAt("left", 200, textWidth, 450));
    return textFrame(late, ["order", "position"], textWidth, tile);
  };
  await lateTick(110);
  assert.deepEqual(await lateTick(110), {
    text: [302, 412],
    boxes: { order: 69, position: 302 },
  });
  for (const textWidth of [160, 110, 160, 110]) {
    assert.deepEqual(
      await lateTick(textWidth),
      { text: null, boxes: { order: 69, position: null } },
      String(textWidth)
    );
  }
  // Moved sideways along its line, a Right-aligned label's text still ends at the right of its
  // room, as it ends at the price axis at its own place.
  const wide = lineChart("chart-pnl-moved");
  const widePane: LineLabelPane = { ...PANE, width: 1300 };
  wide.lines.set("order", onLine(1079, 1300, 206, { width: 1300 }));
  await wide.frame(["order"], widePane);
  const wideTick = (textWidth: number) => {
    wide.lines.set("position", livePositionAt("right", 200, textWidth, 1300));
    return textFrame(wide, ["order", "position"], textWidth, widePane);
  };
  await wideTick(160);
  for (const textWidth of [160, 110, 160]) {
    assert.deepEqual(
      await wideTick(textWidth),
      {
        text: [1067 - textWidth, 1067],
        boxes: { order: 1079, position: 907 },
      },
      String(textWidth)
    );
  }
  assert.equal(left.asked.redraws + right.asked.redraws, 2);
});

test("the TP/SL button keeps its side while it has room there: a price tick that changes the position text's width moves, hides or shows it not, and a line moving by less than half its row does not move it back and forth", async () => {
  // A 640 px tile, Left: the P&L text 110 or 160 px wide, an order line 6 px under the position
  // line. The order's label goes right of the position's widest text once, and the button,
  // hovered, stays right before the label on every tick.
  const tile: LineLabelPane = { ...PANE, width: 640 };
  const left = lineChart("chart-button-ticks-left");
  left.lines.set("order", onLine(107, 328, 206, { width: 640 }));
  const leftTick = (textWidth: number) => {
    left.lines.set("position", livePositionAt("left", 200, textWidth, 640));
    return frameWithButton(left, "left", ["order", "position"], tile);
  };
  await leftTick(110);
  await leftTick(160);
  for (const textWidth of [110, 160, 110, 110, 160, 110]) {
    assert.deepEqual(
      await leftTick(textWidth),
      { order: 301, position: 128, button: 86 },
      String(textWidth)
    );
  }
  // A 1300 px pane, Right, an alert's label left of the position's: the button stays right
  // before the room of the widest text on every tick.
  const widePane: LineLabelPane = { ...PANE, width: 1300 };
  const rightTicks = async (alertRight: number) => {
    const right = lineChart(`chart-button-ticks-right-${alertRight}`);
    right.lines.set(
      "alert",
      onLine(900, alertRight, 206, { kind: "alert", width: 1300 })
    );
    const drawn: (number | null)[] = [];
    for (const textWidth of [160, 110, 160, 110, 110, 160]) {
      right.lines.set(
        "position",
        livePositionAt("right", 200, textWidth, 1300)
      );
      const frame = await frameWithButton(
        right,
        "right",
        ["alert", "position"],
        widePane
      );
      assert.deepEqual(
        [frame.alert, frame.position],
        [900, 1140],
        String(textWidth)
      );
      drawn.push(frame.button ?? null);
    }
    return drawn;
  };
  assert.deepEqual(
    await rightTicks(1080),
    [1098, 1098, 1098, 1098, 1098, 1098]
  );
  // With the alert's label closer, the room before the widest text is taken: the button is not
  // drawn, on any tick (after it has no room on the other side either).
  assert.deepEqual(await rightTicks(1120), [
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  // Zooming moves an alert line onto the button's row at 55 % and back: the button goes right
  // after the label once, and goes back to 55 % only when the alert's label is half its row
  // farther than where they touch.
  const zoom = lineChart("chart-button-zoom");
  zoom.lines.set("position", positionAt(143, 200));
  const zoomFrame = async (alertY: number) => {
    zoom.lines.set("alert", onLine(380, 560, alertY, { kind: "alert" }));
    return frameWithButton(zoom, "left", ["alert", "position"]);
  };
  const steps: [number, number][] = [
    [240, 393.8],
    [222, 305],
    [226, 305],
    [222, 305],
    [230, 305],
    [234, 393.8],
    [226, 393.8],
    [230, 393.8],
  ];
  for (const [alertY, button] of steps) {
    assert.deepEqual(
      await zoomFrame(alertY),
      { alert: 380, position: 143, button },
      String(alertY)
    );
  }
  assert.equal(zoom.asked.redraws, 0);
});

test("each draw places all the line labels from their lines' current rows, in whichever order the chart draws them", async () => {
  const { chart, lines, asked, frame } = lineChart("chart-7", FULL_LEGEND);
  // Two order lines 10 px apart: the higher line's label at its own place, the other one right
  // of it on its own line, in either draw order, with no redraw.
  lines.set("a", onLine(116, 317, 200));
  lines.set("b", onLine(116, 317, 210));
  const placed = { a: { left: 116, y: 200 }, b: { left: 330, y: 210 } };
  assert.deepEqual(await frame(["a", "b"]), placed);
  assert.deepEqual(await frame(["b", "a"]), placed);
  assert.deepEqual(await frame(["a", "b"]), placed);
  assert.equal(asked.redraws, 0);
  // Line b moves away, then onto a's row, each time before a draw that draws a first: a's
  // label is placed with b's new row at once, so no draw is drawn again.
  lines.set("b", onLine(116, 317, 300));
  assert.deepEqual(await frame(["a", "b"]), {
    a: { left: 116, y: 200 },
    b: { left: 116, y: 300 },
  });
  lines.set("b", onLine(116, 317, 201));
  assert.deepEqual(await frame(["a", "b"]), {
    a: { left: 116, y: 200 },
    b: { left: 330, y: 201 },
  });
  assert.equal(asked.redraws, 0);
  // A line in the legend's rows has no room on its line: only its line is drawn. Without the
  // legend, the redraw the legend asks for draws its label on its line.
  lines.set("c", onLine(116, 317, 30));
  assert.equal((await frame(["a", "b", "c"])).c, null);
  assert.equal(updateLegendBoxes(chart, NO_LEGEND), true);
  assert.deepEqual((await frame(["c", "b", "a"])).c, { left: 116, y: 30 });
  assert.equal(asked.redraws, 0);
});

test("lines that come together move a label sideways once; it goes back only when its own place is free by half its row more", async () => {
  const { lines, asked, frame } = lineChart("chart-zoom", FULL_LEGEND);
  const draw = () => frame(["a", "b"]);
  lines.set("a", onLine(116, 317, 200));
  // Line b 26 px under a: both at their own places.
  lines.set("b", onLine(116, 317, 226));
  assert.deepEqual((await draw()).b, { left: 116, y: 226 });
  // Zooming brings them within a label row and the clearance (b 22 px under a): b moves right
  // of a, on its line.
  lines.set("b", onLine(116, 317, 222));
  assert.deepEqual((await draw()).b, { left: 330, y: 222 });
  // Zoom noise around that distance moves it no more.
  for (const y of [226, 222, 225, 223, 234, 224]) {
    lines.set("b", onLine(116, 317, y));
    assert.deepEqual((await draw()).b, { left: 330, y }, String(y));
  }
  // 35 px under a, half a row (11 px) further than where they touch: it goes back, once.
  lines.set("b", onLine(116, 317, 235));
  assert.deepEqual((await draw()).b, { left: 116, y: 235 });
  lines.set("b", onLine(116, 317, 230));
  assert.deepEqual(await draw(), {
    a: { left: 116, y: 200 },
    b: { left: 116, y: 230 },
  });
  assert.equal(asked.redraws, 0);
});

test("a line that comes does not move the labels drawn; when a line goes, the others go back at once", async () => {
  const { chart, lines, asked, frame } = lineChart("chart-11", FULL_LEGEND);
  lines.set("order", onLine(116, 317, 200));
  assert.deepEqual(await frame(["order"]), { order: { left: 116, y: 200 } });
  // A position comes 5 px under the order line, drawn before it: the order's label keeps its
  // place, and the position's goes right of it.
  lines.set("position", onLine(116, 317, 205, { kind: "position" }));
  assert.deepEqual(await frame(["position", "order"]), {
    position: { left: 330, y: 205 },
    order: { left: 116, y: 200 },
  });
  assert.equal(asked.redraws, 0);
  // The order is cancelled (its overlay is removed, so no draw places its label): the
  // position's label goes back to its own place in a redraw asked for at once.
  lines.delete("order");
  dropLineLabel(chart, "order");
  assert.equal(asked.redraws, 1);
  assert.deepEqual(await frame(["position"]), {
    position: { left: 116, y: 205 },
  });
  assert.equal(asked.redraws, 1);
});

test("the dragged line's label keeps its place, the other one moves once, and the release swaps nothing", async () => {
  const { lines, asked, frame } = lineChart("chart-drag", FULL_LEGEND);
  lines.set("a", onLine(116, 317, 200));
  lines.set("b", onLine(116, 317, 260));
  assert.deepEqual(await frame(["a", "b"]), {
    a: { left: 116, y: 200 },
    b: { left: 116, y: 260 },
  });
  // Order line b is dragged up onto a: its label stays under the pointer, at its own place,
  // and a's moves right of it once.
  for (const y of [220, 212, 205, 198]) {
    lines.set("b", onLine(116, 317, y, { dragging: true }));
    assert.deepEqual(
      await frame(["a", "b"]),
      { a: { left: 330, y: 200 }, b: { left: 116, y } },
      String(y)
    );
  }
  // Released there: nothing swaps.
  lines.set("b", onLine(116, 317, 198));
  assert.deepEqual(await frame(["b", "a"]), {
    b: { left: 116, y: 198 },
    a: { left: 330, y: 200 },
  });
  assert.equal(asked.redraws, 0);
});

test("a drag that starts on a label moved sideways or with no room moves no label; the dragged label keeps its place while that is free, and after the drag its own place again", async () => {
  const { lines, asked, frame } = lineChart("chart-drag-sideways", FULL_LEGEND);
  lines.set("a", onLine(116, 317, 200));
  lines.set("b", onLine(116, 317, 206));
  const atRest = { a: { left: 116, y: 200 }, b: { left: 330, y: 206 } };
  assert.deepEqual(await frame(["a", "b"]), atRest);
  // The drag starts on b, whose label sits sideways; its line has not moved yet: nothing moves.
  lines.set("b", onLine(116, 317, 206, { dragging: true }));
  assert.deepEqual(await frame(["a", "b"]), atRest);
  // b is dragged up across a's row, then down away from it: its label stays where it is on its
  // line, under the pointer, also once its own place is free, and a's stays too.
  for (const y of [203, 200, 197, 230, 260, 300]) {
    lines.set("b", onLine(116, 317, y, { dragging: true }));
    assert.deepEqual(
      await frame(["b", "a"]),
      { b: { left: 330, y }, a: { left: 116, y: 200 } },
      String(y)
    );
  }
  // Released far from a: its own place is free by half its row more, so its label goes there.
  lines.set("b", onLine(116, 317, 300));
  const released = { a: { left: 116, y: 200 }, b: { left: 116, y: 300 } };
  assert.deepEqual(await frame(["a", "b"]), released);
  assert.deepEqual(await frame(["a", "b"]), released);
  assert.equal(asked.redraws, 0);
  // A 420 px wide pane: a's label is drawn, and b's, 5 px under it, has no room on its line.
  const pane: LineLabelPane = { ...PANE, width: 420 };
  const narrow = lineChart("chart-drag-hidden");
  const at = (y: number, dragging = false) =>
    onLine(116, 317, y, { width: 420, dragging });
  narrow.lines.set("a", at(200));
  narrow.lines.set("b", at(205));
  const hidden = { a: { left: 116, y: 200 }, b: null };
  assert.deepEqual(await narrow.frame(["a", "b"], pane), hidden);
  // The drag starts on b: its label stays hidden, and a's keeps its place.
  narrow.lines.set("b", at(205, true));
  assert.deepEqual(await narrow.frame(["b", "a"], pane), hidden);
  // Dragged away from a, b's label comes back once its own place is free by half its row more.
  narrow.lines.set("b", at(230, true));
  assert.deepEqual(await narrow.frame(["b", "a"], pane), hidden);
  narrow.lines.set("b", at(240, true));
  assert.deepEqual(await narrow.frame(["b", "a"], pane), {
    b: { left: 116, y: 240 },
    a: { left: 116, y: 200 },
  });
  assert.equal(narrow.asked.redraws, 0);
});

test("an open or trigger order's label keeps its place in every draw while its line stays: lines dragged across it, the legend's widths and rows and the draw order move it not", async () => {
  const { chart, lines, asked, frame } = lineChart(
    "chart-fixed",
    valueLegend(300)
  );
  const at = (y: number) => ({ left: 116, y });
  lines.set("a", orderAt(116, 317, 200));
  lines.set("b", orderAt(116, 317, 260));
  // An order line in the legend's row: its label stays there, under the legend.
  lines.set("c", orderAt(116, 317, 12));
  assert.deepEqual(await frame(["a", "b", "c"]), {
    a: at(200),
    b: at(260),
    c: at(12),
  });
  // Order line b is dragged up across a's row, a pixel at a time near it, and away: both
  // labels stay at their own places, each on its line.
  for (const y of [230, 211, 210, 205, 202, 201, 200, 199, 195, 189, 170]) {
    lines.set("b", orderAt(116, 317, y, { dragging: true }));
    assert.deepEqual(
      await frame(["a", "b", "c"]),
      { a: at(200), b: at(y), c: at(12) },
      String(y)
    );
  }
  // Released there, and drawn in another order: nothing moves.
  lines.set("b", orderAt(116, 317, 170));
  assert.deepEqual(await frame(["c", "b", "a"]), {
    c: at(12),
    b: at(170),
    a: at(200),
  });
  // A TP/SL line is dragged across a's row: its label moves sideways along its line; the
  // order labels stay.
  for (const y of [240, 214, 206, 200, 194, 150]) {
    lines.set("tpsl", onLine(116, 317, y, { dragging: true }));
    const drawn = await frame(["tpsl", "a", "b", "c"]);
    assert.deepEqual(
      { a: drawn.a, b: drawn.b, c: drawn.c },
      { a: at(200), b: at(170), c: at(12) },
      String(y)
    );
  }
  // Released away from them: its label goes back to its own place.
  lines.set("tpsl", onLine(116, 317, 100));
  assert.deepEqual((await frame(["tpsl", "a", "b", "c"])).tpsl, at(100));
  // The legend's value changes width with each price tick, and a row comes and goes: the order
  // labels stay, and no redraw is asked for them.
  for (const legend of [
    valueLegend(420),
    valueLegend(340),
    valueLegend(610, 2),
    valueLegend(300),
  ]) {
    assert.equal(updateLegendBoxes(chart, legend), false);
    assert.deepEqual(await frame(["b", "a", "c", "tpsl"]), {
      b: at(170),
      a: at(200),
      c: at(12),
      tpsl: at(100),
    });
  }
  // Order a's own price moves: its label goes with its line, at the same x.
  lines.set("a", orderAt(116, 317, 184));
  assert.deepEqual((await frame(["a", "b", "c", "tpsl"])).a, at(184));
  assert.equal(asked.redraws, 0);
});

test("a label with no room on its line is not drawn until a place on it is free by half its row more; its line still is", async () => {
  // A 420 px wide pane: two order labels 201 px wide do not fit side by side.
  const pane: LineLabelPane = { ...PANE, width: 420 };
  const { chart, lines, asked, draw } = lineChart("chart-no-room");
  const narrow = (y: number) => onLine(116, 317, y, { width: 420 });
  /** A draw with line b at `y`: where the labels are drawn, and whether b's line is. */
  const drawAt = async (y: number) => {
    lines.set("b", narrow(y));
    const a = draw("a", pane);
    const b = draw("b", pane);
    const line = drawnLineParts(chart, "b", { y, left: 116, right: 420 });
    await drawEnds();
    return { a: a?.y ?? null, b: b?.y ?? null, lineDrawn: line.length > 0 };
  };
  lines.set("a", narrow(200));
  assert.deepEqual(await drawAt(205), { a: 200, b: null, lineDrawn: true });
  // Line b moves to where its own place is clear of a's label, but not by half its row more
  // (from 24 to 34 px under a): it stays hidden. At 35 px it is drawn again, on its line.
  for (const y of [222, 224, 230, 234]) {
    assert.deepEqual(
      await drawAt(y),
      { a: 200, b: null, lineDrawn: true },
      String(y)
    );
  }
  assert.deepEqual(await drawAt(235), { a: 200, b: 235, lineDrawn: true });
  assert.equal(asked.redraws, 0);
});

test("on a narrow pane a label ends at the price axis; one wider than the pane is not drawn", () => {
  // A 300 px wide tile: an order label 201 px wide at 116 px would run under the price axis.
  assert.deepEqual(
    placeAlone(onLine(116, 317, 200, { width: 300 }), []),
    rowBox(99, 300, 200, 22)
  );
  // A 150 px wide tile: it does not fit at all.
  assert.equal(
    placeAlone(onLine(116, 317, 200, { width: 150 }), []),
    undefined
  );
});

/** A legend whose value text ends at `right`, on a row at the pane's top. */
function valueLegend(right: number, rows = 1): LegendBoxes {
  const texts = Array.from({ length: rows }, (_, index) =>
    box(8, 4 + index * 18, right, 20 + index * 18)
  );
  return { texts, covers: texts, buttons: [], backgrounds: [] };
}

test("a legend value that changes width with each price tick moves no line label; a change of its rows or of the pane's width does", async () => {
  const { chart, lines, asked, frame } = lineChart(
    "chart-ticks",
    valueLegend(300)
  );
  // An alert label right of the legend's value, on a line at its row.
  lines.set("alert", onLine(320, 470, 12, { kind: "alert" }));
  assert.deepEqual(await frame(["alert"]), { alert: { left: 320, y: 12 } });
  // The value gets wider than the room before the label: the label moves right of it, half
  // its row clear of it, once.
  assert.equal(updateLegendBoxes(chart, valueLegend(340)), true);
  assert.deepEqual(await frame(["alert"]), { alert: { left: 353, y: 12 } });
  // Then narrower and wider again, up to where it was: no label moves, no redraw.
  for (const right of [300, 318, 340, 330, 305]) {
    assert.equal(
      updateLegendBoxes(chart, valueLegend(right)),
      false,
      String(right)
    );
    assert.deepEqual(await frame(["alert"]), { alert: { left: 353, y: 12 } });
  }
  assert.equal(asked.redraws, 0);
  // The pane gets wider: the legend as last measured, so the label goes back.
  const wider: LineLabelPane = { ...PANE, width: 800 };
  lines.set("alert", onLine(320, 470, 12, { kind: "alert", width: 800 }));
  assert.deepEqual(await frame(["alert"], wider), {
    alert: { left: 320, y: 12 },
  });
  // A second row comes: as measured, wide, so the label moves. A third one comes, with a
  // narrower value: as measured too, so it goes back.
  assert.equal(updateLegendBoxes(chart, valueLegend(340, 2)), true);
  assert.deepEqual(await frame(["alert"], wider), {
    alert: { left: 353, y: 12 },
  });
  assert.equal(updateLegendBoxes(chart, valueLegend(300, 3)), true);
  assert.deepEqual(await frame(["alert"], wider), {
    alert: { left: 320, y: 12 },
  });
  assert.equal(asked.redraws, 0);
});

test("the same rows drawn again give the same places, also after labels moved for each other", async () => {
  const { lines, asked, frame } = lineChart("chart-same", FULL_LEGEND);
  // Five lines 4 px apart, drawn for the first time in an order that is not their price order:
  // the labels come in that draw one after another, so it asks for a redraw.
  const keys = ["e", "b", "d", "a", "c"];
  ["a", "b", "c", "d", "e"].forEach((key, index) => {
    lines.set(key, onLine(116, 266, 200 + index * 4));
  });
  await frame(keys);
  assert.equal(asked.redraws, 1);
  // In the redraw each label is on its line: the highest line's at its own place, the next ones
  // right of the labels they run into, and the last two with no room left on their lines.
  const first = await frame(keys);
  assert.deepEqual(first, {
    a: { left: 116, y: 200 },
    b: { left: 279, y: 204 },
    c: { left: 442, y: 208 },
    d: null,
    e: null,
  });
  // Drawn again in other orders: the same places, and no redraw.
  assert.deepEqual(await frame(["a", "b", "c", "d", "e"]), first);
  assert.deepEqual(await frame(["c", "e", "a", "d", "b"]), first);
  assert.equal(asked.redraws, 1);
  // The highest line moves away: b goes back to its own place, c keeps its place, and d now
  // has room right of b. The same rows again give the same places.
  lines.set("a", onLine(116, 266, 300));
  const moved = await frame(keys);
  assert.deepEqual(moved, {
    a: { left: 116, y: 300 },
    b: { left: 116, y: 204 },
    c: { left: 442, y: 208 },
    d: { left: 279, y: 212 },
    e: null,
  });
  assert.deepEqual(await frame(["d", "c", "b", "a", "e"]), moved);
  assert.equal(asked.redraws, 1);
});

test("a line label that has none (a preview line out of view or too wide for the pane) is not drawn, and the others no longer keep clear of it", async () => {
  const { lines, asked, frame } = lineChart("chart-preview-width");
  const preview = (y: number): StackedLineLabel => ({
    row: { left: 40, top: y - 10, right: 210, bottom: y + 10 },
    height: 300,
    width: PANE_WIDTH,
    preview: true,
  });
  // Two preview lines at one price: the second label goes right under the first.
  lines.set("a", preview(100));
  lines.set("b", preview(100));
  assert.deepEqual(await frame(["a", "b"]), {
    a: { left: 40, y: 100 },
    b: { left: 40, y: 122 },
  });
  // The pane narrows and label a no longer fits: it is not drawn, and b goes onto its line,
  // drawn before a or after it.
  lines.set("a", null);
  assert.deepEqual(await frame(["b", "a"]), {
    b: { left: 40, y: 100 },
    a: null,
  });
  assert.deepEqual(await frame(["a", "b"]), {
    a: null,
    b: { left: 40, y: 100 },
  });
  assert.equal(asked.redraws, 0);
});

/** A preview ("SIM") order line's label (no cancel button) at 16 % of that pane, on the row `y`. */
function previewLabel(y: number, height = PANE_HEIGHT): StackedLineLabel {
  return {
    row: rowBox(116, 317, y, 22),
    height,
    width: PANE_WIDTH,
    preview: true,
  };
}

/** An open order line's label with its cancel button at 16 % of that pane, on the row `y`. */
function orderRowLabel(y: number) {
  return orderAt(116, 317, y);
}

/** An alert line's label with its delete button at 31 % of that pane, on the row `y`. */
function alertLabel(y: number) {
  return onLine(220, 450, y, { kind: "alert" });
}

test("a preview line's label at the pane's top or bottom edge lies whole inside the pane", () => {
  // A preview line 3 px above the pane's bottom: its label moves up until it ends at the
  // bottom edge; an open order label on the same row, apart from it, does the same.
  const atBottom = stackLineLabels(
    new Map<string, StackedLineLabel>([
      ["preview", previewLabel(374)],
      ["order", onLine(400, 560, 374)],
    ]),
    LEGEND
  );
  assert.deepEqual(atBottom.get("preview"), box(116, 355, 317, 377));
  assert.deepEqual(atBottom.get("order"), box(400, 355, 560, 377));
  // A preview line 4 px under the pane's top, with no legend: its label starts at the top edge.
  const atTop = stackLineLabels(new Map([["preview", previewLabel(4)]]), []);
  assert.deepEqual(atTop.get("preview"), box(116, 0, 317, 22));
  // In the middle of the pane it keeps its line's row.
  const inside = stackLineLabels(
    new Map([["preview", previewLabel(200)]]),
    LEGEND
  );
  assert.deepEqual(inside.get("preview"), previewLabel(200).row);
});

test("a preview line's label has no place when its line is outside the pane or the pane is too short", () => {
  const placed = stackLineLabels(
    new Map([
      ["below", previewLabel(380)],
      ["above", previewLabel(-2)],
      ["short", previewLabel(8, 15)],
    ]),
    []
  );
  assert.equal(placed.has("below"), false);
  assert.equal(placed.has("above"), false);
  assert.equal(placed.has("short"), false);
});

test("preview line labels on one row stack one label row under and above it; one more is not drawn", () => {
  // Four preview lines at one price in the middle of the pane: the first key keeps the row, the
  // next one goes right under it, the third right above it; the fourth has no place within one
  // label row of its line, so only its line is drawn.
  const placed = stackLineLabels(
    new Map([
      ["d", previewLabel(200)],
      ["c", previewLabel(200)],
      ["b", previewLabel(200)],
      ["a", previewLabel(200)],
    ]),
    LEGEND
  );
  assert.deepEqual(placed.get("a"), previewLabel(200).row);
  assert.deepEqual(placed.get("b"), box(116, 213, 317, 235));
  assert.deepEqual(placed.get("c"), box(116, 165, 317, 187));
  assert.equal(placed.has("d"), false);
});

test("a preview line's label gives way to an open order's label and to the legend", () => {
  // An open order line 4 px under a preview line: the order label keeps its row, as without
  // the preview, and the preview label goes right above it.
  const placed = stackLineLabels(
    new Map<string, StackedLineLabel>([
      ["preview", previewLabel(196)],
      ["order", orderRowLabel(200)],
    ]),
    LEGEND
  );
  assert.deepEqual(placed.get("order"), orderRowLabel(200).row);
  assert.deepEqual(placed.get("preview"), box(116, 165, 317, 187));
  // A preview line in the legend's rows: under the legend it would be far from its line, so it
  // is not drawn. Right under the legend, its label goes under the legend's background.
  const legend = stackLineLabels(
    new Map([
      ["in", previewLabel(30)],
      ["under", previewLabel(62)],
    ]),
    LEGEND
  );
  assert.equal(legend.has("in"), false);
  assert.deepEqual(legend.get("under"), box(116, 60, 317, 82));
});

test("many preview lines in a short pane: each label shown is whole, apart and next to its line", () => {
  // A grid of 80 preview lines 1.3 px apart in a 270 px pane under a legend: most have no
  // place, and those drawn neither cover each other nor the legend nor leave the pane.
  const height = 270;
  const legend = [box(10, 0, 180, 70)];
  const lineY = (index: number) => 42 + index * 1.3;
  const labels = new Map<string, StackedLineLabel>(
    Array.from({ length: 80 }, (_, index) => [
      `sim-${String(index).padStart(2, "0")}`,
      {
        row: rowBox(67, 285, lineY(index), 20),
        height,
        width: PANE_WIDTH,
        preview: true,
      },
    ])
  );
  const placed = Array.from(stackLineLabels(labels, legend));
  assert.ok(placed.length > 3 && placed.length < 20);
  placed.forEach(([key, drawn], index) => {
    const line = labels.get(key);
    assert.ok(line !== undefined);
    assert.ok(drawn.top >= 0 && drawn.bottom <= height);
    assert.ok(clearOfLegend(drawn, legend));
    const others = placed.filter((_, other) => other !== index);
    assert.ok(
      clearOfLegend(
        drawn,
        others.map(([, other]) => other)
      )
    );
    // At most one label row (20 px and the clearance) from its line's row.
    assert.ok(Math.abs(drawn.top - line.row.top) <= 22);
  });
});

test("a backtest run's position label keeps its own rule: it moves off its line where it would touch the legend or a label before it, and its line has gaps at the preview labels only", async () => {
  const run = (left: number, right: number, y: number) =>
    onLine(left, right, y, { kind: "position", movesOffLine: true });
  // Under the symbol row: it moves down under all the legend covers, right of the chevron.
  assert.deepEqual(
    placeAlone({ ...run(143, 301, 8), row: rowBox(143, 301, 8, 18) }, LEGEND),
    box(143, 60, 301, 78)
  );
  // Two in the legend's rows: the higher line's label under the legend, the other one under it.
  const stacked = stackLineLabels(
    new Map([
      ["lower", run(52, 250, 36)],
      ["higher", run(52, 250, 8)],
    ]),
    LEGEND
  );
  assert.deepEqual(stacked.get("higher"), box(52, 60, 250, 82));
  assert.deepEqual(stacked.get("lower"), box(52, 84, 250, 106));
  // Its line runs through another run position's label and a preview label: it has a gap at
  // the preview label only.
  const { chart, lines, asked, draw } = lineChart("chart-run");
  lines.set("run", run(52, 250, 200));
  lines.set("run-2", run(300, 380, 205));
  lines.set("sim", { ...previewLabel(195), row: rowBox(400, 560, 195, 22) });
  const frame = async () => {
    const drawn = {
      run: draw("run")?.y,
      runLine: drawnLineParts(chart, "run", {
        y: 200,
        left: 0,
        right: PANE_WIDTH,
      }),
      second: draw("run-2")?.y,
      sim: draw("sim")?.y,
    };
    await drawEnds();
    return drawn;
  };
  // The labels on its line come after it was drawn: the first draw asks for a redraw.
  await frame();
  assert.equal(asked.redraws, 1);
  assert.deepEqual(await frame(), {
    run: 200,
    runLine: [
      { left: 0, right: 400 },
      { left: 560, right: PANE_WIDTH },
    ],
    second: 205,
    sim: 195,
  });
  assert.equal(asked.redraws, 1);
});

test("each draw puts an open order or alert label whole inside the pane; a line outside the pane draws none", async () => {
  const { lines, asked, frame } = lineChart("chart-pane-edge", FULL_LEGEND);
  // An open order line 3 px above the pane's bottom: the label's middle is 11 px above the edge.
  lines.set("order", orderRowLabel(374));
  assert.deepEqual(await frame(["order"]), { order: { left: 116, y: 366 } });
  assert.deepEqual(await frame(["order"]), { order: { left: 116, y: 366 } });
  // The order line higher up, and an alert line 9 px above the bottom that runs into its label:
  // the alert label goes right of the order label, whole inside the pane.
  lines.set("order", orderRowLabel(362));
  lines.set("alert", alertLabel(368));
  assert.deepEqual(await frame(["order", "alert"]), {
    order: { left: 116, y: 362 },
    alert: { left: 330, y: 366 },
  });
  // The order line leaves the pane at the bottom: its label is not drawn, and the alert label
  // goes back to its own place in that draw, drawn before the order or after it.
  lines.set("order", orderRowLabel(380));
  assert.deepEqual(await frame(["alert", "order"]), {
    alert: { left: 220, y: 366 },
    order: null,
  });
  assert.deepEqual(await frame(["order", "alert"]), {
    order: null,
    alert: { left: 220, y: 366 },
  });
  assert.equal(asked.redraws, 0);
});

test("each draw puts a preview line's label whole inside the pane", async () => {
  const { lines, asked, frame } = lineChart("chart-12", FULL_LEGEND);
  // 3 px above the pane's bottom: the label's middle is 11 px above the edge.
  lines.set("preview", previewLabel(374));
  assert.deepEqual(await frame(["preview"]), {
    preview: { left: 116, y: 366 },
  });
  assert.deepEqual(await frame(["preview"]), {
    preview: { left: 116, y: 366 },
  });
  // A pane shorter than the label: no place, so it is not drawn, and the draw needs no other.
  lines.set("preview", previewLabel(8, 15));
  assert.deepEqual(await frame(["preview"]), { preview: null });
  assert.equal(asked.redraws, 0);
});

test("each draw places the preview line labels after the other line labels; one with no place is not drawn", async () => {
  const { lines, asked, frame } = lineChart("chart-13", FULL_LEGEND);
  // A preview line alone keeps its row.
  lines.set("sim-a", previewLabel(200));
  assert.deepEqual(await frame(["sim-a"]), { "sim-a": { left: 116, y: 200 } });
  assert.equal(asked.redraws, 0);
  // An open order line comes on that row and is drawn after the preview: the order label keeps
  // its row, and the draw asks for a redraw, which puts the preview label right under it.
  lines.set("order", orderRowLabel(200));
  assert.deepEqual(await frame(["sim-a", "order"]), {
    "sim-a": { left: 116, y: 200 },
    order: { left: 116, y: 200 },
  });
  assert.equal(asked.redraws, 1);
  // In it, two more preview lines on that row: one goes right above the order label, the
  // other one has no place within one label row of its line.
  lines.set("sim-b", previewLabel(200));
  lines.set("sim-c", previewLabel(200));
  assert.deepEqual(await frame(["sim-a", "order", "sim-b", "sim-c"]), {
    "sim-a": { left: 116, y: 224 },
    order: { left: 116, y: 200 },
    "sim-b": { left: 116, y: 176 },
    "sim-c": null,
  });
  assert.equal(asked.redraws, 1);
});

test("bug 00228: a mark keeps clear of the line labels; one that moves, comes or goes moves it in a redraw", async () => {
  const { chart, lines, asked, frame } = lineChart("chart-9", FULL_LEGEND);
  /** A label placed, as the high and low marks are, with the texts, the buttons and the lines. */
  const markLabel = (
    texts: readonly PaneBox[],
    _covers: readonly PaneBox[],
    buttons: readonly PaneBox[],
    lineBoxes: readonly PaneBox[]
  ) => topLabel(20)([...texts, ...buttons, ...lineBoxes]);
  // Before any line label: the mark goes under the legend texts, right under the Vol row; a
  // fill label there keeps clear of the texts only.
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 60);
  assert.equal(placeClearOfLegend(chart, "fill", topLabel(20)).box.top, 60);
  // An order line right under the legend: its label, on its line, lies over the mark. When the
  // draw ends it asks for a redraw, which puts the mark under the label.
  lines.set("order", onLine(52, 250, 71));
  assert.deepEqual(await frame(["order"]), { order: { left: 52, y: 71 } });
  assert.equal(asked.redraws, 1);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 84);
  assert.equal(placeClearOfLegend(chart, "fill", topLabel(20)).box.top, 60);
  assert.deepEqual(await frame(["order"]), { order: { left: 52, y: 71 } });
  assert.equal(asked.redraws, 1);
  // The order line is dragged down the pane: the mark moves back up in a redraw. A move that
  // leaves the mark where it is asks for none.
  lines.set("order", onLine(52, 250, 200, { dragging: true }));
  assert.deepEqual(await frame(["order"]), { order: { left: 52, y: 200 } });
  assert.equal(asked.redraws, 2);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 60);
  lines.set("order", onLine(52, 250, 220, { dragging: true }));
  assert.deepEqual(await frame(["order"]), { order: { left: 52, y: 220 } });
  assert.equal(asked.redraws, 2);
  // Dragged back up, then cancelled (its overlay is removed, so no draw places a line label):
  // the mark moves back up at once.
  lines.set("order", onLine(52, 250, 71));
  assert.deepEqual(await frame(["order"]), { order: { left: 52, y: 71 } });
  assert.equal(asked.redraws, 3);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 84);
  lines.delete("order");
  dropLineLabel(chart, "order");
  assert.equal(asked.redraws, 4);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 60);
  dropLineLabel(chart, "order");
  assert.equal(asked.redraws, 4);
});

/** A label 40 px wide and 10 px high at the bottom of the pane, moved up above `boxes`. */
function bottomLabel(x: number) {
  return (boxes: readonly PaneBox[]) => {
    const at = box(x, 286, x + 40, 296);
    const bottom = bottomAboveLegend(at, boxes) ?? at.bottom;
    return { box: { ...at, top: bottom - 10, bottom } };
  };
}

test("bug 00229: a mark keeps clear of the scroll button; showing, moving or hiding it asks for a redraw only when the mark moves", () => {
  const chart = { id: "chart-10" };
  /** A label placed, as the high and low marks are, with the controls over the pane too. */
  const markLabel = (
    _texts: readonly PaneBox[],
    _covers: readonly PaneBox[],
    _buttons: readonly PaneBox[],
    _lines: readonly PaneBox[],
    controls: readonly PaneBox[]
  ) => bottomLabel(240)(controls);
  /** A label placed with the legend texts only, as a fill marker's label is. */
  const fillLabel = (texts: readonly PaneBox[]) => bottomLabel(240)(texts);
  const draw = () => ({
    mark: placeClearOfLegend(chart, "mark", markLabel).box.top,
    fill: placeClearOfLegend(chart, "fill", fillLabel).box.top,
  });
  assert.deepEqual(draw(), { mark: 286, fill: 286 });
  // The button shows at the bottom right, over both: the mark moves above it, in the redraw.
  const scroll = box(252, 268, 280, 296);
  assert.equal(setPaneControlBox(chart, "scroll", scroll), true);
  assert.deepEqual(draw(), { mark: 268 - LEGEND_CLEARANCE - 10, fill: 286 });
  assert.equal(setPaneControlBox(chart, "scroll", { ...scroll }), false);
  // A wider pane moves the button right, clear of the mark: it moves back down. A move that
  // leaves the mark where it is asks for no redraw.
  const right = box(292, 268, 320, 296);
  const further = box(300, 268, 328, 296);
  assert.equal(setPaneControlBox(chart, "scroll", right), true);
  assert.deepEqual(draw(), { mark: 286, fill: 286 });
  assert.equal(setPaneControlBox(chart, "scroll", further), false);
  // Back over the mark, then hidden (the last bar is in view again): the mark moves back down.
  assert.equal(setPaneControlBox(chart, "scroll", scroll), true);
  assert.deepEqual(draw(), { mark: 268 - LEGEND_CLEARANCE - 10, fill: 286 });
  assert.equal(setPaneControlBox(chart, "scroll", null), true);
  assert.deepEqual(draw(), { mark: 286, fill: 286 });
  assert.equal(setPaneControlBox(chart, "scroll", null), false);
  // A legend change keeps the controls: with the button back, the mark stays above it.
  assert.equal(setPaneControlBox(chart, "scroll", scroll), true);
  draw();
  assert.equal(updateLegendBoxes(chart, textLegend(box(8, 4, 100, 20))), false);
  assert.deepEqual(draw(), { mark: 268 - LEGEND_CLEARANCE - 10, fill: 286 });
});

test("a line is cut where a label lies on its row, not along a label's edge", () => {
  const label = box(116, 113, 317, 135);
  assert.deepEqual(linePartsClearOf(40, 400, 124, [label]), [
    { left: 40, right: 116 },
    { left: 317, right: 400 },
  ]);
  // Two labels that overlap on the row leave one gap; a label right of the line's end none.
  assert.deepEqual(
    linePartsClearOf(40, 400, 124, [
      box(250, 110, 360, 132),
      label,
      box(420, 100, 500, 140),
    ]),
    [
      { left: 40, right: 116 },
      { left: 360, right: 400 },
    ]
  );
  // A row along a label's top or bottom edge keeps the line whole; a label over all of the
  // line leaves nothing of it.
  assert.deepEqual(linePartsClearOf(40, 400, 113, [label]), [
    { left: 40, right: 400 },
  ]);
  assert.deepEqual(linePartsClearOf(40, 400, 135, [label]), [
    { left: 40, right: 400 },
  ]);
  assert.deepEqual(linePartsClearOf(40, 400, 124, [box(0, 100, 500, 140)]), []);
});

/** A line from 40 px to the pane's right edge at 400 px on the row `y`. */
function gridLine(y: number) {
  return { y, left: 40, right: 400 };
}

/** A whole line of `gridLine`. */
const WHOLE_LINE = [{ left: 40, right: 400 }];

/** A line of `gridLine` with a gap where a label from 116 px to 317 px lies on its row. */
const LINE_AROUND_LABEL = [
  { left: 40, right: 116 },
  { left: 317, right: 400 },
];

test("stacked preview labels: the other preview lines are not drawn through them", async () => {
  const { chart, lines, asked, draw } = lineChart("chart-preview-lines");
  // Each overlay places its label, then draws its line.
  const drawLine = (key: string, y: number) => {
    lines.set(key, previewLabel(y));
    return {
      y: draw(key)?.y ?? null,
      parts: drawnLineParts(chart, key, gridLine(y)),
    };
  };
  // Three grid lines 4 and 20 px apart: the first label keeps its row, the second one goes
  // right under it, onto the third line's row, and the third one right under that. The second
  // line runs through the first label and the third line through the second label: each one
  // has a gap there. The first line keeps its whole length.
  assert.deepEqual(drawLine("sim-1", 100), { y: 100, parts: WHOLE_LINE });
  assert.deepEqual(drawLine("sim-2", 104), {
    y: 124,
    parts: LINE_AROUND_LABEL,
  });
  assert.deepEqual(drawLine("sim-3", 124), {
    y: 148,
    parts: LINE_AROUND_LABEL,
  });
  await drawEnds();
  assert.equal(asked.redraws, 0);
});

test("no line is drawn through another line's label; a label that comes after a line was drawn asks for a redraw", async () => {
  const { chart, lines, asked, draw } = lineChart("chart-order-preview-lines");
  lines.set("order", orderRowLabel(200));
  lines.set("sim", previewLabel(195));
  lines.set("order-2", orderRowLabel(300));
  // A preview label left of the second order's label, and a third order's label right of it,
  // both on the second order line's row.
  lines.set("sim-left", { ...previewLabel(300), row: rowBox(0, 30, 300, 22) });
  lines.set("order-3", onLine(330, 390, 300));
  const secondLine = { y: 300, left: 0, right: 400 };
  const frame = async () => {
    const drawn = {
      order: draw("order")?.y,
      orderLine: drawnLineParts(chart, "order", gridLine(200)),
      preview: draw("sim")?.y,
      previewLine: drawnLineParts(chart, "sim", gridLine(195)),
      second: draw("order-2")?.y,
      secondLine: drawnLineParts(chart, "order-2", secondLine),
      left: draw("sim-left")?.y,
      right: draw("order-3")?.y,
    };
    await drawEnds();
    return drawn;
  };
  // The preview line 5 px above the first order line: its label gives way to the order's
  // label (right above it), and its line has a gap at the order's label. The second order line
  // is drawn before the labels on its row are placed.
  assert.deepEqual(await frame(), {
    order: 200,
    orderLine: WHOLE_LINE,
    preview: 176,
    previewLine: LINE_AROUND_LABEL,
    second: 300,
    secondLine: [{ left: 0, right: 400 }],
    left: 300,
    right: 300,
  });
  // So the draw asks for a redraw, in which the second order line has a gap at the preview
  // label and at the third order's label.
  assert.equal(asked.redraws, 1);
  assert.deepEqual((await frame()).secondLine, [
    { left: 30, right: 330 },
    { left: 390, right: 400 },
  ]);
  assert.equal(asked.redraws, 1);
});

test("an order line clear of the labels that move runs under the other open and trigger order labels, not under a position, TP/SL or alert label", async () => {
  const { chart, lines, asked, draw } = lineChart("chart-moving-label-parts");
  // An open order line on the row 200 with its label at its own place, and on its row another
  // open order's label, a position's, a TP/SL line's and an alert's.
  lines.set("order", orderAt(40, 200, 200));
  lines.set("order-2", orderAt(300, 420, 203));
  lines.set("position", onLine(450, 520, 198, { kind: "position" }));
  lines.set("tp", onLine(560, 640, 201));
  lines.set("alert", onLine(660, 700, 199, { kind: "alert" }));
  const line = { y: 200, left: 0, right: PANE_WIDTH };
  // A draw of the line overlays `keys`: where each label is drawn, then the order line's parts.
  const frame = async (keys: readonly string[]) => {
    const drawn = {
      left: keys.map((key) => draw(key)?.box.left ?? null),
      drawnParts: drawnLineParts(chart, "order", line),
      clearParts: linePartsClearOfMovingLabels(chart, "order", line),
    };
    await drawEnds();
    return drawn;
  };
  assert.deepEqual(
    await frame(["order", "order-2", "position", "tp", "alert"]),
    {
      // Each label at its own place.
      left: [40, 300, 450, 560, 660],
      // The line drawn has a gap at each of the other labels.
      drawnParts: [
        { left: 0, right: 300 },
        { left: 420, right: 450 },
        { left: 520, right: 560 },
        { left: 640, right: 660 },
        { left: 700, right: PANE_WIDTH },
      ],
      // Clear of the labels that move: also under the other order's label, which never moves.
      clearParts: [
        { left: 0, right: 450 },
        { left: 520, right: 560 },
        { left: 640, right: 660 },
        { left: 700, right: PANE_WIDTH },
      ],
    }
  );
  // Without the labels that move it runs whole, under the other order's label too.
  for (const key of ["position", "tp", "alert"]) {
    lines.delete(key);
    dropLineLabel(chart, key);
  }
  assert.deepEqual(await frame(["order", "order-2"]), {
    left: [40, 300],
    drawnParts: [
      { left: 0, right: 300 },
      { left: 420, right: PANE_WIDTH },
    ],
    clearParts: [{ left: 0, right: PANE_WIDTH }],
  });
  assert.equal(asked.redraws, 0);
});

test("Status line Background on or off moves a label placed with the legend's backgrounds, in a redraw", () => {
  const chart = { id: "chart-backgrounds" };
  const text = box(8, 4, 100, 20);
  const row = box(8, 4, 300, 20);
  // A label placed, as the high and low marks are, with the texts and the backgrounds.
  const markLabel = (
    texts: readonly PaneBox[],
    _covers: readonly PaneBox[],
    _buttons: readonly PaneBox[],
    _lines: readonly PaneBox[],
    _controls: readonly PaneBox[],
    backgrounds: readonly PaneBox[]
  ) => topLabel(150)([...texts, ...backgrounds]);
  const legend = (backgrounds: PaneBox[]): LegendBoxes => ({
    texts: [text],
    covers: [text, ...backgrounds],
    buttons: [],
    backgrounds,
  });
  updateLegendBoxes(chart, legend([]));
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 4);
  // Background on: the row's box would dim the label, so it moves under it, in the redraw.
  assert.equal(updateLegendBoxes(chart, legend([row])), true);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 22);
  // Off again: the label goes back.
  assert.equal(updateLegendBoxes(chart, legend([])), true);
  assert.equal(placeClearOfLegend(chart, "mark", markLabel).box.top, 4);
});

/** The text of a label that has no other place: on the row 200 of that pane. */
const STUCK_LABEL = box(150, 195, 195, 205);

/**
 * A label placed, as the high and low marks are, with the line labels in their layers: it has
 * no other place, so where a line label lies over it, it asks the preview line labels to give
 * way to it.
 */
function stuckLabel(
  _texts: readonly PaneBox[],
  _covers: readonly PaneBox[],
  _buttons: readonly PaneBox[],
  _lines: readonly PaneBox[],
  _controls: readonly PaneBox[],
  _backgrounds: readonly PaneBox[],
  layers: LineLabelLayers
) {
  return clearOfLegend(STUCK_LABEL, [...layers.fixed, ...layers.previews])
    ? { box: STUCK_LABEL }
    : { box: STUCK_LABEL, previewsGiveWay: true };
}

test("the preview line labels give way to a label that asks for it; a later change asks for a redraw", async () => {
  const { chart, lines, asked, frame } = lineChart("chart-give-way");
  const sim = async (y: number) => {
    lines.set("sim", previewLabel(y));
    return (await frame(["sim"])).sim?.y;
  };
  // A preview line on the label's row: its label keeps its row, over the label's text.
  assert.equal(await sim(200), 200);
  // The label is placed with the preview label where it is drawn without giving way: it lies
  // under it, so it asks for room, and the next draw puts the preview label right under it.
  assert.equal(
    placeClearOfLegend(chart, "mark", stuckLabel).previewsGiveWay,
    true
  );
  assert.equal(await sim(200), 218);
  assert.equal(asked.redraws, 0);
  // The preview line moves away: the label no longer needs room, so the draw asks for a
  // redraw, in which the label asks for none.
  assert.equal(await sim(300), 300);
  assert.equal(asked.redraws, 1);
  assert.equal(
    placeClearOfLegend(chart, "mark", stuckLabel).previewsGiveWay,
    undefined
  );
  assert.equal(await sim(300), 300);
  assert.equal(asked.redraws, 1);
  // It comes back onto the label's row after the label was drawn: the draw asks for a redraw,
  // which gives the label its room again.
  assert.equal(await sim(200), 200);
  assert.equal(asked.redraws, 2);
  assert.equal(
    placeClearOfLegend(chart, "mark", stuckLabel).previewsGiveWay,
    true
  );
  assert.equal(await sim(200), 218);
  assert.equal(asked.redraws, 2);
  // The label is no longer drawn (the marks are turned off): the preview label goes back onto
  // its line in the redraw asked for at once. Dropping it again changes nothing.
  dropPlacedLabel(chart, "mark");
  assert.equal(asked.redraws, 3);
  assert.equal(await sim(200), 200);
  dropPlacedLabel(chart, "mark");
  assert.equal(asked.redraws, 3);
});

test("a label the preview line labels give way to that the asked-for redraw did not draw again is dropped", async () => {
  const { chart, lines, asked, frame } = lineChart("chart-give-way-dropped");
  const sim = async (y: number) => {
    lines.set("sim", previewLabel(y));
    return (await frame(["sim"])).sim?.y;
  };
  assert.equal(await sim(200), 200);
  assert.equal(
    placeClearOfLegend(chart, "mark", stuckLabel).previewsGiveWay,
    true
  );
  assert.equal(await sim(200), 218);
  // The line moves away and the label asks for a redraw, which does not draw it again: the
  // preview line labels still give way to it in that draw, and its end drops it and asks for
  // one more, in which the preview label takes its own row.
  assert.equal(await sim(300), 300);
  assert.equal(asked.redraws, 1);
  assert.equal(await sim(200), 218);
  assert.equal(asked.redraws, 2);
  assert.equal(await sim(200), 200);
  assert.equal(asked.redraws, 2);
});
