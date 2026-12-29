import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coordinate } from "klinecharts";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import {
  decodeDrawingsDocument,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../serialize";
import type {
  Drawing,
  DrawingTool,
  SegmentProperties,
  SegmentStats,
} from "../types";
import {
  arrowHeadLength,
  clipPolygon,
  clipSegment,
  extendedSegment,
  formatDuration,
  levelLinePrimitives,
  lineText,
  LINE_TEXT_GAP,
  priceAxisLabel,
  segmentMeasures,
  segmentPrimitives,
  segmentStatsRows,
  segmentStatsShown,
  statsBoxPrimitives,
  timeAxisLabelPlace,
  TREND_ANGLE_ARC_RADIUS,
  type TrendPrimitive,
} from "./lines";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };
const ALL_STATS: SegmentStats = {
  priceRange: true,
  percentChange: true,
  ticksChange: true,
  barsRange: true,
  dateTimeRange: true,
  distance: true,
  angle: true,
};
const NO_STATS: SegmentStats = {
  priceRange: false,
  percentChange: false,
  ticksChange: false,
  barsRange: false,
  dateTimeRange: false,
  distance: false,
  angle: false,
};
/** A text measure without a canvas: 0.6 of the font size per character. */
const measure = (text: string, style: { size: number }) =>
  text.length * style.size * 0.6;
const price = (value: number) => value.toFixed(2);

function near(actual: number, expected: number, message?: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${message ?? "value"}: ${actual} is not ${expected}`
  );
}

function nearPoint(actual: Coordinate, expected: Coordinate): void {
  near(actual.x, expected.x, "x");
  near(actual.y, expected.y, "y");
}

function primitive(
  primitives: readonly TrendPrimitive[],
  key: string
): TrendPrimitive {
  const found = primitives.find((item) => item.key === key);
  assert.ok(found, `a primitive "${key}" is drawn`);
  return found;
}

function segment(properties: Partial<SegmentProperties> = {}) {
  return { ...DRAWING_DEFAULTS.segment("trendLine"), ...properties };
}

// ---------------------------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------------------------

const RISING = {
  from: { timestamp: T0, value: 100 },
  to: { timestamp: T0 + 26 * HOUR, value: 112.5 },
  fromPixel: { x: 100, y: 200 },
  toPixel: { x: 200, y: 100 },
  bars: 26,
};

test("trend line stats: price change, percent, ticks, bars, time, distance and angle", () => {
  const measures = segmentMeasures({ ...RISING, tickSize: 0.25 });
  near(measures.priceChange, 12.5);
  assert.equal(measures.percentChange, 12.5);
  assert.equal(measures.ticks, 50);
  assert.equal(measures.bars, 26);
  assert.equal(measures.duration, 26 * HOUR);
  near(measures.distance, Math.SQRT2 * 100);
  near(measures.angle, 45);
  assert.deepEqual(segmentStatsRows(ALL_STATS, measures, price), [
    "12.50 (12.50%) 50",
    "26 bars, 1d 2h",
    "141 px, 45.00°",
  ]);
});

test("without the symbol's tick size the tick stat is not shown", () => {
  const measures = segmentMeasures({ ...RISING, tickSize: null });
  assert.equal(measures.ticks, null);
  assert.deepEqual(segmentStatsRows(ALL_STATS, measures, price), [
    "12.50 (12.50%)",
    "26 bars, 1d 2h",
    "141 px, 45.00°",
  ]);
  assert.equal(segmentMeasures({ ...RISING, tickSize: 0 }).ticks, null);
});

test("ticks are whole ticks of the price change, also for decimal ticks", () => {
  const measures = segmentMeasures({
    ...RISING,
    from: { timestamp: T0, value: 1.1 },
    to: { timestamp: T0 + HOUR, value: 1.4 },
    tickSize: 0.1,
  });
  assert.equal(measures.ticks, 3);
  assert.deepEqual(
    segmentStatsRows({ ...NO_STATS, ticksChange: true }, measures, price),
    ["3"]
  );
});

test("a falling line drawn backwards gives negative changes, bars and time", () => {
  const measures = segmentMeasures({
    from: { timestamp: T0 + 3 * HOUR, value: 200 },
    to: { timestamp: T0, value: 150 },
    fromPixel: { x: 300, y: 100 },
    toPixel: { x: 0, y: 200 },
    bars: -3,
    tickSize: 0.25,
  });
  assert.equal(measures.ticks, -200);
  near(measures.angle, (Math.atan2(-100, -300) * 180) / Math.PI);
  assert.deepEqual(segmentStatsRows(ALL_STATS, measures, price), [
    "-50.00 (-25.00%) -200",
    "-3 bars, -3h",
    "316 px, -161.57°",
  ]);
});

test("only the stats that are on are shown, and a percent alone has no brackets", () => {
  const measures = segmentMeasures({ ...RISING, tickSize: 0.25 });
  assert.deepEqual(
    segmentStatsRows({ ...NO_STATS, percentChange: true }, measures, price),
    ["12.50%"]
  );
  assert.deepEqual(
    segmentStatsRows({ ...NO_STATS, dateTimeRange: true }, measures, price),
    ["1d 2h"]
  );
  assert.deepEqual(segmentStatsRows(NO_STATS, measures, price), []);
  const fromZero = segmentMeasures({
    ...RISING,
    from: { timestamp: T0, value: 0 },
    tickSize: null,
  });
  assert.equal(fromZero.percentChange, null);
  assert.deepEqual(segmentStatsRows(ALL_STATS, fromZero, price)[0], "112.50");
});

test("time spans show their two largest units", () => {
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(30_000), "30s");
  assert.equal(formatDuration(45 * MINUTE), "45m");
  assert.equal(formatDuration(2 * HOUR + 5 * MINUTE), "2h 5m");
  assert.equal(formatDuration(24 * HOUR + HOUR + MINUTE + 1000), "1d 1h");
  assert.equal(formatDuration(24 * HOUR + 5 * MINUTE), "1d");
  assert.equal(formatDuration(-(2 * HOUR + 5 * MINUTE)), "-2h 5m");
});

test("stats show while selected, drawn or always, and only when one is on", () => {
  const on = { stats: { ...NO_STATS, angle: true }, alwaysShowStats: false };
  const idle = { selected: false, inProgress: false };
  assert.equal(segmentStatsShown(on, idle), false);
  assert.equal(segmentStatsShown(on, { ...idle, selected: true }), true);
  assert.equal(segmentStatsShown(on, { ...idle, inProgress: true }), true);
  assert.equal(segmentStatsShown({ ...on, alwaysShowStats: true }, idle), true);
  assert.equal(
    segmentStatsShown({ stats: NO_STATS, alwaysShowStats: true }, idle),
    false
  );
});

test("the stats box sits beside the chosen point and stays inside the pane", () => {
  const longest = "12.50 (12.50%)";
  const rows = [longest, "26 bars"];
  const width = longest.length * 12 * 0.6 + 12;
  const a = { x: 100, y: 200 };
  const b = { x: 200, y: 100 };
  const right = statsBoxPrimitives(
    rows,
    a,
    b,
    "right",
    segment().stroke.color,
    BOX,
    measure
  );
  const [box, first, second] = right;
  assert.equal(right.length, 3);
  assert.equal(box?.kind, "polygon");
  if (
    box?.kind !== "polygon" ||
    first?.kind !== "text" ||
    second?.kind !== "text"
  ) {
    assert.fail("a box and two rows");
  }
  // Right of the right point, 10 px off; then each row 16 px below the one before.
  assert.deepEqual(box.points[0], { x: 210, y: 110 });
  near(box.points[1]?.x ?? 0, 210 + width);
  assert.equal(box.events, false);
  assert.deepEqual(first.at, { x: 216, y: 116 });
  assert.deepEqual(second.at, { x: 216, y: 132 });
  assert.equal(first.text, longest);

  const left = statsBoxPrimitives(
    rows,
    a,
    b,
    "left",
    segment().stroke.color,
    BOX,
    measure
  );
  assert.equal(left[0]?.kind, "polygon");
  if (left[0]?.kind === "polygon") {
    near(left[0].points[0]?.x ?? -1, Math.max(0, 100 - 10 - width));
    assert.equal(left[0].points[0]?.y, 210);
  }
  // Near the pane's right and bottom edges the box is pushed back inside.
  const clamped = statsBoxPrimitives(
    rows,
    { x: 390, y: 290 },
    { x: 395, y: 295 },
    "right",
    segment().stroke.color,
    BOX,
    measure
  );
  if (clamped[0]?.kind !== "polygon") {
    assert.fail("a box");
  }
  const corner = clamped[0].points[2];
  assert.ok(
    corner !== undefined && corner.x <= BOX.width && corner.y <= BOX.height
  );
  assert.deepEqual(
    statsBoxPrimitives([], a, b, "right", segment().stroke.color, BOX, measure),
    []
  );
});

// ---------------------------------------------------------------------------------------------
// Extending and clipping
// ---------------------------------------------------------------------------------------------

test("extend left goes past the first point, extend right past the second, to the pane edges", () => {
  const a = { x: 100, y: 100 };
  const b = { x: 200, y: 150 };
  assert.deepEqual(extendedSegment(a, b, false, false, BOX), [a, b]);
  const right = extendedSegment(a, b, false, true, BOX);
  assert.ok(right);
  nearPoint(right[0], a);
  nearPoint(right[1], { x: 400, y: 250 });
  const left = extendedSegment(a, b, true, false, BOX);
  assert.ok(left);
  nearPoint(left[0], { x: 0, y: 50 });
  nearPoint(left[1], b);
  // Drawn from right to left, "extend right" still extends past the second point.
  const reversed = extendedSegment(b, a, false, true, BOX);
  assert.ok(reversed);
  nearPoint(reversed[1], { x: 0, y: 50 });
});

test("a steep extended line ends at the top and bottom edges; one off the pane is not drawn", () => {
  const both = extendedSegment(
    { x: 100, y: 100 },
    { x: 110, y: 200 },
    true,
    true,
    BOX
  );
  assert.ok(both);
  nearPoint(both[0], { x: 90, y: 0 });
  nearPoint(both[1], { x: 120, y: 300 });
  assert.equal(
    extendedSegment({ x: 500, y: 500 }, { x: 600, y: 600 }, false, true, BOX),
    null
  );
  assert.equal(clipSegment({ x: -10, y: 50 }, { x: -5, y: 60 }, BOX), null);
});

test("a polygon is cut to the pane", () => {
  const clipped = clipPolygon(
    [
      { x: -100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 400 },
      { x: -100, y: 400 },
    ],
    BOX
  );
  assert.deepEqual(clipped, [
    { x: 0, y: 300 },
    { x: 0, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 300 },
  ]);
  assert.equal(
    clipPolygon(
      [
        { x: 500, y: 0 },
        { x: 600, y: 0 },
        { x: 600, y: 10 },
      ],
      BOX
    ).length,
    0
  );
});

// ---------------------------------------------------------------------------------------------
// Segment tools
// ---------------------------------------------------------------------------------------------

const A = { x: 100, y: 200 };
const B = { x: 200, y: 100 };

function draw(
  properties: SegmentProperties,
  tool: Extract<DrawingTool, "trendLine" | "trendAngle"> = "trendLine",
  stats: readonly string[] = []
): TrendPrimitive[] {
  return segmentPrimitives({
    tool,
    properties,
    a: A,
    b: B,
    box: BOX,
    stats,
    measure,
  });
}

test("a default trendline draws its line between the points and nothing else", () => {
  const primitives = draw(segment());
  assert.equal(primitives.length, 1);
  const line = primitive(primitives, "line");
  assert.equal(line.kind, "segment");
  if (line.kind === "segment") {
    assert.deepEqual([line.from, line.to], [A, B]);
    assert.deepEqual(line.stroke, DRAWING_DEFAULTS.segment("trendLine").stroke);
    assert.equal(line.events, true);
  }
});

test("a ray extends to the pane edge past its second point", () => {
  const line = primitive(
    segmentPrimitives({
      tool: "ray",
      properties: DRAWING_DEFAULTS.segment("ray"),
      a: A,
      b: B,
      box: BOX,
      stats: [],
      measure,
    }),
    "line"
  );
  if (line.kind !== "segment") {
    assert.fail("a segment");
  }
  nearPoint(line.from, A);
  nearPoint(line.to, { x: 300, y: 0 });
});

test("arrow ends point away from the other point, open at 30° each side", () => {
  const primitives = draw(segment({ leftEnd: "arrow", rightEnd: "arrow" }));
  const right = primitive(primitives, "end:right");
  const left = primitive(primitives, "end:left");
  if (right.kind !== "polyline" || left.kind !== "polyline") {
    assert.fail("arrow heads are polylines");
  }
  const [wing, tip, other] = right.points;
  assert.ok(wing && tip && other);
  assert.deepEqual(tip, B);
  const size = arrowHeadLength(2);
  near(Math.hypot(wing.x - tip.x, wing.y - tip.y), size);
  near(Math.hypot(other.x - tip.x, other.y - tip.y), size);
  // Both wings lie back along the line (towards A), 30° off it.
  const back = Math.atan2(A.y - B.y, A.x - B.x);
  const turns = [wing, other].map((point) =>
    Math.abs(Math.atan2(point.y - tip.y, point.x - tip.x) - back)
  );
  turns.forEach((turn) => near(turn, Math.PI / 6));
  assert.deepEqual(left.points[1], A);
});

test("the middle point and the text along the line", () => {
  const properties = segment({
    showMiddlePoint: true,
    text: { ...segment().text, content: "Breakout" },
  });
  const primitives = draw(properties);
  const middle = primitive(primitives, "middle");
  if (middle.kind !== "circle") {
    assert.fail("a circle");
  }
  assert.deepEqual(middle.center, { x: 150, y: 150 });
  const text = primitive(primitives, "text");
  if (text.kind !== "rotated_text") {
    assert.fail("text along the line");
  }
  // Centred, above the line (vertical alignment bottom) and turned to the line's angle.
  near(text.angle, -Math.PI / 4);
  const offset = LINE_TEXT_GAP / Math.SQRT2;
  nearPoint(text.at, { x: 150 - offset, y: 150 - offset });
  assert.equal(text.baseline, "bottom");
  assert.equal(text.align, "center");
  assert.equal(text.text, "Breakout");
});

test("text reads left to right whichever way the line was drawn, and upwards on a vertical line", () => {
  const text = { ...segment().text, content: "x", horzAlign: "left" as const };
  const forward = lineText("t", text, A, B);
  const backward = lineText("t", text, B, A);
  assert.ok(forward && backward);
  assert.deepEqual(forward, backward);
  near(forward.angle, -Math.PI / 4);
  const vertical = lineText(
    "t",
    { ...text, vertAlign: "middle" },
    { x: 50, y: 10 },
    { x: 50, y: 250 }
  );
  assert.ok(vertical);
  near(vertical.angle, -Math.PI / 2);
  // "Left" is the lower end of a vertical line.
  nearPoint(vertical.at, { x: 50, y: 250 });
  assert.equal(lineText("t", { ...text, content: "" }, A, B), null);
});

test("the trend angle draws a dashed reference, an arc and the screen angle", () => {
  const primitives = draw(segment(), "trendAngle");
  const reference = primitive(primitives, "angle:reference");
  const arc = primitive(primitives, "angle:arc");
  const label = primitive(primitives, "angle:label");
  if (
    reference.kind !== "segment" ||
    arc.kind !== "arc" ||
    label.kind !== "text"
  ) {
    assert.fail("reference, arc and label");
  }
  nearPoint(reference.to, { x: 100 + Math.SQRT2 * 100, y: 200 });
  assert.equal(reference.stroke.style, "dashed");
  near(arc.startAngle, -Math.PI / 4);
  assert.equal(arc.endAngle, 0);
  assert.equal(arc.radius, TREND_ANGLE_ARC_RADIUS);
  assert.equal(label.text, "45.00°");
});

test("stats rows are drawn as the stats box", () => {
  const primitives = draw(segment(), "trendLine", ["12.50 (12.50%)"]);
  assert.equal(primitive(primitives, "stats:box").kind, "polygon");
  const row = primitive(primitives, "stats:0");
  assert.equal(row.kind === "text" ? row.text : null, "12.50 (12.50%)");
});

// ---------------------------------------------------------------------------------------------
// Lines through one point
// ---------------------------------------------------------------------------------------------

test("horizontal line, ray, vertical line and crossline span the pane from the point", () => {
  const at = { x: 120, y: 80 };
  const lineOf = (
    tool: "horizontalLine" | "horizontalRay" | "verticalLine" | "crossLine"
  ) =>
    levelLinePrimitives(
      tool,
      DRAWING_DEFAULTS.levelLine(tool),
      at,
      BOX
    ).flatMap((item) =>
      item.kind === "segment" ? [[item.key, item.from, item.to]] : []
    );
  assert.deepEqual(lineOf("horizontalLine"), [
    ["line:horizontal", { x: 0, y: 80 }, { x: 400, y: 80 }],
  ]);
  assert.deepEqual(lineOf("horizontalRay"), [
    ["line:horizontal", { x: 120, y: 80 }, { x: 400, y: 80 }],
  ]);
  assert.deepEqual(lineOf("verticalLine"), [
    ["line:vertical", { x: 120, y: 300 }, { x: 120, y: 0 }],
  ]);
  assert.deepEqual(
    lineOf("crossLine").map(([key]) => key),
    ["line:horizontal", "line:vertical"]
  );
});

test("a line's text sits at its left, middle or right and above, on or below it", () => {
  const at = { x: 120, y: 80 };
  const base = DRAWING_DEFAULTS.levelLine("horizontalRay");
  const textOf = (
    horzAlign: "left" | "center" | "right",
    vertAlign: "top" | "middle" | "bottom"
  ) => {
    const found = levelLinePrimitives(
      "horizontalRay",
      {
        ...base,
        text: { ...base.text, content: "Level", horzAlign, vertAlign },
      },
      at,
      BOX
    ).find((item) => item.kind === "rotated_text");
    return found?.kind === "rotated_text" ? found.at : null;
  };
  assert.deepEqual(textOf("left", "middle"), { x: 120, y: 80 });
  assert.deepEqual(textOf("center", "bottom"), {
    x: 260,
    y: 80 - LINE_TEXT_GAP,
  });
  assert.deepEqual(textOf("right", "top"), { x: 400, y: 80 + LINE_TEXT_GAP });
  const vertical = levelLinePrimitives(
    "verticalLine",
    {
      ...DRAWING_DEFAULTS.levelLine("verticalLine"),
      text: { ...base.text, content: "Event" },
    },
    at,
    BOX
  ).find((item) => item.kind === "rotated_text");
  assert.ok(vertical?.kind === "rotated_text");
  near(vertical.angle, -Math.PI / 2);
});

test("price labels sit on the pane side of the price axis", () => {
  const color = segment().stroke.color;
  const right = priceAxisLabel("p", 50, "100.00", color, {
    fromZero: true,
    width: 60,
  });
  const left = priceAxisLabel("p", 50, "100.00", color, {
    fromZero: false,
    width: 60,
  });
  if (right.kind !== "text" || left.kind !== "text") {
    assert.fail("text labels");
  }
  assert.deepEqual([right.at, right.align], [{ x: 0, y: 50 }, "left"]);
  assert.deepEqual([left.at, left.align], [{ x: 60, y: 50 }, "right"]);
  assert.deepEqual(right.background, { visible: true, color });
});

test("a time label stays whole on the time axis: centred on its point, else at the axis end it would leave; a point out of view has none", () => {
  // A 130 px label on a 715 px axis, as a point's date and time label on the trade page.
  const width = 130;
  const axis = 715;
  assert.deepEqual(timeAxisLabelPlace(300, width, axis), {
    x: 300,
    align: "center",
  });
  // The bug case: the point 21 px from the axis' left end; centred, 44 px of it were cut.
  assert.deepEqual(timeAxisLabelPlace(21, width, axis), {
    x: 0,
    align: "left",
  });
  assert.deepEqual(timeAxisLabelPlace(700, width, axis), {
    x: axis,
    align: "right",
  });
  // Exactly at either end's limit it is still centred.
  assert.equal(timeAxisLabelPlace(65, width, axis)?.align, "center");
  assert.equal(timeAxisLabelPlace(axis - 65, width, axis)?.align, "center");
  // A label wider than the axis starts at its left end.
  assert.deepEqual(timeAxisLabelPlace(50, 800, axis), { x: 0, align: "left" });
  // A point on either end of the axis is in view: its label starts or ends there.
  assert.deepEqual(timeAxisLabelPlace(0, width, axis), { x: 0, align: "left" });
  assert.deepEqual(timeAxisLabelPlace(axis, width, axis), {
    x: axis,
    align: "right",
  });
  // Every point in view keeps its whole label inside the axis; a point out of view has none.
  for (let x = -100; x <= axis + 100; x += 5) {
    const place = timeAxisLabelPlace(x, width, axis);
    if (x < 0 || x > axis) {
      assert.equal(place, null, `x ${x}`);
      continue;
    }
    if (place === null) {
      assert.fail(`x ${x} has a label`);
    }
    const start =
      place.align === "left"
        ? place.x
        : place.align === "right"
          ? place.x - width
          : place.x - width / 2;
    assert.ok(start >= 0 && start + width <= axis, `x ${x}`);
  }
  assert.equal(timeAxisLabelPlace(-1, width, axis), null);
  assert.equal(timeAxisLabelPlace(axis + 1, width, axis), null);
});

// ---------------------------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------------------------

test("every LINES drawing survives the stored document with its own properties", () => {
  const tools = [
    "trendLine",
    "ray",
    "infoLine",
    "extendedLine",
    "trendAngle",
    "horizontalLine",
    "horizontalRay",
    "verticalLine",
    "crossLine",
  ] as const;
  const drawings = tools.map((tool, index): Drawing => {
    const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
    const count = rule.kind === "fixed" ? rule.count : rule.min;
    const created = newDrawing(
      newDrawingBase({ id: `line_${index}`, zIndex: index, updatedAt: 1 }),
      tool,
      [
        { timestamp: T0, value: 100 },
        { timestamp: T0 + HOUR, value: 105 },
      ].slice(0, count)
    );
    assert.ok(created, `a ${tool} is created`);
    return created;
  });
  const edited = drawings.map((drawing) => {
    const changed =
      drawing.tool === "trendLine"
        ? drawingWithProperties(drawing, {
            ...segment(),
            extendLeft: true,
            rightEnd: "arrow",
            stats: { ...NO_STATS, ticksChange: true, angle: true },
            statsPosition: "left",
            text: { ...segment().text, content: "Two\nlines" },
          })
        : drawing;
    assert.ok(changed);
    return changed;
  });
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(edited)),
    edited
  );
  const trend = decodeDrawingsDocument(encodeDrawingsDocument(edited))[0];
  assert.ok(trend?.tool === "trendLine");
  assert.equal(trend.properties.rightEnd, "arrow");
  assert.equal(trend.properties.text.content, "Two\nlines");
});
