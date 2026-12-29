import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAWING_DEFAULTS } from "./drawingDefaults";
import {
  drawingAfterHandleDrag,
  drawingHandles,
  handleFigureKey,
  handleNameOf,
  handlePosition,
  pointIndexOfFigureKey,
  pointsAfterHandleDrag,
} from "./handles";
import { newDrawing, newDrawingBase } from "./serialize";

test("figure keys name the handle or the point pressed", () => {
  assert.equal(handleFigureKey("width"), "handle:width");
  assert.equal(handleNameOf("handle:right"), "right");
  assert.equal(handleNameOf("handle:middle"), null);
  assert.equal(handleNameOf("line_0"), null);
  assert.equal(handleNameOf(undefined), null);
  assert.equal(pointIndexOfFigureKey("overlay_figure_point_2"), 2);
  assert.equal(pointIndexOfFigureKey("overlay_figure_point_x"), null);
  assert.equal(pointIndexOfFigureKey("handle:right"), null);
});

test("only tools with derived handles have them", () => {
  assert.deepEqual(drawingHandles("rectangle"), [
    "left",
    "right",
    "top",
    "bottom",
  ]);
  assert.deepEqual(drawingHandles("parallelChannel"), ["width"]);
  assert.deepEqual(drawingHandles("longPosition"), ["profit", "stop", "end"]);
  assert.deepEqual(drawingHandles("emoji"), ["size", "rotation"]);
  assert.deepEqual(drawingHandles("icon"), ["size", "rotation"]);
  assert.deepEqual(drawingHandles("trendLine"), []);
  assert.equal(
    handlePosition("trendLine", "left", [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ]),
    null
  );
});

test("rectangle edge handles sit in the edge middles and move one edge", () => {
  // Corners given right-bottom first: the handles still find their edges.
  const box = [
    { x: 100, y: 80 },
    { x: 20, y: 40 },
  ];
  assert.deepEqual(handlePosition("rectangle", "left", box), { x: 20, y: 60 });
  assert.deepEqual(handlePosition("rectangle", "right", box), {
    x: 100,
    y: 60,
  });
  assert.deepEqual(handlePosition("rectangle", "top", box), { x: 60, y: 40 });
  assert.deepEqual(handlePosition("rectangle", "bottom", box), {
    x: 60,
    y: 80,
  });

  assert.deepEqual(
    pointsAfterHandleDrag("rectangle", "left", box, { x: 0, y: 999 }),
    [
      { x: 100, y: 80 },
      { x: 0, y: 40 },
    ]
  );
  assert.deepEqual(
    pointsAfterHandleDrag("rectangle", "bottom", box, { x: 999, y: 90 }),
    [
      { x: 100, y: 90 },
      { x: 20, y: 40 },
    ]
  );
});

test("a regression trend's end handles move that end's point along the bars, never its price", () => {
  assert.deepEqual(drawingHandles("regressionTrend"), ["left", "right"]);
  // Second point first (the later one): the handles still find their ends.
  const points = [
    { x: 300, y: 40 },
    { x: 100, y: 10 },
  ];
  // The bars place the handles on the base line (`regressionTrendHandles`).
  assert.equal(handlePosition("regressionTrend", "left", points), null);
  assert.equal(handlePosition("regressionTrend", "right", points), null);
  assert.deepEqual(
    pointsAfterHandleDrag("regressionTrend", "left", points, { x: 60, y: 999 }),
    [
      { x: 300, y: 40 },
      { x: 60, y: 10 },
    ]
  );
  // Past the other end: the dragged point keeps following the pointer.
  assert.deepEqual(
    pointsAfterHandleDrag("regressionTrend", "right", points, { x: 50, y: 0 }),
    [
      { x: 50, y: 40 },
      { x: 100, y: 10 },
    ]
  );
});

test("a parallel channel's width handle moves the parallel line, keeping its slope", () => {
  const channel = [
    { x: 0, y: 100 },
    { x: 100, y: 50 },
    { x: 40, y: 120 },
  ];
  // The parallel line is 40 px below the base line (base at x 40 is y 80).
  assert.deepEqual(handlePosition("parallelChannel", "width", channel), {
    x: 50,
    y: 115,
  });
  // Dragged to 10 px above the base line at x 60 (base y 70).
  assert.deepEqual(
    pointsAfterHandleDrag("parallelChannel", "width", channel, {
      x: 60,
      y: 60,
    }),
    [
      { x: 0, y: 100 },
      { x: 100, y: 50 },
      { x: 40, y: 70 },
    ]
  );
});

test("a rotated rectangle's width handle moves the opposite side along the normal", () => {
  const rotated = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 30, y: 20 },
  ];
  assert.deepEqual(handlePosition("rotatedRectangle", "width", rotated), {
    x: 50,
    y: 20,
  });
  assert.deepEqual(
    pointsAfterHandleDrag("rotatedRectangle", "width", rotated, {
      x: 70,
      y: 50,
    }),
    [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 30, y: 50 },
    ]
  );
});

test("position handles move the profit, stop and end edges", () => {
  // Entry, profit level at the end time, stop level at the end time.
  const position = [
    { x: 10, y: 100 },
    { x: 90, y: 60 },
    { x: 90, y: 130 },
  ];
  assert.deepEqual(handlePosition("longPosition", "profit", position), {
    x: 10,
    y: 60,
  });
  assert.deepEqual(handlePosition("longPosition", "stop", position), {
    x: 10,
    y: 130,
  });
  assert.deepEqual(handlePosition("longPosition", "end", position), {
    x: 90,
    y: 100,
  });

  assert.deepEqual(
    pointsAfterHandleDrag("longPosition", "profit", position, {
      x: 500,
      y: 40,
    }),
    [
      { x: 10, y: 100 },
      { x: 90, y: 40 },
      { x: 90, y: 130 },
    ]
  );
  assert.deepEqual(
    pointsAfterHandleDrag("shortPosition", "stop", position, {
      x: 500,
      y: 150,
    }),
    [
      { x: 10, y: 100 },
      { x: 90, y: 60 },
      { x: 90, y: 150 },
    ]
  );
  assert.deepEqual(
    pointsAfterHandleDrag("longPosition", "end", position, { x: 140, y: 0 }),
    [
      { x: 10, y: 100 },
      { x: 140, y: 60 },
      { x: 140, y: 130 },
    ]
  );
});

test("an emoji's and an icon's handles change their size and angle, never their point", () => {
  const center = { x: 100, y: 80 };
  const emoji = newDrawing(
    newDrawingBase({ id: "e", zIndex: 0, updatedAt: 1 }),
    "emoji",
    [{ timestamp: 60_000, value: 10 }]
  );
  assert.ok(emoji !== null && emoji.tool === "emoji");
  const sized = drawingAfterHandleDrag(emoji, "size", [center], {
    x: 130,
    y: 100,
  });
  assert.ok(sized !== null && sized.tool === "emoji");
  assert.equal(sized.properties.size, 50);
  assert.deepEqual(sized.points, emoji.points);
  assert.equal(sized.id, emoji.id);
  const turned = drawingAfterHandleDrag(emoji, "rotation", [center], {
    x: 130,
    y: 80,
  });
  assert.ok(turned !== null && turned.tool === "emoji");
  assert.equal(turned.properties.angle, 90);
  assert.equal(turned.properties.size, DRAWING_DEFAULTS.glyph("emoji").size);
  // They move no points; the point handles of other tools change no properties.
  assert.equal(
    pointsAfterHandleDrag("emoji", "size", [center], { x: 130, y: 100 }),
    null
  );
  assert.equal(handlePosition("emoji", "size", [center]), null);
  const line = newDrawing(
    newDrawingBase({ id: "r", zIndex: 0, updatedAt: 1 }),
    "rectangle",
    [
      { timestamp: 60_000, value: 10 },
      { timestamp: 120_000, value: 20 },
    ]
  );
  assert.ok(line !== null);
  assert.equal(
    drawingAfterHandleDrag(line, "right", [center, center], center),
    null
  );
  assert.equal(drawingAfterHandleDrag(line, "size", [center], center), null);
});
