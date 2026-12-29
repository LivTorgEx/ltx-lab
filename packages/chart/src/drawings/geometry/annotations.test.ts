import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { legacyTextNoteProperties, DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import type {
  DrawingTextStyle,
  ImageProperties,
  TableProperties,
  TextBlockProperties,
  TextBlockTool,
} from "../types";
import {
  ANNOTATION_LAYOUT,
  boxBetween,
  calloutOutline,
  containedImageRect,
  HIT_FILL,
  imagePrimitives,
  tableLayout,
  tablePrimitives,
  textBlockPrimitives,
  wrapTextLines,
  type TextBlockGeometryInput,
} from "./annotations";

/** Every character is 0.6 font sizes wide. */
const measure = (text: string, style: DrawingTextStyle) =>
  text.length * style.size * 0.6;

const STYLE_10: DrawingTextStyle = {
  ...DRAWING_DEFAULTS.textBlock("textNote").text.style,
  size: 10,
};

const ANCHOR: Coordinate = { x: 100, y: 200 };
const { padding, lineHeight } = ANNOTATION_LAYOUT;

function withText(
  tool: TextBlockTool,
  content: string,
  patch: Partial<TextBlockProperties> = {}
): TextBlockProperties {
  const defaults = DRAWING_DEFAULTS.textBlock(tool);
  return {
    ...defaults,
    ...patch,
    text: { ...defaults.text, ...patch.text, content },
  };
}

function input(
  tool: TextBlockTool,
  properties: TextBlockProperties,
  points: Coordinate[] = [ANCHOR],
  extra: Partial<TextBlockGeometryInput> = {}
): TextBlockGeometryInput {
  return {
    tool,
    properties,
    points,
    priceText: "3.00",
    expanded: false,
    placeholder: null,
    measure,
    ...extra,
  };
}

function byKey(
  primitives: readonly DrawingPrimitive[],
  key: string
): DrawingPrimitive | undefined {
  return primitives.find((primitive) => primitive.key === key);
}

function polygonPoints(primitive: DrawingPrimitive | undefined): Coordinate[] {
  assert.equal(primitive?.kind, "polygon");
  return primitive?.kind === "polygon" ? [...primitive.points] : [];
}

function textOf(primitive: DrawingPrimitive | undefined): string | null {
  return primitive?.kind === "text" ? primitive.text : null;
}

function bounds(points: readonly Coordinate[]) {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

function close(actual: number, expected: number, what: string): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}`);
}

function closePoints(
  actual: readonly Coordinate[],
  expected: readonly Coordinate[]
): void {
  assert.equal(actual.length, expected.length);
  expected.forEach((point, index) => {
    close(actual[index]?.x ?? Number.NaN, point.x, `x ${index}`);
    close(actual[index]?.y ?? Number.NaN, point.y, `y ${index}`);
  });
}

// ---------------------------------------------------------------------------------------------
// Word wrap
// ---------------------------------------------------------------------------------------------

test("without word wrap every paragraph is one line", () => {
  assert.deepEqual(
    wrapTextLines("Breakout above\nthe range", null, STYLE_10, measure),
    ["Breakout above", "the range"]
  );
});

test("word wrap breaks the text at the width; a longer word is cut", () => {
  // 6 px per character: 60 px hold 10 characters.
  assert.deepEqual(wrapTextLines("alpha beta gamma", 60, STYLE_10, measure), [
    "alpha beta",
    "gamma",
  ]);
  assert.deepEqual(wrapTextLines("abcdefghijkl", 30, STYLE_10, measure), [
    "abcde",
    "fghij",
    "kl",
  ]);
  // An empty paragraph stays an empty line.
  assert.deepEqual(wrapTextLines("a\n\nb", 60, STYLE_10, measure), [
    "a",
    "",
    "b",
  ]);
  const lines = wrapTextLines(
    "the quick brown fox jumps over the lazy dog",
    50,
    STYLE_10,
    measure
  );
  assert.ok(lines.length > 1);
  lines.forEach((line) => assert.ok(measure(line, STYLE_10) <= 50, line));
  assert.equal(lines.join(" "), "the quick brown fox jumps over the lazy dog");
});

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

test("a Text sits with its top left corner on its point; it has no background by default", () => {
  const primitives = textBlockPrimitives(
    input("textNote", withText("textNote", "Hi\nthere"))
  );
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["box", "box:text:0", "box:text:1"]
  );
  const box = byKey(primitives, "box");
  const width =
    measure("there", DRAWING_DEFAULTS.textBlock("textNote").text.style) +
    2 * padding;
  const height = 2 * 14 * lineHeight + 2 * padding;
  closePoints(polygonPoints(box), [
    { x: 100, y: 200 },
    { x: 100 + width, y: 200 },
    { x: 100 + width, y: 200 + height },
    { x: 100, y: 200 + height },
  ]);
  // No background: the box is filled with nothing but still takes the pointer.
  assert.equal(box?.kind === "polygon" && box.fill, HIT_FILL);
  assert.equal(box?.kind === "polygon" && box.border, null);
  assert.equal(box?.events, true);
  const first = byKey(primitives, "box:text:0");
  assert.equal(first?.kind === "text" && first.align, "left");
  assert.equal(first?.kind === "text" && first.events, false);
  assert.deepEqual(first?.kind === "text" && first.at, {
    x: 100 + padding,
    y: 200 + padding + (14 * lineHeight - 14) / 2,
  });
  const second = byKey(primitives, "box:text:1");
  close(
    second?.kind === "text" ? second.at.y : 0,
    200 + padding + (14 * lineHeight - 14) / 2 + 14 * lineHeight,
    "second line"
  );
});

test("a Text's alignment says which corner is on its point and how its lines align", () => {
  const properties = withText("textNote", "Note", {
    text: {
      ...DRAWING_DEFAULTS.textBlock("textNote").text,
      horzAlign: "right",
      vertAlign: "bottom",
    },
  });
  const primitives = textBlockPrimitives(input("textNote", properties));
  const box = bounds(polygonPoints(byKey(primitives, "box")));
  close(box.right, ANCHOR.x, "right edge");
  close(box.bottom, ANCHOR.y, "bottom edge");
  const line = byKey(primitives, "box:text:0");
  assert.equal(line?.kind === "text" && line.align, "right");
  close(line?.kind === "text" ? line.at.x : 0, ANCHOR.x - padding, "line");
});

test("a Text with word wrap is as wide as its wrap width", () => {
  const properties = withText("textNote", "one two three four five", {
    wordWrap: true,
    wordWrapWidth: 60,
  });
  const primitives = textBlockPrimitives(input("textNote", properties));
  const box = bounds(polygonPoints(byKey(primitives, "box")));
  close(box.right - box.left, 60 + 2 * padding, "width");
  const lines = primitives.flatMap((primitive) =>
    primitive.kind === "text" ? [primitive.text] : []
  );
  assert.ok(lines.length > 1);
  lines.forEach((line) =>
    assert.ok(measure(line, properties.text.style) <= 60, line)
  );
});

test("a version 1 text note keeps its look: one line above its point in a bordered box", () => {
  const properties = legacyTextNoteProperties("Support");
  const primitives = textBlockPrimitives(input("textNote", properties));
  const box = byKey(primitives, "box");
  const edges = bounds(polygonPoints(box));
  assert.equal(edges.left, ANCHOR.x);
  close(edges.bottom, ANCHOR.y, "bottom edge");
  assert.equal(box?.kind === "polygon" && box.fill, properties.background);
  assert.ok(box?.kind === "polygon" && box.fill?.visible === true);
  assert.deepEqual(box?.kind === "polygon" && box.border, {
    color: properties.border.color,
    width: 1,
    style: "solid",
  });
  const line = byKey(primitives, "box:text:0");
  assert.equal(textOf(line), "Support");
  assert.equal(line?.kind === "text" && line.style.size, 12);
});

test("a new Text shows the placeholder until its text is saved", () => {
  const primitives = textBlockPrimitives(
    input("textNote", withText("textNote", ""), [ANCHOR], {
      placeholder: "Text",
    })
  );
  assert.equal(textOf(byKey(primitives, "box:text:0")), "Text");
});

// ---------------------------------------------------------------------------------------------
// Note and Pin
// ---------------------------------------------------------------------------------------------

test("a Note is a marker on a stem; its text box shows above it while expanded", () => {
  const properties = withText("note", "Earnings");
  const closed = textBlockPrimitives(input("note", properties));
  assert.deepEqual(
    closed.map(({ key }) => key),
    ["stem", "marker", "marker:line:0", "marker:line:1"]
  );
  const marker = bounds(polygonPoints(byKey(closed, "marker")));
  assert.equal(marker.bottom, ANCHOR.y - ANNOTATION_LAYOUT.stemLength);
  assert.equal((marker.left + marker.right) / 2, ANCHOR.x);
  const stem = byKey(closed, "stem");
  assert.deepEqual(stem?.kind === "segment" && stem.from, ANCHOR);
  assert.equal(
    stem?.kind === "segment" && stem.stroke.color,
    properties.markerColor
  );

  const open = textBlockPrimitives(
    input("note", properties, [ANCHOR], { expanded: true })
  );
  const box = bounds(polygonPoints(byKey(open, "box")));
  close(box.bottom, marker.top - ANNOTATION_LAYOUT.gap, "box bottom");
  close((box.left + box.right) / 2, ANCHOR.x, "box middle");
  assert.equal(textOf(byKey(open, "box:text:0")), "Earnings");
});

test("a Pin's tip is its point; expanded, its text is in a callout pointing down at it", () => {
  const properties = withText("pin", "Entry");
  const closed = textBlockPrimitives(input("pin", properties));
  assert.deepEqual(
    closed.map(({ key }) => key),
    ["pin:tip", "pin:head", "pin:dot"]
  );
  const tip = polygonPoints(byKey(closed, "pin:tip"));
  assert.deepEqual(tip[tip.length - 1], ANCHOR);
  const open = textBlockPrimitives(
    input("pin", properties, [ANCHOR], { expanded: true })
  );
  const outline = polygonPoints(byKey(open, "box"));
  // The callout's pointer is its lowest point, straight above the pin.
  const lowest = outline.reduce((low, point) =>
    point.y > low.y ? point : low
  );
  assert.equal(lowest.x, ANCHOR.x);
  const headTop = ANCHOR.y - ANNOTATION_LAYOUT.pinHeight;
  assert.equal(lowest.y, headTop - ANNOTATION_LAYOUT.gap);
  assert.equal(outline.length, 7);
});

// ---------------------------------------------------------------------------------------------
// Price note, Callout, Comment, Price label
// ---------------------------------------------------------------------------------------------

test("a Price note joins its anchor to a label with the anchor's price at its second point", () => {
  const label: Coordinate = { x: 220, y: 120 };
  const primitives = textBlockPrimitives(
    input("priceNote", withText("priceNote", ""), [ANCHOR, label])
  );
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["line", "anchor", "box", "box:text:0"]
  );
  const line = byKey(primitives, "line");
  assert.deepEqual(line?.kind === "segment" && [line.from, line.to], [
    ANCHOR,
    label,
  ]);
  const anchor = byKey(primitives, "anchor");
  assert.deepEqual(anchor?.kind === "circle" && anchor.center, ANCHOR);
  const box = bounds(polygonPoints(byKey(primitives, "box")));
  close((box.left + box.right) / 2, label.x, "label x");
  close((box.top + box.bottom) / 2, label.y, "label y");
  assert.equal(textOf(byKey(primitives, "box:text:0")), "3.00");
  // While only the anchor is placed: its dot.
  assert.deepEqual(
    textBlockPrimitives(input("priceNote", withText("priceNote", ""))).map(
      ({ key }) => key
    ),
    ["anchor"]
  );
});

test("a callout points at its anchor from the side of its box that faces it", () => {
  const rect = { x: 100, y: 100, width: 80, height: 40 };
  // Anchor left of the box: the pointer leaves the left side, its base at the anchor's height.
  const left = calloutOutline(rect, { x: 40, y: 120 });
  assert.deepEqual(left.slice(4), [
    { x: 100, y: 120 + ANNOTATION_LAYOUT.tailWidth / 2 },
    { x: 40, y: 120 },
    { x: 100, y: 120 - ANNOTATION_LAYOUT.tailWidth / 2 },
  ]);
  // Anchor below the box, past its right end: the base stays on the bottom side.
  const below = calloutOutline(rect, { x: 400, y: 400 });
  const tipIndex = below.findIndex(({ x, y }) => x === 400 && y === 400);
  assert.equal(tipIndex, 4);
  assert.deepEqual(below[3], { x: 180, y: 140 });
  assert.deepEqual(below[5], { x: 180 - ANNOTATION_LAYOUT.tailWidth, y: 140 });
  // Anchor inside the box: no pointer.
  assert.equal(calloutOutline(rect, { x: 120, y: 110 }).length, 4);
});

test("a Callout's box is at its second point and its pointer reaches the anchor", () => {
  const box: Coordinate = { x: 160, y: 80 };
  const primitives = textBlockPrimitives(
    input("callout", withText("callout", "Target"), [ANCHOR, box])
  );
  const outline = polygonPoints(byKey(primitives, "box"));
  assert.deepEqual(outline[0], box);
  assert.ok(outline.some(({ x, y }) => x === ANCHOR.x && y === ANCHOR.y));
  assert.equal(textOf(byKey(primitives, "box:text:0")), "Target");
  // While only the anchor is placed: nothing.
  assert.deepEqual(
    textBlockPrimitives(input("callout", withText("callout", "Target"))),
    []
  );
});

test("a Comment is a rounded bubble above its point with its pointer down to it", () => {
  const primitives = textBlockPrimitives(
    input("comment", withText("comment", "Why here?"))
  );
  const outline = polygonPoints(byKey(primitives, "box"));
  assert.ok(outline.some(({ x, y }) => x === ANCHOR.x && y === ANCHOR.y));
  const others = outline.filter(
    ({ x, y }) => !(x === ANCHOR.x && y === ANCHOR.y)
  );
  const edges = bounds(others);
  close(edges.bottom, ANCHOR.y - ANNOTATION_LAYOUT.tailLength, "bottom");
  close(edges.left, ANCHOR.x - ANNOTATION_LAYOUT.cornerRadius, "left");
  // Rounded: more points than a box with a pointer.
  assert.ok(outline.length > 7);
  assert.equal(textOf(byKey(primitives, "box:text:0")), "Why here?");
});

test("a Price label writes its point's price in a label whose corner points at the point", () => {
  const primitives = textBlockPrimitives(
    input("priceLabel", withText("priceLabel", ""))
  );
  const outline = polygonPoints(byKey(primitives, "box"));
  assert.deepEqual(outline[outline.length - 1], ANCHOR);
  assert.deepEqual(outline[0], {
    x: ANCHOR.x,
    y:
      ANCHOR.y - ANNOTATION_LAYOUT.tailLength - (14 * lineHeight + 2 * padding),
  });
  assert.equal(textOf(byKey(primitives, "box:text:0")), "3.00");
  assert.equal(
    primitives.filter((primitive) => primitive.kind === "text").length,
    1
  );
});

// ---------------------------------------------------------------------------------------------
// Signpost and Flag mark
// ---------------------------------------------------------------------------------------------

test("a Signpost is a post up from its point to a plate with the emoji, its text above", () => {
  const { postLength, plateRadius, gap } = ANNOTATION_LAYOUT;
  const bare = textBlockPrimitives(
    input("signpost", withText("signpost", "", { emoji: "🚀" }))
  );
  assert.deepEqual(
    bare.map(({ key }) => key),
    ["post", "plate", "emoji"]
  );
  const post = byKey(bare, "post");
  assert.deepEqual(post?.kind === "segment" && [post.from, post.to], [
    ANCHOR,
    { x: ANCHOR.x, y: ANCHOR.y - postLength },
  ]);
  const plate = byKey(bare, "plate");
  const center = { x: ANCHOR.x, y: ANCHOR.y - postLength - plateRadius };
  assert.deepEqual(plate?.kind === "circle" && plate.center, center);
  const emoji = byKey(bare, "emoji");
  assert.equal(textOf(emoji), "🚀");
  assert.deepEqual(emoji?.kind === "text" && emoji.at, center);

  const labelled = textBlockPrimitives(
    input("signpost", withText("signpost", "News"))
  );
  const box = bounds(polygonPoints(byKey(labelled, "box")));
  close(box.bottom, center.y - plateRadius - gap, "box bottom");
  assert.equal(textOf(byKey(labelled, "box:text:0")), "News");
});

test("a Flag mark is a pole up from its point with a flag in the marker colour", () => {
  const properties = withText("flagMark", "");
  const primitives = textBlockPrimitives(input("flagMark", properties));
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["pole", "flag"]
  );
  const top = ANCHOR.y - ANNOTATION_LAYOUT.flagPole;
  const flag = byKey(primitives, "flag");
  const edges = bounds(polygonPoints(flag));
  assert.deepEqual(edges, {
    left: ANCHOR.x,
    right: ANCHOR.x + ANNOTATION_LAYOUT.flagWidth,
    top,
    bottom: top + ANNOTATION_LAYOUT.flagHeight,
  });
  assert.deepEqual(flag?.kind === "polygon" && flag.fill, {
    visible: true,
    color: properties.markerColor,
  });
});

// ---------------------------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------------------------

function table(patch: Partial<TableProperties>): TableProperties {
  return {
    ...DRAWING_DEFAULTS.table(),
    textStyle: STYLE_10,
    ...patch,
  };
}

test("a table's columns are as wide as their widest cell, rows as high as their most lines", () => {
  const layout = tableLayout(
    table({
      cells: [
        ["Price", "1"],
        ["Volume", "20000"],
      ],
    }),
    measure
  );
  // "Volume" is 36 px, "1" and "20000" are narrower than a column can be.
  assert.deepEqual(layout.columnWidths, [
    measure("Volume", STYLE_10) + 2 * padding,
    Math.max(
      ANNOTATION_LAYOUT.minCellWidth,
      measure("20000", STYLE_10) + 2 * padding
    ),
  ]);
  const row = 10 * lineHeight + 2 * padding;
  assert.deepEqual(layout.rowHeights, [row, row]);
  assert.equal(layout.height, 2 * row);
  const tall = tableLayout(
    table({
      cells: [
        ["a\nb\nc", ""],
        ["", ""],
      ],
    }),
    measure
  );
  close(tall.rowHeights[0] ?? 0, 3 * 10 * lineHeight + 2 * padding, "row");
});

test("a table draws its body, the grid while the border shows, and every cell's text", () => {
  const properties = table({
    rows: 2,
    columns: 3,
    cells: [
      ["A", "B", "C"],
      ["1", "2", "3"],
    ],
  });
  const at = { x: 50, y: 40 };
  const primitives = tablePrimitives(properties, at, measure);
  const layout = tableLayout(properties, measure);
  const body = bounds(polygonPoints(byKey(primitives, "body")));
  assert.deepEqual(body, {
    left: 50,
    right: 50 + layout.width,
    top: 40,
    bottom: 40 + layout.height,
  });
  const keys = primitives.map(({ key }) => key);
  assert.equal(keys.filter((key) => key.startsWith("grid:row:")).length, 3);
  assert.equal(keys.filter((key) => key.startsWith("grid:column:")).length, 4);
  const cell = byKey(primitives, "cell:1:2:0");
  assert.equal(textOf(cell), "3");
  const firstColumn = layout.columnWidths[0] ?? 0;
  const secondColumn = layout.columnWidths[1] ?? 0;
  assert.equal(
    cell?.kind === "text" && cell.at.x,
    50 + firstColumn + secondColumn + padding
  );
  const noBorder = tablePrimitives(
    { ...properties, border: { ...properties.border, visible: false } },
    at,
    measure
  );
  assert.equal(
    noBorder.some(({ key }) => key.startsWith("grid:")),
    false
  );
});

// ---------------------------------------------------------------------------------------------
// Image
// ---------------------------------------------------------------------------------------------

test("an image keeps its aspect inside its box, centred", () => {
  const box = boxBetween({ x: 300, y: 200 }, { x: 100, y: 100 });
  assert.deepEqual(box, { x: 100, y: 100, width: 200, height: 100 });
  assert.deepEqual(containedImageRect(box, { width: 100, height: 100 }), {
    x: 150,
    y: 100,
    width: 100,
    height: 100,
  });
  assert.deepEqual(containedImageRect(box, { width: 400, height: 100 }), {
    x: 100,
    y: 125,
    width: 200,
    height: 50,
  });
});

test("an image box is dashed until its picture has loaded, then draws it at its opacity", () => {
  const a = { x: 100, y: 100 };
  const b = { x: 300, y: 200 };
  const empty = imagePrimitives(DRAWING_DEFAULTS.image(), a, b, null);
  assert.deepEqual(
    empty.map(({ key }) => key),
    ["frame"]
  );
  const frame = byKey(empty, "frame");
  assert.equal(frame?.kind === "polygon" && frame.border?.style, "dashed");
  const properties: ImageProperties = {
    source: { kind: "dataUrl", value: "data:image/png;base64,AAAA" },
    opacity: 0.5,
  };
  assert.deepEqual(
    imagePrimitives(properties, a, b, null).map(({ key }) => key),
    ["frame"]
  );
  const loaded = imagePrimitives(properties, a, b, { width: 50, height: 50 });
  const image = byKey(loaded, "image");
  assert.deepEqual(
    image?.kind === "image" && {
      x: image.x,
      y: image.y,
      width: image.width,
      height: image.height,
      source: image.source,
      opacity: image.opacity,
    },
    {
      x: 150,
      y: 100,
      width: 100,
      height: 100,
      source: "data:image/png;base64,AAAA",
      opacity: 0.5,
    }
  );
  const shown = byKey(loaded, "frame");
  assert.equal(shown?.kind === "polygon" && shown.border, null);
  assert.equal(shown?.events, true);
});
