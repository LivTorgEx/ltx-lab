// The in-pane high and low marks (Display row "High and low marks"): the visible
// range's highest high and lowest low, drawn with klinecharts' own figures, styles
// (`candle.priceMark.high/low`) and price texts, as klinecharts' `candle.priceMark.high/low`
// draws them. klinecharts anchors its mark at the bar's centre, which lies outside the pane for
// the bar at the edge that is only partly in view (or not at all), and then cuts the price text
// at the pane's edge ("69.2" for "69.210"). The chart draws the marks itself, with the anchor
// kept inside the pane, so the whole price always shows. A price text that would sit under the
// legend's text, a legend row's Status line Background, the pane buttons or the "Scroll to the
// most recent bar" button (HTML over the canvas), or under a position, alert, open order or
// preview ("SIM") line's label (an overlay, drawn over it), moves clear of them
// (`placeHighLowMark`). A mark with no place clear of the preview line labels moves clear of the
// rest, and the preview line labels give way to both marks (`placeHighLowMarks`), so no line
// label covers either. The two marks also keep clear of each other: the second keeps its text
// off the first's text, wedge and leader, and its wedge and leader off the first's text
// (`placeHighLowMarks`).

import {
  getFigureClass,
  utils,
  type Bounding,
  type CandleHighLowPriceMarkStyle,
  type Chart,
  type Coordinate,
  type KLineData,
  type LineAttrs,
  type LineStyle,
  type TextAttrs,
  type TextStyle,
  type VisibleRange,
  type XAxis,
  type YAxis,
} from "klinecharts";

import { realBarCount } from "../forecast/forecastData";
import {
  bottomAboveLegend,
  clearOfLegend,
  dropPlacedLabel,
  placeClearOfLegend,
  topBelowLegend,
  type LabelSize,
  type LineLabelLayers,
  type PaneBox,
  type PlacedLabel,
} from "../legend/legendArea";
import { formatAxisPrice } from "./priceScaleLabels";

/** One extreme of the visible bars: its price and the x of its bar's centre. */
export type HighLowExtreme = { price: number; x: number };

/** The visible range's highest high and lowest low. */
export type VisibleHighLow = { high: HighLowExtreme; low: HighLowExtreme };

/**
 * The visible range's high and low as klinecharts computes them for its marks: over the bars of
 * `realFrom` to `realTo` (exclusive), the first bar with the highest high and the first with the
 * lowest low. The range includes the bar at each edge that is only partly in view, so the price
 * axis and the marks agree. `null` without a bar.
 */
export function visibleHighLow(
  dataList: readonly KLineData[],
  range: Pick<VisibleRange, "realFrom" | "realTo">,
  toX: (index: number) => number
): VisibleHighLow | null {
  let high: HighLowExtreme | null = null;
  let low: HighLowExtreme | null = null;
  const end = Math.min(range.realTo, dataList.length);
  for (let index = Math.max(range.realFrom, 0); index < end; index += 1) {
    const bar = dataList[index];
    if (bar === undefined) {
      continue;
    }
    if (Number.isFinite(bar.high) && (high === null || bar.high > high.price)) {
      high = { price: bar.high, x: toX(index) };
    }
    if (Number.isFinite(bar.low) && (low === null || bar.low < low.price)) {
      low = { price: bar.low, x: toX(index) };
    }
  }
  return high === null || low === null ? null : { high, low };
}

/** Gap from the price to the wedge's tip and from the tip to the arms, px (klinecharts'). */
const WEDGE_OFFSET = 2;

/** Half width of the wedge, px (klinecharts'). */
const WEDGE_HALF_WIDTH = 2;

/** Height of the leader from the wedge's tip to the text row, px (klinecharts'). */
const LEADER_HEIGHT = 5;

/** Length of the leader along the text row, px (klinecharts'). */
const LEADER_LENGTH = 5;

/**
 * Closest distance of the anchor to the pane's left and right edge, px: the wedge's arms and the
 * 1 px leader stay inside the pane.
 */
const EDGE_INSET = WEDGE_HALF_WIDTH + 1;

/** Where a mark is drawn. */
export type HighLowMarkInput = {
  /** x of the bar's centre; it can be outside the pane. */
  x: number;
  /** y of the price. */
  y: number;
  /** `-1`: the mark points at the price from above; `1`: from below. */
  side: -1 | 1;
  /** Width of the pane, px. */
  width: number;
  /** Gap from the leader's end to the text (`textOffset` of the mark's style), px. */
  textOffset: number;
};

/** The figures of one mark, in pane pixels. */
export type HighLowMarkFigures = {
  /** The wedge whose tip points at the price. */
  wedge: Coordinate[];
  /** The leader from the wedge's tip to the text row and along it. */
  leader: Coordinate[];
  /** The price text's anchor: it ends there (`"right"`) or starts there (`"left"`). */
  text: { x: number; y: number; align: "left" | "right" };
};

/** How a mark is laid out around its anchor. */
type MarkLayout = {
  /** `-1`: the wedge points at the price from above; `1`: from below. */
  side: -1 | 1;
  /** y of the text row; the leader runs from the wedge's tip to it. */
  rowY: number;
  /** The text is to the left of the anchor. */
  toLeft: boolean;
};

/** The anchor's x: the bar's centre kept inside the pane. */
function anchorX({ x, width }: Pick<HighLowMarkInput, "x" | "width">): number {
  return Math.min(Math.max(x, EDGE_INSET), width - EDGE_INSET);
}

/** klinecharts' text row: the leader's height from the wedge's tip on `side` of the price. */
function rowYOf(y: number, side: -1 | 1): number {
  return y + side * (WEDGE_OFFSET + LEADER_HEIGHT);
}

function markFigures(
  input: HighLowMarkInput,
  { side, rowY, toLeft }: MarkLayout
): HighLowMarkFigures {
  const x = anchorX(input);
  const tipY = input.y + side * WEDGE_OFFSET;
  const armsY = tipY + side * WEDGE_OFFSET;
  const leaderEndX = toLeft ? x - LEADER_LENGTH : x + LEADER_LENGTH;
  return {
    wedge: [
      { x: x - WEDGE_HALF_WIDTH, y: armsY },
      { x, y: tipY },
      { x: x + WEDGE_HALF_WIDTH, y: armsY },
    ],
    leader: [
      { x, y: tipY },
      { x, y: rowY },
      { x: leaderEndX, y: rowY },
    ],
    text: {
      x: toLeft ? leaderEndX - input.textOffset : leaderEndX + input.textOffset,
      y: rowY,
      align: toLeft ? "right" : "left",
    },
  };
}

/**
 * klinecharts' mark (`CandleHighLowPriceView`): a wedge at the price, a leader to the text row
 * and the price text, to the left of the anchor in the right half of the pane and to its right
 * otherwise. The anchor is the bar's centre kept inside the pane, so the text never crosses the
 * pane's edge; a bar fully in view keeps klinecharts' place.
 */
export function highLowMarkFigures(
  input: HighLowMarkInput
): HighLowMarkFigures {
  return markFigures(input, {
    side: input.side,
    rowY: rowYOf(input.y, input.side),
    toLeft: anchorX(input) > input.width / 2,
  });
}

/** The box of the price text of `figures`, for a text of `size` (centred on its row). */
export function highLowMarkTextBox(
  { text }: HighLowMarkFigures,
  size: LabelSize
): PaneBox {
  const left = text.align === "right" ? text.x - size.width : text.x;
  return {
    left,
    top: text.y - size.height / 2,
    right: left + size.width,
    bottom: text.y + size.height / 2,
  };
}

/** A mark as it is drawn: its figures and the box of its price text. */
export type PlacedHighLowMark = HighLowMarkFigures & PlacedLabel;

/**
 * Where a mark is drawn when `legend` are the boxes laid over it (pane pixels): the price pane
 * legend's texts and icons, its pane buttons and the other controls over the pane, such as the
 * "Scroll to the most recent bar" button (HTML over the canvas), and the position, alert, open
 * order and preview line labels (overlays, drawn over the mark):
 * 1. klinecharts' place (`highLowMarkFigures`) when its price text is clear of them;
 * 2. else the same row with the text on the other side of the anchor, when it fits in the pane
 *    and is clear;
 * 3. else under the price, the text row moved down under the boxes it would touch, with the
 *    leader from the wedge's tip down to it, when it fits above the pane's bottom (`height`);
 * 4. else above the price, the text row moved up above the boxes it would touch, with the
 *    leader from the wedge's tip up to it, when it fits below the pane's top (a box at the
 *    pane's bottom leaves no room under it);
 * 5. else klinecharts' place.
 *
 * With `otherSide` (`placeHighLowMarks`, for a mark whose text would cover the other mark's
 * leader), steps 1 and 2 swap, and steps 3 and 4 put the text on the other side of the anchor.
 */
export function placeHighLowMark(
  input: HighLowMarkInput,
  size: LabelSize,
  legend: readonly PaneBox[],
  height: number,
  otherSide = false
): PlacedHighLowMark {
  const withBox = (figures: HighLowMarkFigures): PlacedHighLowMark => ({
    ...figures,
    box: highLowMarkTextBox(figures, size),
  });
  const placed = (layout: MarkLayout) => withBox(markFigures(input, layout));
  const own = withBox(highLowMarkFigures(input));
  const beside = placed({
    side: input.side,
    rowY: own.text.y,
    toLeft: own.text.align === "left",
  });
  const onRow: readonly [PlacedHighLowMark, boolean][] = [
    [own, clearOfLegend(own.box, legend)],
    [
      beside,
      beside.box.left >= 0 &&
        beside.box.right <= input.width &&
        clearOfLegend(beside.box, legend),
    ],
  ];
  const kept = (otherSide ? [...onRow].reverse() : onRow).find(
    ([, clear]) => clear
  );
  if (kept !== undefined) {
    return kept[0];
  }
  const toLeft = (own.text.align === "right") !== otherSide;
  const under = placed({ side: 1, rowY: rowYOf(input.y, 1), toLeft });
  const top = topBelowLegend(under.box, legend, height);
  if (top !== null) {
    return placed({ side: 1, rowY: top + size.height / 2, toLeft });
  }
  const over = placed({ side: -1, rowY: rowYOf(input.y, -1), toLeft });
  const bottom = bottomAboveLegend(over.box, legend);
  return bottom === null
    ? own
    : placed({ side: -1, rowY: bottom - size.height / 2, toLeft });
}

/** A mark to place: where it points and the size of its price text. */
export type HighLowMarkToPlace = { input: HighLowMarkInput; size: LabelSize };

/**
 * The high and low marks as they are drawn; `previewsGiveWay`: the preview ("SIM") line labels
 * give way to both marks, as one of them had no place clear of them. They then keep clear of the
 * other mark's text too, so a preview label that moves off one mark never lands on the other.
 */
export type PlacedHighLowMarks = {
  high: PlacedHighLowMark;
  low: PlacedHighLowMark;
  previewsGiveWay: boolean;
};

/**
 * How far apart the two marks' price texts stay side by side on one row, px, beyond the
 * clearance: a leader's length, so two prices never read as one ("0.0072600.007305").
 */
const TEXTS_APART = LEADER_LENGTH;

/**
 * The boxes of the strokes through `points`, one per segment (a stroke along a row is 0 px
 * tall).
 */
function strokeBoxes(points: readonly Coordinate[]): PaneBox[] {
  const boxes: PaneBox[] = [];
  let from: Coordinate | null = null;
  for (const to of points) {
    if (from !== null) {
      boxes.push({
        left: Math.min(from.x, to.x),
        top: Math.min(from.y, to.y),
        right: Math.max(from.x, to.x),
        bottom: Math.max(from.y, to.y),
      });
    }
    from = to;
  }
  return boxes;
}

/** The boxes of a placed mark's wedge and leader strokes. */
function markStrokes(mark: PlacedHighLowMark): PaneBox[] {
  return [...strokeBoxes(mark.wedge), ...strokeBoxes(mark.leader)];
}

/**
 * The boxes a placed mark takes for the other mark's text: its price text, widened by
 * `TEXTS_APART` at both ends, and its wedge and leader strokes.
 */
function markBoxes(mark: PlacedHighLowMark): PaneBox[] {
  const { box } = mark;
  return [
    { ...box, left: box.left - TEXTS_APART, right: box.right + TEXTS_APART },
    ...markStrokes(mark),
  ];
}

/** One way to place the two marks: which goes first, and whether its text takes the other side. */
type MarkOrder = { highFirst: boolean; otherSide: boolean };

/**
 * The orders `placeHighLowMarks` tries after the high first on klinecharts' side: the low
 * first, then each of them first with its text on the other side of its bar.
 */
const LATER_ORDERS: readonly MarkOrder[] = [
  { highFirst: false, otherSide: false },
  { highFirst: true, otherSide: true },
  { highFirst: false, otherSide: true },
];

/**
 * A mark placed with the boxes laid over it (`placeMark`): `clear`, its text keeps clear of all
 * of them that are still drawn over it and lies within the pane's width (a text turned to the
 * other side of a bar at the pane's edge can lie outside it); `previewsGiveWay`, it had no place
 * clear of the preview ("SIM") line labels, so they give way to it.
 */
type PlacedMark = {
  mark: PlacedHighLowMark;
  clear: boolean;
  previewsGiveWay: boolean;
};

/** Whether the text of `mark` lies within the width of the pane of `input`. */
function withinWidth(
  { box }: PlacedHighLowMark,
  { width }: HighLowMarkInput
): boolean {
  return box.left >= 0 && box.right <= width;
}

/**
 * Where a mark is drawn (`placeHighLowMark`) when `fixed` are the boxes laid over it that keep
 * their places and `previews` the boxes of the preview ("SIM") line labels: clear of both where
 * it has such a place; else placed with `fixed` alone, and the preview line labels give way to
 * it (they move off its text or are not drawn), so none of them covers it.
 */
function placeMark(
  { input, size }: HighLowMarkToPlace,
  fixed: readonly PaneBox[],
  previews: readonly PaneBox[],
  height: number,
  otherSide: boolean
): PlacedMark {
  const all = [...fixed, ...previews];
  const mark = placeHighLowMark(input, size, all, height, otherSide);
  const clear = clearOfLegend(mark.box, all);
  if (clear || previews.length === 0) {
    return {
      mark,
      clear: clear && withinWidth(mark, input),
      previewsGiveWay: false,
    };
  }
  const givenWay = placeHighLowMark(input, size, fixed, height, otherSide);
  return {
    mark: givenWay,
    clear: clearOfLegend(givenWay.box, fixed) && withinWidth(givenWay, input),
    previewsGiveWay: true,
  };
}

/**
 * The marks placed in one order (`placeInOrder`). `apart`: the second one's text is clear of
 * the first one's boxes (`markBoxes`) and its wedge and leader are clear of the first one's
 * text. `covered`: how many of the two have no place clear of the boxes still drawn over them.
 * `givenWay`: how many of the two the preview line labels give way to.
 */
type MarksInOrder = {
  marks: PlacedHighLowMarks;
  apart: boolean;
  covered: number;
  givenWay: number;
};

/**
 * The marks placed in `order`: the first one alone (`placeMark`), the second clear of `legend`
 * and of the first one's boxes (`markBoxes`), each also clear of `previews` where it has such a
 * place.
 */
function placeInOrder(
  high: HighLowMarkToPlace,
  low: HighLowMarkToPlace,
  legend: readonly PaneBox[],
  previews: readonly PaneBox[],
  height: number,
  { highFirst, otherSide }: MarkOrder
): MarksInOrder {
  const [first, second] = highFirst ? [high, low] : [low, high];
  const placedFirst = placeMark(first, legend, previews, height, otherSide);
  const taken = markBoxes(placedFirst.mark);
  const placedSecond = placeMark(
    second,
    [...legend, ...taken],
    previews,
    height,
    false
  );
  const apart =
    clearOfLegend(placedSecond.mark.box, taken) &&
    markStrokes(placedSecond.mark).every((stroke) =>
      clearOfLegend(stroke, [placedFirst.mark.box])
    );
  const [placedHigh, placedLow] = highFirst
    ? [placedFirst, placedSecond]
    : [placedSecond, placedFirst];
  const both = [placedFirst, placedSecond];
  return {
    marks: {
      high: placedHigh.mark,
      low: placedLow.mark,
      previewsGiveWay: both.some(({ previewsGiveWay }) => previewsGiveWay),
    },
    apart,
    covered: both.filter(({ clear }) => !clear).length,
    givenWay: both.filter(({ previewsGiveWay }) => previewsGiveWay).length,
  };
}

/** Whether both marks of `placed` read in full with no preview line label giving way. */
function readInFull({ apart, covered, givenWay }: MarksInOrder): boolean {
  return apart && covered === 0 && givenWay === 0;
}

/**
 * Whether the marks of `tried` are drawn better than those of `best`: apart, where `best` is
 * not; or both apart, with fewer marks covered, or as many covered and fewer that the preview
 * line labels give way to.
 */
function drawnBetter(tried: MarksInOrder, best: MarksInOrder): boolean {
  if (!tried.apart) {
    return false;
  }
  if (!best.apart) {
    return true;
  }
  return (
    tried.covered < best.covered ||
    (tried.covered === best.covered && tried.givenWay < best.givenWay)
  );
}

/**
 * Where the high and low marks are drawn when `legend` are the boxes laid over them that keep
 * their places and `previews` the preview ("SIM") line labels' boxes (`placeHighLowMark`), clear
 * of each other too: one mark is placed alone, then the other one keeps its text clear of the
 * first one's text (with `TEXTS_APART` beside it), wedge and leader, so the two texts sit side
 * by side with a gap or on two rows. The second one's wedge and leader must also stay off the
 * first one's text: a leader that runs down to a lower row would otherwise cross a text above
 * it. A mark with no place clear of the preview line labels is placed clear of the rest, and the
 * preview line labels give way to both marks (`PlacedHighLowMarks.previewsGiveWay`). The orders
 * tried: the high first, then the low first, then each of them first with its text on the other
 * side of its bar (two texts that face each other over each other's bars). The first order that
 * leaves both marks clear of each other and of all these boxes wins. Without one, the order
 * that keeps the marks clear of each other with the fewest marks covered, then with the fewest
 * the preview line labels give way to, the earliest on a tie; where none keeps them clear of
 * each other, the high goes first. Two marks that are already clear of each other and of all
 * these boxes where they are placed alone keep those places.
 */
export function placeHighLowMarks(
  high: HighLowMarkToPlace,
  low: HighLowMarkToPlace,
  legend: readonly PaneBox[],
  height: number,
  previews: readonly PaneBox[] = []
): PlacedHighLowMarks {
  const highFirst = placeInOrder(high, low, legend, previews, height, {
    highFirst: true,
    otherSide: false,
  });
  if (readInFull(highFirst)) {
    return highFirst.marks;
  }
  let best = highFirst;
  for (const order of LATER_ORDERS) {
    const tried = placeInOrder(high, low, legend, previews, height, order);
    if (readInFull(tried)) {
      return tried.marks;
    }
    if (drawnBetter(tried, best)) {
      best = tried;
    }
  }
  return best.marks;
}

/** Paints one mark with klinecharts' line and text figures, in the mark's style. */
function paintMark(
  ctx: CanvasRenderingContext2D,
  text: string,
  figures: HighLowMarkFigures,
  style: CandleHighLowPriceMarkStyle
): void {
  const Line = getFigureClass<LineAttrs, Partial<LineStyle>>("line");
  const Text = getFigureClass<TextAttrs, Partial<TextStyle>>("text");
  if (Line === null || Text === null) {
    return;
  }
  const lineStyle: Partial<LineStyle> = { color: style.color };
  new Line({
    name: "line",
    attrs: { coordinates: figures.wedge },
    styles: lineStyle,
  }).draw(ctx);
  new Line({
    name: "line",
    attrs: { coordinates: figures.leader },
    styles: lineStyle,
  }).draw(ctx);
  new Text({
    name: "text",
    attrs: { ...figures.text, text, baseline: "middle" },
    styles: {
      color: style.color,
      size: style.textSize,
      family: style.textFamily,
      weight: style.textWeight,
    },
  }).draw(ctx);
}

/** What the marks are painted with: the draw parameters of a candle-pane indicator. */
export type HighLowMarksPaintParams = {
  ctx: CanvasRenderingContext2D;
  chart: Chart;
  bounding: Bounding;
  xAxis: XAxis;
  yAxis: YAxis;
};

/** Keys of the marks among the labels placed clear of the legend (`placeClearOfLegend`). */
const HIGH_MARK_LABEL = "high_mark";
const LOW_MARK_LABEL = "low_mark";

/**
 * Drops the high and low marks of `chart` from the labels placed clear of the legend
 * (`dropPlacedLabel`): a draw of the main series draws none of them, so the preview line labels
 * no longer give way to them.
 */
export function dropHighLowMarks(chart: Pick<Chart, "id">): void {
  dropPlacedLabel(chart, HIGH_MARK_LABEL);
  dropPlacedLabel(chart, LOW_MARK_LABEL);
}

/** A mark to paint: its price text in the mark's style, and where it points. */
type HighLowMarkPaint = HighLowMarkToPlace & {
  text: string;
  style: CandleHighLowPriceMarkStyle;
};

/**
 * A mark to paint, with its price text measured in the mark's font, as klinecharts' text
 * figure draws it.
 */
function markToPaint(
  text: string,
  input: HighLowMarkInput,
  style: CandleHighLowPriceMarkStyle
): HighLowMarkPaint {
  const size: LabelSize = {
    width: utils.calcTextWidth(
      text,
      style.textSize,
      style.textWeight,
      style.textFamily
    ),
    height: style.textSize,
  };
  return { text, style, input, size };
}

/** What lies over the price pane that a mark's text keeps clear of, in pane pixels. */
export type HighLowMarkObstacles = {
  /** The legend's texts and icons. */
  texts: readonly PaneBox[];
  /** The pane buttons beside or under the legend. */
  buttons: readonly PaneBox[];
  /** The legend's background boxes (each row with Status line Background): they dim it. */
  backgrounds: readonly PaneBox[];
  /**
   * The position, alert and open order line labels (drawn over the marks; they never give way to
   * a mark).
   */
  lines: readonly PaneBox[];
  /**
   * The preview ("SIM") line labels (drawn over the marks), where they are drawn when they give
   * way to no mark; they give way to a mark with no place clear of them.
   */
  previews: readonly PaneBox[];
  /** The other controls over the pane ("Scroll to the most recent bar"). */
  controls: readonly PaneBox[];
};

/**
 * Where the high and low marks are drawn in a pane `height` px tall, clear of `over` and of each
 * other (`placeHighLowMarks`; where a mark has no place clear of the preview line labels, they
 * give way to both marks). A legend row's background dims what is drawn under it, so with
 * Status line Background a mark keeps clear of the whole row box, not only of its texts.
 */
export function placeHighLowMarksClearOf(
  high: HighLowMarkToPlace,
  low: HighLowMarkToPlace,
  over: HighLowMarkObstacles,
  height: number
): PlacedHighLowMarks {
  return placeHighLowMarks(
    high,
    low,
    [
      ...over.texts,
      ...over.buttons,
      ...over.backgrounds,
      ...over.lines,
      ...over.controls,
    ],
    height,
    over.previews
  );
}

/**
 * Places the two marks clear of the legend's texts and icons, of the pane buttons, of the
 * legend's background boxes, of the line labels, of the other controls over the pane and of
 * each other (`placeHighLowMarksClearOf`) and paints them. The line labels are drawn after the
 * marks, so the marks are placed with their boxes as they are drawn next (the preview line
 * labels where they are drawn when they give way to no mark: `LineLabelLayers`), and the chart
 * draws again when a line label that moves, comes or goes, or a control that shows, hides or
 * moves, moves a mark (`placeClearOfLegend`, one label per mark). Where one mark has no place
 * clear of the preview line labels, they give way to both marks (`PlacedLabel.previewsGiveWay`).
 */
function paintPlacedMarks(
  { ctx, chart, bounding }: HighLowMarksPaintParams,
  high: HighLowMarkPaint,
  low: HighLowMarkPaint
): void {
  const place = (
    texts: readonly PaneBox[],
    buttons: readonly PaneBox[],
    controls: readonly PaneBox[],
    backgrounds: readonly PaneBox[],
    layers: LineLabelLayers
  ): PlacedHighLowMarks =>
    placeHighLowMarksClearOf(
      high,
      low,
      {
        texts,
        buttons,
        backgrounds,
        lines: layers.fixed,
        previews: layers.previews,
        controls,
      },
      bounding.height
    );
  const placedHigh = placeClearOfLegend(
    chart,
    HIGH_MARK_LABEL,
    (texts, _covers, buttons, _lines, controls, backgrounds, layers) => {
      const marks = place(texts, buttons, controls, backgrounds, layers);
      return { ...marks.high, previewsGiveWay: marks.previewsGiveWay };
    }
  );
  const placedLow = placeClearOfLegend(
    chart,
    LOW_MARK_LABEL,
    (texts, _covers, buttons, _lines, controls, backgrounds, layers) => {
      const marks = place(texts, buttons, controls, backgrounds, layers);
      return { ...marks.low, previewsGiveWay: marks.previewsGiveWay };
    }
  );
  paintMark(ctx, high.text, placedHigh, high.style);
  paintMark(ctx, low.text, placedLow, low.style);
}

/**
 * Paints the in-pane high and low marks of the visible range on the candle pane, where and when
 * klinecharts draws its own: `candle.priceMark.show` on and a candle type other than its line
 * and area (`"area"`). The texts are the prices in the symbol's price precision, formatted as the
 * price axis formats them. Each mark keeps its price text clear of the legend's texts, of the
 * pane buttons, of the legend's background boxes, of the position, alert, open order and preview
 * line labels (where a mark has no place clear of the preview line labels, they give way to both
 * marks), of the other controls over the pane ("Scroll to the most recent bar") and of the other
 * mark. A draw that paints no marks drops them (`dropHighLowMarks`).
 */
export function paintHighLowMarks(params: HighLowMarksPaintParams): void {
  const { chart, bounding, xAxis, yAxis } = params;
  const candle = chart.getStyles().candle;
  if (!candle.priceMark.show || candle.type === "area") {
    dropHighLowMarks(chart);
    return;
  }
  // The real bars only: forecast candles never set the high and low marks.
  const dataList = chart.getDataList();
  const range = chart.getVisibleRange();
  const extremes = visibleHighLow(
    dataList,
    {
      realFrom: range.realFrom,
      realTo: Math.min(range.realTo, realBarCount(dataList)),
    },
    (index) => xAxis.convertToPixel(index)
  );
  if (extremes === null) {
    dropHighLowMarks(chart);
    return;
  }
  const { high, low } = extremes;
  const highY = yAxis.convertToPixel(high.price);
  const lowY = yAxis.convertToPixel(low.price);
  const highAbove = highY < lowY;
  const { high: highStyle, low: lowStyle } = candle.priceMark;
  paintPlacedMarks(
    params,
    markToPaint(
      formatAxisPrice(chart, high.price),
      {
        x: high.x,
        y: highY,
        side: highAbove ? -1 : 1,
        width: bounding.width,
        textOffset: highStyle.textOffset,
      },
      highStyle
    ),
    markToPaint(
      formatAxisPrice(chart, low.price),
      {
        x: low.x,
        y: lowY,
        side: highAbove ? 1 : -1,
        width: bounding.width,
        textOffset: lowStyle.textOffset,
      },
      lowStyle
    )
  );
}
