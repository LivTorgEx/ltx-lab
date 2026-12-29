import type { Coordinate } from "klinecharts";

import { paletteColor, themeColor } from "../../display/chartColor";
import type { DrawingPrimitive } from "../figures";
import type {
  DrawingFill,
  DrawingHorzAlign,
  DrawingStroke,
  DrawingTextStyle,
  DrawingVertAlign,
  ImageProperties,
  TableProperties,
  TextBlockProperties,
  TextBlockTool,
} from "../types";
import type { TextMeasure } from "./lines";

/**
 * The tools of the Annotation tools group, as in TradingView: TEXT & NOTES (the text blocks and the
 * table) and CONTENT (the image).
 */
export type AnnotationTool = TextBlockTool | "table" | "image";

/**
 * Sizes of the annotation marks in px (unverified: TradingView shows the tools gated; one
 * table, so a later change edits one place):
 * - `padding`: space between a text box's edge and its text;
 * - `lineHeight`: distance between two text lines, in font sizes;
 * - `markerSize`, `stemLength`: the Note's square marker and the stem under it;
 * - `gap`: space between a marker and its text box;
 * - `pinRadius`, `pinHeight`: the Pin's head and its height from the tip;
 * - `tailWidth`, `tailLength`: the pointer of a callout, comment or price label;
 * - `cornerRadius`, `cornerSteps`: the Comment's rounded corners (points per corner);
 * - `postLength`, `plateRadius`: the Signpost's post and the plate on top of it;
 * - `flagPole`, `flagWidth`, `flagHeight`, `flagNotch`: the Flag mark;
 * - `anchorRadius`: the dot at a Price note's anchor;
 * - `markerLine`: width of stems, posts and poles;
 * - `minCellWidth`: narrowest table column.
 */
export const ANNOTATION_LAYOUT = {
  padding: 6,
  lineHeight: 1.2,
  markerSize: 18,
  stemLength: 8,
  gap: 6,
  pinRadius: 9,
  pinHeight: 26,
  tailWidth: 12,
  tailLength: 10,
  cornerRadius: 8,
  cornerSteps: 4,
  postLength: 36,
  plateRadius: 14,
  flagPole: 28,
  flagWidth: 20,
  flagHeight: 14,
  flagNotch: 6,
  anchorRadius: 3,
  markerLine: 2,
  minCellWidth: 40,
} as const;

/**
 * A fill that draws nothing but takes the pointer: a text block without a background, a
 * table without a cell fill and a glyph are still clicked anywhere inside.
 */
export const HIT_FILL: DrawingFill = {
  visible: true,
  color: paletteColor("#000000", 0),
};

/** A box on the pane (px): its top left corner and size. */
export type BoxRect = { x: number; y: number; width: number; height: number };

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/** The lines of one paragraph no wider than `width`; a word wider than it is cut. */
function wrapParagraph(
  paragraph: string,
  width: number,
  style: DrawingTextStyle,
  measure: TextMeasure
): string[] {
  const lines: string[] = [];
  let line = "";
  paragraph.split(" ").forEach((word) => {
    const joined = line === "" ? word : `${line} ${word}`;
    if (measure(joined, style) <= width) {
      line = joined;
      return;
    }
    if (line !== "") {
      lines.push(line);
    }
    line = "";
    Array.from(word).forEach((character) => {
      const longer = line + character;
      if (line !== "" && measure(longer, style) > width) {
        lines.push(line);
        line = character;
      } else {
        line = longer;
      }
    });
  });
  lines.push(line);
  return lines;
}

/**
 * The lines `content` is drawn in: one per paragraph, each wrapped at `width` (px) when it
 * is set (word wrap on). An empty paragraph stays an empty line.
 */
export function wrapTextLines(
  content: string,
  width: number | null,
  style: DrawingTextStyle,
  measure: TextMeasure
): string[] {
  return content
    .split("\n")
    .flatMap((paragraph) =>
      width === null
        ? [paragraph]
        : wrapParagraph(paragraph, width, style, measure)
    );
}

/** The size of a box of text lines. */
export type TextBlockLayout = {
  lines: readonly string[];
  style: DrawingTextStyle;
  width: number;
  height: number;
  /** Distance between two lines (px). */
  lineHeight: number;
};

/**
 * The box of `lines` in `style`: as wide as the widest line (or `width` when word wrap fixes
 * it), with the padding around.
 */
export function textBlockLayout(
  lines: readonly string[],
  style: DrawingTextStyle,
  width: number | null,
  measure: TextMeasure
): TextBlockLayout {
  const lineHeight = style.size * ANNOTATION_LAYOUT.lineHeight;
  const content =
    width ?? Math.max(0, ...lines.map((line) => measure(line, style)));
  return {
    lines,
    style,
    width: content + 2 * ANNOTATION_LAYOUT.padding,
    height: lines.length * lineHeight + 2 * ANNOTATION_LAYOUT.padding,
    lineHeight,
  };
}

/**
 * A box of `width` x `height` against `anchor`: `horzAlign` puts its left edge, middle or
 * right edge at the anchor, `vertAlign` its top, middle or bottom.
 */
export function placeBox(
  anchor: Coordinate,
  width: number,
  height: number,
  horzAlign: DrawingHorzAlign,
  vertAlign: DrawingVertAlign
): BoxRect {
  const x =
    horzAlign === "left"
      ? anchor.x
      : horzAlign === "center"
        ? anchor.x - width / 2
        : anchor.x - width;
  const y =
    vertAlign === "top"
      ? anchor.y
      : vertAlign === "middle"
        ? anchor.y - height / 2
        : anchor.y - height;
  return { x, y, width, height };
}

/** The text lines of `layout` in `rect`, aligned left, centred or right; no pointer events. */
export function textLinePrimitives(
  key: string,
  layout: TextBlockLayout,
  rect: BoxRect,
  align: DrawingHorzAlign
): DrawingPrimitive[] {
  const { padding } = ANNOTATION_LAYOUT;
  const x =
    align === "left"
      ? rect.x + padding
      : align === "center"
        ? rect.x + rect.width / 2
        : rect.x + rect.width - padding;
  const lead = (layout.lineHeight - layout.style.size) / 2;
  return layout.lines.map(
    (line, index): DrawingPrimitive => ({
      kind: "text",
      key: `${key}:${index}`,
      at: { x, y: rect.y + padding + lead + index * layout.lineHeight },
      text: line,
      style: layout.style,
      align,
      baseline: "top",
      background: null,
      border: null,
      padding: 0,
      events: false,
    })
  );
}

/** The corners of `rect`, clockwise from the top left. */
export function rectCorners(rect: BoxRect): Coordinate[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
}

/** The border of a text box: one solid pixel in its colour while shown, else none. */
function textBorder(properties: TextBlockProperties): DrawingStroke | null {
  return properties.border.visible
    ? { color: properties.border.color, width: 1, style: "solid" }
    : null;
}

/**
 * A text box: its outline filled with the background (or `HIT_FILL` without one) and
 * outlined by the border, then its lines. The outline takes the pointer.
 */
function textBoxPrimitives(
  key: string,
  outline: readonly Coordinate[],
  layout: TextBlockLayout,
  rect: BoxRect,
  properties: TextBlockProperties
): DrawingPrimitive[] {
  return [
    {
      kind: "polygon",
      key,
      points: outline,
      fill: properties.background.visible ? properties.background : HIT_FILL,
      border: textBorder(properties),
      events: true,
    },
    ...textLinePrimitives(
      `${key}:text`,
      layout,
      rect,
      properties.text.horzAlign
    ),
  ];
}

// ---------------------------------------------------------------------------------------------
// Pointers
// ---------------------------------------------------------------------------------------------

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * The outline of `rect` with a pointer to `tip` from the side that faces it, clockwise from
 * the top left. The pointer's base sits on that side as near to the tip as it fits. The
 * plain box when the tip is inside it.
 */
export function calloutOutline(rect: BoxRect, tip: Coordinate): Coordinate[] {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const topLeft = { x: rect.x, y: rect.y };
  const topRight = { x: right, y: rect.y };
  const bottomRight = { x: right, y: bottom };
  const bottomLeft = { x: rect.x, y: bottom };
  if (tip.x >= rect.x && tip.x <= right && tip.y >= rect.y && tip.y <= bottom) {
    return [topLeft, topRight, bottomRight, bottomLeft];
  }
  const dx = (tip.x - (rect.x + rect.width / 2)) / Math.max(rect.width / 2, 1);
  const dy =
    (tip.y - (rect.y + rect.height / 2)) / Math.max(rect.height / 2, 1);
  if (Math.abs(dy) >= Math.abs(dx)) {
    const half = Math.min(ANNOTATION_LAYOUT.tailWidth, rect.width) / 2;
    const base = clamp(tip.x, rect.x + half, right - half);
    return dy < 0
      ? [
          topLeft,
          { x: base - half, y: rect.y },
          { ...tip },
          { x: base + half, y: rect.y },
          topRight,
          bottomRight,
          bottomLeft,
        ]
      : [
          topLeft,
          topRight,
          bottomRight,
          { x: base + half, y: bottom },
          { ...tip },
          { x: base - half, y: bottom },
          bottomLeft,
        ];
  }
  const half = Math.min(ANNOTATION_LAYOUT.tailWidth, rect.height) / 2;
  const base = clamp(tip.y, rect.y + half, bottom - half);
  return dx > 0
    ? [
        topLeft,
        topRight,
        { x: right, y: base - half },
        { ...tip },
        { x: right, y: base + half },
        bottomRight,
        bottomLeft,
      ]
    : [
        topLeft,
        topRight,
        bottomRight,
        bottomLeft,
        { x: rect.x, y: base + half },
        { ...tip },
        { x: rect.x, y: base - half },
      ];
}

/** Points of a quarter circle around `center`, clockwise from the angle `from` (radians). */
function cornerArc(
  center: Coordinate,
  radius: number,
  from: number
): Coordinate[] {
  const steps = ANNOTATION_LAYOUT.cornerSteps;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = from + (index / steps) * (Math.PI / 2);
    return {
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    };
  });
}

/**
 * The Comment's bubble: `rect` with rounded corners and a pointer down from its bottom edge
 * to `tip`, clockwise from the top left corner. The pointer's left edge is straight above
 * the tip.
 */
export function commentOutline(rect: BoxRect, tip: Coordinate): Coordinate[] {
  const radius = Math.min(
    ANNOTATION_LAYOUT.cornerRadius,
    rect.width / 2,
    rect.height / 2
  );
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  return [
    ...cornerArc({ x: rect.x + radius, y: rect.y + radius }, radius, Math.PI),
    ...cornerArc(
      { x: right - radius, y: rect.y + radius },
      radius,
      (3 * Math.PI) / 2
    ),
    ...cornerArc({ x: right - radius, y: bottom - radius }, radius, 0),
    { x: tip.x + ANNOTATION_LAYOUT.tailWidth, y: bottom },
    { ...tip },
    { x: tip.x, y: bottom },
    ...cornerArc(
      { x: rect.x + radius, y: bottom - radius },
      radius,
      Math.PI / 2
    ),
  ];
}

/**
 * The Price label's outline: `rect` whose bottom left corner runs down to `tip` straight
 * under its left edge, clockwise from the top left.
 */
export function priceLabelOutline(
  rect: BoxRect,
  tip: Coordinate
): Coordinate[] {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  return [
    { x: rect.x, y: rect.y },
    { x: right, y: rect.y },
    { x: right, y: bottom },
    { x: rect.x + ANNOTATION_LAYOUT.tailWidth, y: bottom },
    { ...tip },
  ];
}

// ---------------------------------------------------------------------------------------------
// Text blocks: Text, Note, Price note, Pin, Callout, Comment, Price label, Signpost, Flag mark
// ---------------------------------------------------------------------------------------------

export type TextBlockGeometryInput = {
  tool: TextBlockTool;
  properties: TextBlockProperties;
  /** The tool's points in pixels: the anchor, then the label or box of the two-point tools. */
  points: readonly Coordinate[];
  /** The anchor's price as the price scale writes it (Price note and Price label). */
  priceText: string | null;
  /** Note and Pin show their text box (while hovered or selected). */
  expanded: boolean;
  /** Drawn in place of an empty text (a new drawing before its text is saved), or `null`. */
  placeholder: string | null;
  measure: TextMeasure;
};

/** The text a block shows: its content (wrapped when word wrap is on) or the placeholder. */
function contentLayout(input: TextBlockGeometryInput): TextBlockLayout {
  const { properties, measure } = input;
  const content =
    properties.text.content === ""
      ? (input.placeholder ?? "")
      : properties.text.content;
  const width = properties.wordWrap ? properties.wordWrapWidth : null;
  return textBlockLayout(
    wrapTextLines(content, width, properties.text.style, measure),
    properties.text.style,
    width,
    measure
  );
}

/** The price and, when there is one, the text under it (Price note and Price label). */
function priceLayout(input: TextBlockGeometryInput): TextBlockLayout {
  const { properties, measure } = input;
  const width = properties.wordWrap ? properties.wordWrapWidth : null;
  const content =
    properties.text.content === ""
      ? []
      : wrapTextLines(
          properties.text.content,
          width,
          properties.text.style,
          measure
        );
  return textBlockLayout(
    [input.priceText ?? "", ...content],
    properties.text.style,
    width,
    measure
  );
}

/** A filled mark in the marker colour that takes the pointer. */
function markerFill(properties: TextBlockProperties): DrawingFill {
  return { visible: true, color: properties.markerColor };
}

function markerStroke(properties: TextBlockProperties): DrawingStroke {
  return {
    color: properties.markerColor,
    width: ANNOTATION_LAYOUT.markerLine,
    style: "solid",
  };
}

/** A text box centred over `x` whose bottom edge is at `bottom`. */
function boxAbove(x: number, bottom: number, layout: TextBlockLayout): BoxRect {
  return placeBox(
    { x, y: bottom },
    layout.width,
    layout.height,
    "center",
    "bottom"
  );
}

/** Text: the text box against its point as the alignment says. */
function textNotePrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const layout = contentLayout(input);
  const { horzAlign, vertAlign } = input.properties.text;
  const rect = placeBox(at, layout.width, layout.height, horzAlign, vertAlign);
  return textBoxPrimitives(
    "box",
    rectCorners(rect),
    layout,
    rect,
    input.properties
  );
}

/** Note: a square marker on a stem at the point; the text box above it while expanded. */
function notePrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { markerSize, stemLength, gap } = ANNOTATION_LAYOUT;
  const { properties } = input;
  const bottom = at.y - stemLength;
  const marker: BoxRect = {
    x: at.x - markerSize / 2,
    y: bottom - markerSize,
    width: markerSize,
    height: markerSize,
  };
  const lineStroke: DrawingStroke = {
    color: themeColor("background"),
    width: 1,
    style: "solid",
  };
  const lines = [0.35, 0.6].map(
    (part, index): DrawingPrimitive => ({
      kind: "segment",
      key: `marker:line:${index}`,
      from: {
        x: marker.x + markerSize * 0.25,
        y: marker.y + markerSize * part,
      },
      to: { x: marker.x + markerSize * 0.75, y: marker.y + markerSize * part },
      stroke: lineStroke,
      events: false,
    })
  );
  const parts: DrawingPrimitive[] = [
    {
      kind: "segment",
      key: "stem",
      from: { ...at },
      to: { x: at.x, y: bottom },
      stroke: markerStroke(properties),
      events: true,
    },
    {
      kind: "polygon",
      key: "marker",
      points: rectCorners(marker),
      fill: markerFill(properties),
      border: null,
      events: true,
    },
    ...lines,
  ];
  if (!input.expanded) {
    return parts;
  }
  const layout = contentLayout(input);
  const rect = boxAbove(at.x, marker.y - gap, layout);
  return [
    ...parts,
    ...textBoxPrimitives("box", rectCorners(rect), layout, rect, properties),
  ];
}

/** Pin: a pin whose tip is the point; the text in a callout above it while expanded. */
function pinPrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { pinRadius, pinHeight, gap, tailLength } = ANNOTATION_LAYOUT;
  const { properties } = input;
  const head = { x: at.x, y: at.y - pinHeight + pinRadius };
  const parts: DrawingPrimitive[] = [
    {
      kind: "polygon",
      key: "pin:tip",
      points: [
        { x: head.x - pinRadius * 0.8, y: head.y + pinRadius * 0.6 },
        { x: head.x + pinRadius * 0.8, y: head.y + pinRadius * 0.6 },
        { ...at },
      ],
      fill: markerFill(properties),
      border: null,
      events: true,
    },
    {
      kind: "circle",
      key: "pin:head",
      center: head,
      radius: pinRadius,
      fill: markerFill(properties),
      border: null,
      events: true,
    },
    {
      kind: "circle",
      key: "pin:dot",
      center: head,
      radius: pinRadius * 0.4,
      fill: { visible: true, color: themeColor("background") },
      border: null,
      events: false,
    },
  ];
  if (!input.expanded) {
    return parts;
  }
  const layout = contentLayout(input);
  const tip = { x: at.x, y: head.y - pinRadius - gap };
  const rect = boxAbove(at.x, tip.y - tailLength, layout);
  return [
    ...parts,
    ...textBoxPrimitives(
      "box",
      calloutOutline(rect, tip),
      layout,
      rect,
      properties
    ),
  ];
}

/** Price note: a line from the anchor to a label with the anchor's price at the second point. */
function priceNotePrimitives(
  input: TextBlockGeometryInput,
  anchor: Coordinate,
  label: Coordinate | undefined
): DrawingPrimitive[] {
  const { properties } = input;
  const dot: DrawingPrimitive = {
    kind: "circle",
    key: "anchor",
    center: anchor,
    radius: ANNOTATION_LAYOUT.anchorRadius,
    fill: markerFill(properties),
    border: null,
    events: true,
  };
  if (label === undefined) {
    return [dot];
  }
  const layout = priceLayout(input);
  const rect = placeBox(label, layout.width, layout.height, "center", "middle");
  return [
    {
      kind: "segment",
      key: "line",
      from: { ...anchor },
      to: { ...label },
      stroke: { ...markerStroke(properties), width: 1 },
      events: true,
    },
    dot,
    ...textBoxPrimitives("box", rectCorners(rect), layout, rect, properties),
  ];
}

/** Callout: the text box at the second point with a pointer to the anchor. */
function calloutPrimitives(
  input: TextBlockGeometryInput,
  anchor: Coordinate,
  box: Coordinate | undefined
): DrawingPrimitive[] {
  if (box === undefined) {
    return [];
  }
  const layout = contentLayout(input);
  const { horzAlign, vertAlign } = input.properties.text;
  const rect = placeBox(box, layout.width, layout.height, horzAlign, vertAlign);
  return textBoxPrimitives(
    "box",
    calloutOutline(rect, anchor),
    layout,
    rect,
    input.properties
  );
}

/** Comment: a rounded bubble above and right of the point, its pointer down to it. */
function commentPrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { cornerRadius, tailWidth, tailLength } = ANNOTATION_LAYOUT;
  const layout = contentLayout(input);
  const width = Math.max(layout.width, 2 * cornerRadius + tailWidth);
  const rect: BoxRect = {
    x: at.x - cornerRadius,
    y: at.y - tailLength - layout.height,
    width,
    height: layout.height,
  };
  return textBoxPrimitives(
    "box",
    commentOutline(rect, at),
    { ...layout, width },
    rect,
    input.properties
  );
}

/** Price label: a label with the point's price whose corner points down at the point. */
function priceLabelPrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { tailWidth, tailLength } = ANNOTATION_LAYOUT;
  const layout = priceLayout(input);
  const width = Math.max(layout.width, tailWidth);
  const rect: BoxRect = {
    x: at.x,
    y: at.y - tailLength - layout.height,
    width,
    height: layout.height,
  };
  return textBoxPrimitives(
    "box",
    priceLabelOutline(rect, at),
    { ...layout, width },
    rect,
    input.properties
  );
}

/**
 * Signpost: a post up from the point to a round plate with the emoji, and the text box above
 * the plate when there is text.
 */
function signpostPrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { postLength, plateRadius, gap } = ANNOTATION_LAYOUT;
  const { properties } = input;
  const top = at.y - postLength;
  const plate = { x: at.x, y: top - plateRadius };
  const emoji = properties.emoji ?? "";
  const parts: DrawingPrimitive[] = [
    {
      kind: "segment",
      key: "post",
      from: { ...at },
      to: { x: at.x, y: top },
      stroke: markerStroke(properties),
      events: true,
    },
    {
      kind: "circle",
      key: "plate",
      center: plate,
      radius: plateRadius,
      fill: properties.background.visible ? properties.background : HIT_FILL,
      border: markerStroke(properties),
      events: true,
    },
    {
      kind: "text",
      key: "emoji",
      at: plate,
      text: emoji,
      style: { ...properties.text.style, size: plateRadius },
      align: "center",
      baseline: "middle",
      background: null,
      border: null,
      padding: 0,
      events: false,
    },
  ];
  const layout = contentLayout(input);
  if (layout.lines.every((line) => line === "")) {
    return parts;
  }
  const rect = boxAbove(at.x, plate.y - plateRadius - gap, layout);
  return [
    ...parts,
    ...textBoxPrimitives("box", rectCorners(rect), layout, rect, properties),
  ];
}

/** Flag mark: a pole up from the point with a swallow-tailed flag at its top. */
function flagMarkPrimitives(
  input: TextBlockGeometryInput,
  at: Coordinate
): DrawingPrimitive[] {
  const { flagPole, flagWidth, flagHeight, flagNotch } = ANNOTATION_LAYOUT;
  const { properties } = input;
  const top = at.y - flagPole;
  return [
    {
      kind: "segment",
      key: "pole",
      from: { ...at },
      to: { x: at.x, y: top },
      stroke: markerStroke(properties),
      events: true,
    },
    {
      kind: "polygon",
      key: "flag",
      points: [
        { x: at.x, y: top },
        { x: at.x + flagWidth, y: top },
        { x: at.x + flagWidth - flagNotch, y: top + flagHeight / 2 },
        { x: at.x + flagWidth, y: top + flagHeight },
        { x: at.x, y: top + flagHeight },
      ],
      fill: markerFill(properties),
      border: null,
      events: true,
    },
  ];
}

/** The shapes a text block tool draws at its points (none until its first point is placed). */
export function textBlockPrimitives(
  input: TextBlockGeometryInput
): DrawingPrimitive[] {
  const [first, second] = input.points;
  if (first === undefined) {
    return [];
  }
  switch (input.tool) {
    case "textNote":
      return textNotePrimitives(input, first);
    case "note":
      return notePrimitives(input, first);
    case "pin":
      return pinPrimitives(input, first);
    case "priceNote":
      return priceNotePrimitives(input, first, second);
    case "callout":
      return calloutPrimitives(input, first, second);
    case "comment":
      return commentPrimitives(input, first);
    case "priceLabel":
      return priceLabelPrimitives(input, first);
    case "signpost":
      return signpostPrimitives(input, first);
    case "flagMark":
      return flagMarkPrimitives(input, first);
  }
}

// ---------------------------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------------------------

/** Column widths and row heights of a table (px). */
export type TableLayout = {
  columnWidths: readonly number[];
  rowHeights: readonly number[];
  width: number;
  height: number;
};

function cellLines(cell: string): string[] {
  return cell.split("\n");
}

/**
 * A table's grid: each column as wide as its widest cell (at least `minCellWidth`), each row
 * as high as its cell with the most lines, with the padding around every cell's text.
 */
export function tableLayout(
  properties: TableProperties,
  measure: TextMeasure
): TableLayout {
  const { padding, minCellWidth } = ANNOTATION_LAYOUT;
  const style = properties.textStyle;
  const lineHeight = style.size * ANNOTATION_LAYOUT.lineHeight;
  const columnWidths = Array.from({ length: properties.columns }, (_, column) =>
    Math.max(
      minCellWidth,
      ...properties.cells.map(
        (row) =>
          Math.max(
            0,
            ...cellLines(row[column] ?? "").map((line) => measure(line, style))
          ) +
          2 * padding
      )
    )
  );
  const rowHeights = Array.from(
    { length: properties.rows },
    (_, row) =>
      Math.max(
        1,
        ...(properties.cells[row] ?? []).map((cell) => cellLines(cell).length)
      ) *
        lineHeight +
      2 * padding
  );
  return {
    columnWidths,
    rowHeights,
    width: columnWidths.reduce((sum, width) => sum + width, 0),
    height: rowHeights.reduce((sum, height) => sum + height, 0),
  };
}

/** The running starts of `sizes` from `origin`, and the end after the last. */
function edges(origin: number, sizes: readonly number[]): number[] {
  return sizes.reduce(
    (starts, size) => [...starts, (starts[starts.length - 1] ?? origin) + size],
    [origin]
  );
}

/**
 * A table whose top left corner is `at`: the cell fill over the whole grid (it takes the
 * pointer), the grid lines while the border shows, and the cell texts.
 */
export function tablePrimitives(
  properties: TableProperties,
  at: Coordinate,
  measure: TextMeasure
): DrawingPrimitive[] {
  const layout = tableLayout(properties, measure);
  const xs = edges(at.x, layout.columnWidths);
  const ys = edges(at.y, layout.rowHeights);
  const right = at.x + layout.width;
  const bottom = at.y + layout.height;
  const body: DrawingPrimitive = {
    kind: "polygon",
    key: "body",
    points: rectCorners({ ...at, width: layout.width, height: layout.height }),
    fill: properties.cellFill.visible ? properties.cellFill : HIT_FILL,
    border: null,
    events: true,
  };
  const stroke: DrawingStroke = {
    color: properties.border.color,
    width: properties.border.width,
    style: "solid",
  };
  const grid: DrawingPrimitive[] = properties.border.visible
    ? [
        ...ys.map(
          (y, index): DrawingPrimitive => ({
            kind: "segment",
            key: `grid:row:${index}`,
            from: { x: at.x, y },
            to: { x: right, y },
            stroke,
            events: false,
          })
        ),
        ...xs.map(
          (x, index): DrawingPrimitive => ({
            kind: "segment",
            key: `grid:column:${index}`,
            from: { x, y: at.y },
            to: { x, y: bottom },
            stroke,
            events: false,
          })
        ),
      ]
    : [];
  const style = properties.textStyle;
  const lineHeight = style.size * ANNOTATION_LAYOUT.lineHeight;
  const texts = properties.cells.flatMap((row, rowIndex) =>
    row.flatMap((cell, column) => {
      const x = xs[column];
      const y = ys[rowIndex];
      const width = layout.columnWidths[column];
      const height = layout.rowHeights[rowIndex];
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined
      ) {
        return [];
      }
      return textLinePrimitives(
        `cell:${rowIndex}:${column}`,
        { lines: cellLines(cell), style, width, height, lineHeight },
        { x, y, width, height },
        "left"
      );
    })
  );
  return [body, ...grid, ...texts];
}

// ---------------------------------------------------------------------------------------------
// Image
// ---------------------------------------------------------------------------------------------

/** The natural size of a loaded image (px). */
export type ImageSize = { width: number; height: number };

/** The box between two corners. */
export function boxBetween(a: Coordinate, b: Coordinate): BoxRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

/** The largest rectangle of the image's aspect inside `box`, centred in it. */
export function containedImageRect(box: BoxRect, natural: ImageSize): BoxRect {
  if (!(natural.width > 0) || !(natural.height > 0)) {
    return { ...box };
  }
  const scale = Math.min(
    box.width / natural.width,
    box.height / natural.height
  );
  const width = natural.width * scale;
  const height = natural.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  };
}

/**
 * The Image between its two corners: the box (it takes the pointer; dashed while there is no
 * picture to draw) and the picture with its aspect kept and its opacity. `natural` is `null`
 * until the picture has loaded.
 */
export function imagePrimitives(
  properties: ImageProperties,
  a: Coordinate,
  b: Coordinate,
  natural: ImageSize | null
): DrawingPrimitive[] {
  const box = boxBetween(a, b);
  const source = properties.source?.value ?? null;
  const shown = source !== null && natural !== null;
  const frame: DrawingPrimitive = {
    kind: "polygon",
    key: "frame",
    points: rectCorners(box),
    fill: HIT_FILL,
    border: shown
      ? null
      : { color: themeColor("border"), width: 1, style: "dashed" },
    events: true,
  };
  if (!shown) {
    return [frame];
  }
  const rect = containedImageRect(box, natural);
  return [
    frame,
    {
      kind: "image",
      key: "image",
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      source,
      opacity: properties.opacity,
      events: false,
    },
  ];
}
