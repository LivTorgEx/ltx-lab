import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import {
  clearOfLegend,
  stackLineLabels,
  type PaneBox,
  type StackedLineLabel,
} from "../legend/legendArea";
import {
  highLowMarkFigures,
  highLowMarkTextBox,
  placeHighLowMark,
  placeHighLowMarks,
  placeHighLowMarksClearOf,
  visibleHighLow,
  type HighLowMarkFigures,
  type HighLowMarkInput,
  type HighLowMarkToPlace,
  type PlacedHighLowMark,
  type PlacedHighLowMarks,
} from "./highLowMarks";

function bar(high: number, low: number): KLineData {
  return { timestamp: 0, open: low, high, low, close: high };
}

/** Both sides of a mark: above the price and under it. */
const SIDES: readonly (-1 | 1)[] = [-1, 1];

/** Bar centres 45 px apart, the first at 20 px. */
const toX = (index: number) => 20 + index * 45;

/** The text's left and right edge for a text `width` px wide. */
function textSpan(
  figures: HighLowMarkFigures,
  width: number
): { left: number; right: number } {
  const { x, align } = figures.text;
  return align === "right"
    ? { left: x - width, right: x }
    : { left: x, right: x + width };
}

test("the visible high and low are the first highest high and lowest low of the real visible range", () => {
  const bars = [bar(10, 5), bar(14, 6), bar(14, 3), bar(12, 3), bar(20, 1)];
  // The bar at index 4 is outside the range; the range starts before the data.
  assert.deepEqual(visibleHighLow(bars, { realFrom: -2, realTo: 4 }, toX), {
    high: { price: 14, x: toX(1) },
    low: { price: 3, x: toX(2) },
  });
  // The range ends after the data: the last bar counts.
  assert.deepEqual(visibleHighLow(bars, { realFrom: 3, realTo: 9 }, toX), {
    high: { price: 20, x: toX(4) },
    low: { price: 1, x: toX(4) },
  });
});

test("no visible high and low without a bar with prices", () => {
  assert.equal(visibleHighLow([], { realFrom: 0, realTo: 5 }, toX), null);
  assert.equal(
    visibleHighLow(
      [bar(Number.NaN, Number.NaN)],
      { realFrom: 0, realTo: 1 },
      toX
    ),
    null
  );
  // A bar without prices does not hide the others.
  assert.deepEqual(
    visibleHighLow(
      [bar(Number.NaN, Number.NaN), bar(8, 2)],
      { realFrom: 0, realTo: 2 },
      toX
    ),
    { high: { price: 8, x: toX(1) }, low: { price: 2, x: toX(1) } }
  );
});

test("a mark of a bar in view keeps klinecharts' place: wedge at the price, text beside the leader", () => {
  // The right half: the text ends 5 px (leader) + 5 px (text offset) left of the bar.
  const high = highLowMarkFigures({
    x: 600,
    y: 100,
    side: -1,
    width: 773,
    textOffset: 5,
  });
  assert.deepEqual(high.wedge, [
    { x: 598, y: 96 },
    { x: 600, y: 98 },
    { x: 602, y: 96 },
  ]);
  assert.deepEqual(high.leader, [
    { x: 600, y: 98 },
    { x: 600, y: 93 },
    { x: 595, y: 93 },
  ]);
  assert.deepEqual(high.text, { x: 590, y: 93, align: "right" });

  // The left half, under the price: the text starts right of the bar.
  const low = highLowMarkFigures({
    x: 100,
    y: 400,
    side: 1,
    width: 773,
    textOffset: 5,
  });
  assert.deepEqual(low.wedge, [
    { x: 98, y: 404 },
    { x: 100, y: 402 },
    { x: 102, y: 404 },
  ]);
  assert.deepEqual(low.text, { x: 110, y: 407, align: "left" });
});

test("bug 00009: the high of the bar past the right edge shows its whole price inside the pane", () => {
  // 1440x900 trade page: the pane is 773 px wide and the high bar's centre is 23 px past its
  // right edge, so klinecharts ended the text at 783 px and cut "69.210" to "69.2".
  const width = 773;
  const textWidth = 36;
  const figures = highLowMarkFigures({
    x: width + 23,
    y: 50,
    side: -1,
    width,
    textOffset: 5,
  });
  assert.equal(figures.text.align, "right");
  const span = textSpan(figures, textWidth);
  assert.ok(span.right <= width, `text ends at ${span.right}`);
  assert.ok(span.left >= 0);
  // The wedge points at the pane's edge, inside it.
  const tip = figures.wedge[1];
  assert.ok(tip !== undefined && tip.x < width && tip.x > width - 5);
  figures.wedge.forEach(({ x }) => assert.ok(x < width));
});

test("the low of the bar past the left edge shows its whole price inside the pane", () => {
  const figures = highLowMarkFigures({
    x: -30,
    y: 500,
    side: 1,
    width: 773,
    textOffset: 5,
  });
  assert.equal(figures.text.align, "left");
  assert.ok(textSpan(figures, 36).left >= 0);
  figures.wedge.forEach(({ x }) => assert.ok(x >= 0));
});

test("wherever the bar is, the price text stays inside the pane", () => {
  const width = 773;
  const textWidth = 36;
  for (let x = -100; x <= width + 100; x += 1) {
    for (const side of SIDES) {
      const span = textSpan(
        highLowMarkFigures({ x, y: 300, side, width, textOffset: 5 }),
        textWidth
      );
      assert.ok(span.left >= 0 && span.right <= width, `bar at ${x}`);
    }
  }
});

/** A price text 36 px wide ("69.867") in the marks' 10 px text. */
const PRICE_TEXT = { width: 36, height: 10 };

function box(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom };
}

/**
 * The price pane legend of a 1m tile 357 px wide (trade page, four charts), in pane pixels:
 * the symbol row on two lines, the Vol row with its buttons and value, the collapse chevron.
 */
const TILE_LEGEND: readonly PaneBox[] = [
  box(9, 6, 150, 20),
  box(209, 6, 270, 20),
  box(276, 6, 336, 20),
  box(9, 24, 70, 38),
  box(75, 24, 135, 38),
  box(140, 24, 222, 38),
  box(9, 42, 28, 56),
  box(40, 43, 52, 55),
  box(58, 43, 70, 55),
  box(76, 43, 88, 55),
  box(94, 43, 106, 55),
  box(117, 42, 162, 56),
  box(18, 62, 30, 74),
];

const TILE_WIDTH = 357;
const TILE_HEIGHT = 377;

function highMark(x: number, y: number): HighLowMarkInput {
  return { x, y, side: -1, width: TILE_WIDTH, textOffset: 5 };
}

test("without legend text in its way a mark keeps klinecharts' place", () => {
  const low: HighLowMarkInput = { ...highMark(40, 300), side: 1 };
  for (const input of [highMark(122, 57), highMark(300, 200), low]) {
    const own = highLowMarkFigures(input);
    const placed = placeHighLowMark(input, PRICE_TEXT, [], TILE_HEIGHT);
    assert.deepEqual(
      { wedge: placed.wedge, leader: placed.leader, text: placed.text },
      own
    );
    assert.deepEqual(placed.box, highLowMarkTextBox(own, PRICE_TEXT));
  }
  // Legend text elsewhere in the pane changes nothing either.
  const placed = placeHighLowMark(
    highMark(300, 200),
    PRICE_TEXT,
    TILE_LEGEND,
    TILE_HEIGHT
  );
  assert.deepEqual(placed.text, highLowMarkFigures(highMark(300, 200)).text);
});

test("bug 00059: the high mark under the Vol value moves under its price, clear of the legend", () => {
  // The 1m tile: the high bar 122 px from the left, its high 57 px from the top. klinecharts'
  // text row (50 px) runs into the Vol value "9.882K"; the other side runs into its buttons.
  const input = highMark(122, 57);
  const own = highLowMarkFigures(input);
  assert.equal(
    clearOfLegend(highLowMarkTextBox(own, PRICE_TEXT), TILE_LEGEND),
    false
  );
  const placed = placeHighLowMark(input, PRICE_TEXT, TILE_LEGEND, TILE_HEIGHT);
  assert.equal(clearOfLegend(placed.box, TILE_LEGEND), true);
  // Under the price: the wedge points at it from below, the text row is the leader's height under.
  assert.deepEqual(placed.wedge[1], { x: 122, y: 59 });
  assert.deepEqual(placed.leader, [
    { x: 122, y: 59 },
    { x: 122, y: 64 },
    { x: 127, y: 64 },
  ]);
  assert.deepEqual(placed.text, { x: 132, y: 64, align: "left" });
});

test("a high mark that touches the end of a legend row moves to the other side of its bar", () => {
  // The 1h tile: the Vol value ends where the text (left of the bar, right half) starts.
  const legend = [box(9, 42, 28, 56), box(150, 42, 210, 56)];
  const input = highMark(249, 57);
  const placed = placeHighLowMark(input, PRICE_TEXT, legend, TILE_HEIGHT);
  assert.equal(clearOfLegend(placed.box, legend), true);
  assert.deepEqual(placed.text, { x: 259, y: 50, align: "left" });
  // Still above the price, as klinecharts draws it.
  assert.deepEqual(placed.wedge, highLowMarkFigures(input).wedge);
});

test("a high under the legend gets its text under the legend's last row it would touch", () => {
  // 390 px: the symbol row wraps onto three lines over the high of the bar, then the Vol row
  // and the collapse chevron.
  const legend = [
    box(8, 4, 220, 20),
    box(8, 22, 220, 38),
    box(8, 40, 118, 56),
    box(8, 58, 160, 74),
    box(8, 76, 30, 88),
  ];
  const input = highMark(100, 45);
  const placed = placeHighLowMark(input, PRICE_TEXT, legend, TILE_HEIGHT);
  assert.equal(clearOfLegend(placed.box, legend), true);
  // Under the third line, then under the Vol row (y 74) with the clearance: top 76, row 81.
  // The chevron is left of the text.
  assert.deepEqual(placed.text, { x: 110, y: 81, align: "left" });
  assert.deepEqual(placed.leader, [
    { x: 100, y: 47 },
    { x: 100, y: 81 },
    { x: 105, y: 81 },
  ]);
});

test("bug 00222: a high mark at the pane buttons moves under them and reads in full", () => {
  // 1440x900 trade page, price pane 716 px wide and 251 px high: the legend at the left (symbol
  // line, change, Vol row, chevron), the pane buttons at the top right. The high bar is 619 px
  // from the left and its high 38 px from the top; its text "0.007261" is 48 px wide.
  const texts = [
    box(8, 6, 477, 20),
    box(8, 24, 116, 38),
    box(8, 42, 132, 56),
    box(16, 66, 28, 78),
  ];
  const buttons = box(604, 4, 702, 42);
  const size = { width: 48, height: 10 };
  const input: HighLowMarkInput = {
    x: 619,
    y: 38,
    side: -1,
    width: 716,
    textOffset: 5,
  };
  // klinecharts' place ends the text under the buttons' left edge ("0.00726" showed).
  const own = highLowMarkFigures(input);
  assert.equal(clearOfLegend(highLowMarkTextBox(own, size), texts), true);
  assert.equal(clearOfLegend(highLowMarkTextBox(own, size), [buttons]), false);
  // The other side of the bar is under the buttons too: the text goes under the price, below
  // the buttons, still left of the bar.
  const legend = [...texts, buttons];
  const placed = placeHighLowMark(input, size, legend, 251);
  assert.equal(clearOfLegend(placed.box, legend), true);
  assert.deepEqual(placed.text, { x: 609, y: 49, align: "right" });
  assert.deepEqual(placed.leader, [
    { x: 619, y: 40 },
    { x: 619, y: 49 },
    { x: 614, y: 49 },
  ]);
  // A high left of the buttons keeps klinecharts' place.
  const left = { ...input, x: 540 };
  assert.deepEqual(
    placeHighLowMark(left, size, legend, 251).text,
    highLowMarkFigures(left).text
  );
});

test("bug 00228: a low mark moved under the legend goes under the order labels there and reads in full", () => {
  // 1440x900 trade page, price pane 716 px wide and 375 px high: the legend at the left (symbol
  // line, change, Vol row, chevron). The candles are squeezed under the symbol line: the low
  // bar is 101 px from the left and its low 40 px from the top; its text is 48 px wide. An
  // order line at the Vol row has its label and cancel button moved under the legend, at
  // 121-316 × 57-79; the next order line's label keeps its row, at 75-97.
  const texts = [
    box(8, 4, 470, 20),
    box(8, 22, 140, 36),
    box(8, 40, 150, 56),
    box(16, 62, 28, 74),
  ];
  const orders = [box(121, 57, 316, 79), box(121, 75, 316, 97)];
  const size = { width: 48, height: 10 };
  const input: HighLowMarkInput = {
    x: 101,
    y: 40,
    side: 1,
    width: 716,
    textOffset: 5,
  };
  // Clear of the legend texts only, the text went right under the Vol row, where the first
  // order's cancel button covers it ("└ 0.00" showed).
  const underLegend = placeHighLowMark(input, size, texts, 375);
  assert.equal(underLegend.text.y, 63);
  assert.equal(clearOfLegend(underLegend.box, orders), false);
  // Clear of the order labels too, it goes under both of them, with the leader down to it.
  const boxes = [...texts, ...orders];
  const placed = placeHighLowMark(input, size, boxes, 375);
  assert.equal(clearOfLegend(placed.box, boxes), true);
  assert.deepEqual(placed.text, { x: 111, y: 104, align: "left" });
  assert.deepEqual(placed.leader, [
    { x: 101, y: 42 },
    { x: 101, y: 104 },
    { x: 106, y: 104 },
  ]);
  // Lower in the pane, a high whose text would sit under a right-aligned order label on its
  // row (and on the other side of the bar too) goes under its price, below that label.
  const high: HighLowMarkInput = { ...input, x: 600, y: 200, side: -1 };
  const label = box(520, 182, 712, 204);
  assert.equal(
    clearOfLegend(highLowMarkTextBox(highLowMarkFigures(high), size), [label]),
    false
  );
  const below = placeHighLowMark(high, size, [label], 375);
  assert.equal(clearOfLegend(below.box, [label]), true);
  assert.deepEqual(below.text, { x: 590, y: 211, align: "right" });
});

test("bug 00229: a low mark at the scroll button moves above its price and reads in full", () => {
  // 390x844 trade page, price pane 280 px wide and 413 px high: the "Scroll to the most recent
  // bar" button at its bottom right, 4 px from its edges. The low bar is 276 px from the left, at
  // the pane's right end, and its low 379 px from the top; its text "0.007251" is 45 px wide.
  const scroll = box(248, 381, 276, 409);
  const size = { width: 45, height: 10 };
  const input: HighLowMarkInput = {
    x: 276,
    y: 379,
    side: 1,
    width: 280,
    textOffset: 5,
  };
  // klinecharts' place ends the text under the button ("0.007" showed left of it). The other
  // side of the bar is outside the pane, and under the price there is no room under the button.
  const own = highLowMarkFigures(input);
  assert.equal(clearOfLegend(highLowMarkTextBox(own, size), [scroll]), false);
  // Above the price instead, still left of the bar: the wedge points at the low from above.
  const placed = placeHighLowMark(input, size, [scroll], 413);
  assert.equal(clearOfLegend(placed.box, [scroll]), true);
  assert.deepEqual(placed.text, { x: 266, y: 372, align: "right" });
  assert.deepEqual(placed.wedge, [
    { x: 274, y: 375 },
    { x: 276, y: 377 },
    { x: 278, y: 375 },
  ]);
  assert.deepEqual(placed.leader, [
    { x: 276, y: 377 },
    { x: 276, y: 372 },
    { x: 271, y: 372 },
  ]);
  // A low behind the button: its text goes up above the button, with the leader up to it.
  const behind = placeHighLowMark({ ...input, y: 395 }, size, [scroll], 413);
  assert.equal(clearOfLegend(behind.box, [scroll]), true);
  assert.deepEqual(behind.text, { x: 266, y: 374, align: "right" });
  assert.deepEqual(behind.leader, [
    { x: 276, y: 393 },
    { x: 276, y: 374 },
    { x: 271, y: 374 },
  ]);
  // A low left of the button keeps klinecharts' place, under its price.
  const left = { ...input, x: 200 };
  assert.deepEqual(
    placeHighLowMark(left, size, [scroll], 413).text,
    highLowMarkFigures(left).text
  );
});

test("wherever a mark is near the pane's bottom, its text is clear of the scroll button and in the pane", () => {
  const scroll = box(248, 381, 276, 409);
  for (let x = -40; x <= 320; x += 3) {
    for (let y = 330; y <= 400; y += 2) {
      for (const side of SIDES) {
        const placed = placeHighLowMark(
          { x, y, side, width: 280, textOffset: 5 },
          PRICE_TEXT,
          [scroll],
          413
        );
        const where = `bar at ${x}, ${y}, side ${side}`;
        assert.ok(clearOfLegend(placed.box, [scroll]), where);
        assert.ok(placed.box.left >= 0 && placed.box.right <= 280, where);
        assert.ok(placed.box.top >= 0 && placed.box.bottom <= 413, where);
      }
    }
  }
});

test("a mark keeps klinecharts' place when the legend leaves it no room in the pane", () => {
  const legend = [box(0, 0, TILE_WIDTH, 60)];
  const input = highMark(122, 40);
  const placed = placeHighLowMark(input, PRICE_TEXT, legend, 70);
  assert.deepEqual(placed.text, highLowMarkFigures(input).text);
});

test("wherever the high is, its text is clear of the legend, or in klinecharts' place without room", () => {
  for (let x = -40; x <= TILE_WIDTH + 40; x += 3) {
    for (let y = 8; y <= 120; y += 4) {
      for (const side of SIDES) {
        const input = { ...highMark(x, y), side };
        const placed = placeHighLowMark(
          input,
          PRICE_TEXT,
          TILE_LEGEND,
          TILE_HEIGHT
        );
        const where = `bar at ${x}, ${y}, side ${side}`;
        assert.ok(clearOfLegend(placed.box, TILE_LEGEND), where);
        assert.ok(
          placed.box.left >= 0 && placed.box.right <= TILE_WIDTH,
          where
        );
        assert.ok(placed.box.bottom <= TILE_HEIGHT, where);
      }
    }
  }
});

/**
 * The price pane legend of the 390x844 trade page, in pane pixels (the pane is 280 px wide and
 * 413 px high): the symbol row, the O/H and L/C rows, the change row and the collapse chevron.
 */
const PHONE_LEGEND: readonly PaneBox[] = [
  box(8, 6, 170, 22),
  box(8, 24, 166, 38),
  box(8, 42, 166, 56),
  box(8, 60, 142, 74),
  box(18, 80, 30, 92),
];

const PHONE_WIDTH = 280;
const PHONE_HEIGHT = 413;

/** A price text 45 px wide ("0.007260") in the marks' 10 px text. */
const PHONE_PRICE = { width: 45, height: 10 };

/** The high (above its price) and the low (under it) of bars at `highX` and `lowX`. */
function phoneMarks(
  [highX, highY]: readonly [number, number],
  [lowX, lowY]: readonly [number, number],
  width = PHONE_WIDTH
): { high: HighLowMarkToPlace; low: HighLowMarkToPlace } {
  const input = (x: number, y: number, side: -1 | 1): HighLowMarkToPlace => ({
    input: { x, y, side, width, textOffset: 5 },
    size: PHONE_PRICE,
  });
  return { high: input(highX, highY, -1), low: input(lowX, lowY, 1) };
}

/** The strokes of a mark's wedge and leader, one box per segment. */
function strokes({ wedge, leader }: PlacedHighLowMark): PaneBox[] {
  return [wedge, leader].flatMap((points) =>
    points.slice(1).map((to, index) => {
      const from = points[index] ?? to;
      return box(
        Math.min(from.x, to.x),
        Math.min(from.y, to.y),
        Math.max(from.x, to.x),
        Math.max(from.y, to.y)
      );
    })
  );
}

/**
 * The two marks read in full: their texts keep a leader's length (5 px) apart side by side and
 * clear of each other's wedge and leader, and neither wedge nor leader crosses the other's text.
 */
function assertApart({ high, low }: PlacedHighLowMarks, where: string): void {
  const widened = (mark: PlacedHighLowMark) => ({
    ...mark.box,
    left: mark.box.left - 5,
    right: mark.box.right + 5,
  });
  assert.ok(clearOfLegend(widened(high), [low.box]), `texts touch, ${where}`);
  assert.ok(clearOfLegend(high.box, strokes(low)), `low leader, ${where}`);
  assert.ok(clearOfLegend(low.box, strokes(high)), `high leader, ${where}`);
}

test("bug 00239: under the legend at 390 px, the high and low of nearby bars keep apart and read in full", () => {
  // The high bar 40 px right of the low bar, both prices at the legend rows. Placed alone, both
  // texts went under the legend onto one row: "0.007260" ended on the start of "0.007305", with
  // the high's leader through the low's text.
  const { high, low } = phoneMarks([102, 30], [62, 52]);
  const highAlone = placeHighLowMark(
    high.input,
    high.size,
    PHONE_LEGEND,
    PHONE_HEIGHT
  );
  const lowAlone = placeHighLowMark(
    low.input,
    low.size,
    PHONE_LEGEND,
    PHONE_HEIGHT
  );
  assert.equal(highAlone.text.y, lowAlone.text.y);
  assert.equal(clearOfLegend(lowAlone.box, [highAlone.box]), false);

  // Together: the high keeps its place under the legend, the low goes on the row under it.
  const marks = placeHighLowMarks(high, low, PHONE_LEGEND, PHONE_HEIGHT);
  assert.deepEqual(marks.high, highAlone);
  assert.deepEqual(marks.low.text, { x: 72, y: 93, align: "left" });
  assert.deepEqual(marks.low.leader, [
    { x: 62, y: 54 },
    { x: 62, y: 93 },
    { x: 67, y: 93 },
  ]);
  assertApart(marks, "00239");
  assert.ok(clearOfLegend(marks.low.box, PHONE_LEGEND));
});

test("the low of a bar under the high's text goes first, so no leader runs down through a text", () => {
  // The low bar 20 px right of the high bar: under the high's text on the row below, the low's
  // leader would run down through "0.007305". The low takes the first row, the high the next.
  const { high, low } = phoneMarks([62, 30], [82, 52]);
  const marks = placeHighLowMarks(high, low, PHONE_LEGEND, PHONE_HEIGHT);
  assert.deepEqual(marks.low.text, { x: 92, y: 81, align: "left" });
  assert.deepEqual(marks.high.text, { x: 72, y: 93, align: "left" });
  assert.deepEqual(marks.high.leader, [
    { x: 62, y: 32 },
    { x: 62, y: 93 },
    { x: 67, y: 93 },
  ]);
  assertApart(marks, "low first");
});

test("two texts that face each other over each other's bars: the first one turns to the other side", () => {
  // A legend across most of the pane. The high bar left of the middle (text to its right), the
  // low bar right of it (text to its left), 30 px apart: in either order the second leader
  // would cross the first text. The high's text turns left of its bar.
  const legend = [
    box(8, 6, 230, 22),
    box(8, 24, 230, 38),
    box(8, 42, 230, 56),
    box(8, 60, 230, 74),
    box(18, 80, 30, 92),
  ];
  const { high, low } = phoneMarks([130, 30], [160, 52]);
  const marks = placeHighLowMarks(high, low, legend, PHONE_HEIGHT);
  assert.deepEqual(marks.high.text, { x: 120, y: 81, align: "right" });
  assert.deepEqual(marks.low.text, { x: 150, y: 93, align: "right" });
  assertApart(marks, "facing");
  assert.ok(clearOfLegend(marks.high.box, legend));
  assert.ok(clearOfLegend(marks.low.box, legend));
});

test("marks clear of each other keep the places they take alone", () => {
  // The high and low bars (x, price y): far apart, the high under the legend with the low's
  // text clear of it, and both on one bar in a flat range.
  const bars: readonly (readonly [
    readonly [number, number],
    readonly [number, number],
  ])[] = [
    [
      [250, 200],
      [40, 300],
    ],
    [
      [102, 30],
      [230, 52],
    ],
    [
      [100, 150],
      [100, 158],
    ],
  ];
  for (const [highAt, lowAt] of bars) {
    const { high, low } = phoneMarks(highAt, lowAt);
    const marks = placeHighLowMarks(high, low, PHONE_LEGEND, PHONE_HEIGHT);
    const where = `high at ${highAt.join(", ")}, low at ${lowAt.join(", ")}`;
    assert.deepEqual(
      marks.high,
      placeHighLowMark(high.input, high.size, PHONE_LEGEND, PHONE_HEIGHT),
      where
    );
    assert.deepEqual(
      marks.low,
      placeHighLowMark(low.input, low.size, PHONE_LEGEND, PHONE_HEIGHT),
      where
    );
  }
});

test("wherever the high and low bars are at the legend rows, both marks read in full", () => {
  for (let highX = -10; highX <= PHONE_WIDTH + 10; highX += 6) {
    for (let lowX = -10; lowX <= PHONE_WIDTH + 10; lowX += 6) {
      for (let highY = 10; highY <= 90; highY += 16) {
        for (const gap of [0, 6, 22, 40]) {
          const { high, low } = phoneMarks([highX, highY], [lowX, highY + gap]);
          const marks = placeHighLowMarks(
            high,
            low,
            PHONE_LEGEND,
            PHONE_HEIGHT
          );
          const where = `high at ${highX}, ${highY}, low at ${lowX}, ${highY + gap}`;
          assertApart(marks, where);
          for (const mark of [marks.high, marks.low]) {
            assert.ok(clearOfLegend(mark.box, PHONE_LEGEND), where);
            assert.ok(
              mark.box.left >= 0 && mark.box.right <= PHONE_WIDTH,
              where
            );
          }
        }
      }
    }
  }
});

test("with Status line Background, a high mark beside a wrapped legend row moves out of the row's background", () => {
  // 390 px: the symbol row wraps onto three lines, so its background box is as wide as the
  // legend; its third line's text ends at 100 px. Then the Vol row. The high bar at 120 px (left
  // half: the text right of the bar), its high 45 px from the top, under the second line's text;
  // the low far below the legend.
  const texts = [
    box(8, 6, 270, 22),
    box(8, 24, 275, 38),
    box(8, 42, 100, 56),
    box(8, 60, 142, 74),
  ];
  const backgrounds = [box(8, 6, 272, 56), box(8, 60, 142, 74)];
  const { high, low } = phoneMarks([120, 45], [60, 300]);
  const over = { texts, buttons: [], lines: [], previews: [], controls: [] };
  // Background off: the text goes under its price, clear of the texts, inside the row's box.
  const off = placeHighLowMarksClearOf(
    high,
    low,
    { ...over, backgrounds: [] },
    PHONE_HEIGHT
  );
  assert.deepEqual(off.high.text, { x: 130, y: 52, align: "left" });
  assert.equal(clearOfLegend(off.high.box, backgrounds), false);
  // Background on: the row's box would dim it, so it goes under that box and, as the Vol row's
  // box is in its way there too, under that one, where it reads in full.
  const on = placeHighLowMarksClearOf(
    high,
    low,
    { ...over, backgrounds },
    PHONE_HEIGHT
  );
  assert.deepEqual(on.high.text, { x: 130, y: 81, align: "left" });
  assert.ok(clearOfLegend(on.high.box, [...texts, ...backgrounds]));
  assert.deepEqual(on.low, off.low);
});

/**
 * The price pane of the 390x844 trade page with RSI added, in pane pixels (280 px wide, 272 px
 * high): the legend's texts (the symbol row, the O, H, L and C rows, the change row, the Vol row
 * and the collapse chevron).
 */
const SHORT_PANE_LEGEND: readonly PaneBox[] = [
  box(9, 5, 150, 19),
  box(9, 22, 74, 34),
  box(9, 38, 74, 50),
  box(9, 55, 74, 67),
  box(9, 71, 74, 83),
  box(9, 87, 132, 99),
  box(9, 104, 142, 116),
  box(18, 130, 30, 142),
];

const SHORT_PANE_HEIGHT = 272;

/** A line label 20 px high from `left` to `right` on the row `y` of the short pane. */
function shortPaneLabel(
  left: number,
  right: number,
  y: number,
  preview: boolean
): StackedLineLabel {
  return {
    row: box(left, y - 10, right, y + 10),
    height: SHORT_PANE_HEIGHT,
    width: PHONE_WIDTH,
    preview,
  };
}

/**
 * Under the legend: an alert label on its line and a position label under it, then four grid
 * preview ("SIM") lines, the last two at 0.007090 (row 228) and 0.007087 (row 244), whose labels
 * stack (the last one 6 px under its line).
 */
const SHORT_PANE_LINES = new Map<string, StackedLineLabel>([
  ["alert", shortPaneLabel(46, 280, 132, false)],
  ["position", shortPaneLabel(58, 198, 154, false)],
  ["sim-1", shortPaneLabel(62, 266, 176, true)],
  ["sim-2", shortPaneLabel(62, 266, 198, true)],
  ["sim-3", shortPaneLabel(62, 266, 228, true)],
  ["sim-4", shortPaneLabel(62, 266, 244, true)],
]);

/** The boxes of `placed` whose line labels are, or are not, preview line labels. */
function shortPaneBoxes(
  placed: ReadonlyMap<string, PaneBox>,
  preview: boolean
): PaneBox[] {
  return Array.from(placed)
    .filter(([key]) => SHORT_PANE_LINES.get(key)?.preview === preview)
    .map(([, placedBox]) => placedBox);
}

test("bug 00342: a low mark at a SIM label's price with no place clear of the SIM labels: they give way to it", () => {
  // The high bar at the left edge under the symbol row, the low bar at 0.007087. The high's
  // text goes under its price, under the legend and all line labels, to the only room left at
  // the pane's bottom. The low's text then has no place clear of the labels: before, it stayed
  // in klinecharts' place, under the SIM label of its own price.
  const { high, low } = phoneMarks([10, 8], [60, 244]);
  const free = stackLineLabels(SHORT_PANE_LINES, SHORT_PANE_LEGEND);
  const fixed = shortPaneBoxes(free, false);
  const previews = shortPaneBoxes(free, true);
  assert.deepEqual(free.get("sim-4"), box(62, 240, 266, 260));
  const asBefore = placeHighLowMarks(
    high,
    low,
    [...SHORT_PANE_LEGEND, ...fixed, ...previews],
    SHORT_PANE_HEIGHT
  );
  assert.equal(clearOfLegend(asBefore.low.box, previews), false);

  const marks = placeHighLowMarksClearOf(
    high,
    low,
    {
      texts: SHORT_PANE_LEGEND,
      buttons: [],
      backgrounds: [],
      lines: fixed,
      previews,
      controls: [],
    },
    SHORT_PANE_HEIGHT
  );
  // The high keeps its place at the bottom, clear of every label. The low keeps klinecharts'
  // place, clear of the legend and of the alert and position labels, and the SIM labels give
  // way to the marks.
  assert.deepEqual(marks.high.text, { x: 20, y: 267, align: "left" });
  assert.deepEqual(marks.low.text, { x: 70, y: 251, align: "left" });
  assert.equal(marks.previewsGiveWay, true);
  assertApart(marks, "00342");
  for (const mark of [marks.high, marks.low]) {
    assert.ok(clearOfLegend(mark.box, [...SHORT_PANE_LEGEND, ...fixed]));
  }

  // The SIM labels placed again with the marks' texts: the 0.007087 label has no place within
  // one label row of its line, so only its line is drawn; the others keep their places. No
  // line label covers either mark.
  const drawn = stackLineLabels(SHORT_PANE_LINES, SHORT_PANE_LEGEND, [
    marks.high.box,
    marks.low.box,
  ]);
  assert.equal(drawn.has("sim-4"), false);
  for (const key of ["alert", "position", "sim-1", "sim-2", "sim-3"]) {
    assert.deepEqual(drawn.get(key), free.get(key), key);
  }
  for (const mark of [marks.high, marks.low]) {
    assert.ok(clearOfLegend(mark.box, Array.from(drawn.values())));
  }
});

test("wherever the high and low are in the short pane with SIM labels, no line label covers a mark", () => {
  for (let highX = -10; highX <= 290; highX += 10) {
    for (let highY = 5; highY <= 120; highY += 23) {
      for (let lowX = -10; lowX <= 290; lowX += 10) {
        for (const lowY of [228, 236, 244, 250]) {
          const { high, low } = phoneMarks([highX, highY], [lowX, lowY]);
          const free = stackLineLabels(SHORT_PANE_LINES, SHORT_PANE_LEGEND);
          const marks = placeHighLowMarksClearOf(
            high,
            low,
            {
              texts: SHORT_PANE_LEGEND,
              buttons: [],
              backgrounds: [],
              lines: shortPaneBoxes(free, false),
              previews: shortPaneBoxes(free, true),
              controls: [],
            },
            SHORT_PANE_HEIGHT
          );
          // The SIM labels placed again with the marks' texts when they give way to them.
          const drawn = stackLineLabels(
            SHORT_PANE_LINES,
            SHORT_PANE_LEGEND,
            marks.previewsGiveWay ? [marks.high.box, marks.low.box] : []
          );
          const where = `high at ${highX}, ${highY}, low at ${lowX}, ${lowY}`;
          assertApart(marks, where);
          for (const mark of [marks.high, marks.low]) {
            assert.ok(
              clearOfLegend(mark.box, [
                ...SHORT_PANE_LEGEND,
                ...Array.from(drawn.values()),
              ]),
              where
            );
          }
        }
      }
    }
  }
});

test("a mark with a place clear of a SIM label keeps it, and the SIM label keeps its row", () => {
  // A SIM label on the low's row in the middle of a tall pane: the low's text goes under it,
  // as for any line label, and the SIM label is not asked to give way.
  const sim = box(62, 190, 266, 210);
  const { high, low } = phoneMarks([200, 40], [100, 200]);
  const marks = placeHighLowMarksClearOf(
    high,
    low,
    {
      texts: PHONE_LEGEND,
      buttons: [],
      backgrounds: [],
      lines: [],
      previews: [sim],
      controls: [],
    },
    PHONE_HEIGHT
  );
  assert.deepEqual(marks.low.text, { x: 110, y: 217, align: "left" });
  assert.equal(marks.previewsGiveWay, false);
  assert.ok(clearOfLegend(marks.low.box, [sim]));
});

test("a mark is not left under a label when the other order reads both in full", () => {
  // A label row across the pane over the high's price, a column of labels under it down to
  // 254 px, and a legend block above the low's text column. Placed first, the high's text goes
  // down to the only room under the column, and the low's text then has none: it stayed under
  // the column's last label. With the low first, the low goes there and the high above its
  // price, where its column is free.
  const legend = [
    box(100, 0, 140, 98),
    box(0, 100, 280, 120),
    ...[134, 156, 178, 200, 222, 244].map((y) => box(40, y - 10, 270, y + 10)),
  ];
  const { high, low } = phoneMarks([200, 112], [180, 240]);
  const marks = placeHighLowMarks(high, low, legend, 274);
  assert.deepEqual(marks.low.text, { x: 170, y: 261, align: "right" });
  assert.deepEqual(marks.high.text, { x: 190, y: 93, align: "right" });
  assertApart(marks, "low first");
  assert.ok(clearOfLegend(marks.high.box, legend));
  assert.ok(clearOfLegend(marks.low.box, legend));
  assert.equal(marks.previewsGiveWay, false);
});
