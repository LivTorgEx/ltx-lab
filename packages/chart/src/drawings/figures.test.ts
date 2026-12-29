import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor, themeColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  drawingFigure,
  drawingFigures,
  drawingOverlayStyle,
  handleFigures,
  IMAGE_FIGURE_TYPE,
  newDrawingOverlayStyle,
  selectionPointFigures,
  type DrawingPrimitive,
} from "./figures";
import { newDrawing, newDrawingBase } from "./serialize";
import type { DrawingStroke } from "./types";

const THEME = DEFAULT_CHART_THEME;
/** A theme whose primary colour cannot be made translucent. */
const OKLCH_THEME = { ...DEFAULT_CHART_THEME, primary: "oklch(0.7 0.1 180)" };

const RED: DrawingStroke = {
  color: paletteColor("#ff0000"),
  width: 2,
  style: "dashed",
};

test("a segment is a line figure in the stroke's colour, width and dashes", () => {
  const figure = drawingFigure(
    {
      kind: "segment",
      key: "line",
      from: { x: 0, y: 0 },
      to: { x: 10, y: 5 },
      stroke: RED,
      events: true,
    },
    THEME
  );
  assert.deepEqual(figure, {
    key: "line",
    type: "line",
    attrs: {
      coordinates: [
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ],
    },
    styles: { style: "dashed", size: 2, color: "#ff0000", dashedValue: [4, 4] },
    ignoreEvent: false,
  });
});

test("a polygon is filled and outlined as its fill and border ask", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ];
  const both = drawingFigure(
    {
      kind: "polygon",
      key: "area",
      points,
      fill: { visible: true, color: paletteColor("#00ff00", 0.5) },
      border: RED,
      events: false,
    },
    THEME
  );
  assert.equal(both?.type, "polygon");
  assert.deepEqual(both?.styles, {
    style: "stroke_fill",
    color: "rgba(0, 255, 0, 0.5)",
    borderColor: "#ff0000",
    borderSize: 2,
    borderStyle: "dashed",
    borderDashedValue: [4, 4],
  });
  assert.equal(both?.ignoreEvent, true);

  const fillOnly = drawingFigure(
    {
      kind: "polygon",
      key: "area",
      points,
      fill: { visible: true, color: paletteColor("#00ff00") },
      border: null,
      events: true,
    },
    THEME
  );
  assert.deepEqual(fillOnly?.styles, { style: "fill", color: "#00ff00" });
});

test("primitives that cannot be drawn give no figure", () => {
  const translucentPrimary: DrawingStroke = {
    color: themeColor("primary", 0.5),
    width: 1,
    style: "solid",
  };
  const primitives: DrawingPrimitive[] = [
    // A translucent theme colour the theme cannot make translucent.
    {
      kind: "segment",
      key: "a",
      from: { x: 0, y: 0 },
      to: { x: 1, y: 1 },
      stroke: translucentPrimary,
      events: true,
    },
    {
      kind: "polyline",
      key: "b",
      points: [{ x: 0, y: 0 }],
      stroke: RED,
      events: true,
    },
    {
      kind: "polygon",
      key: "c",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      fill: { visible: true, color: paletteColor("#00ff00") },
      border: null,
      events: true,
    },
    {
      kind: "circle",
      key: "d",
      center: { x: 0, y: 0 },
      radius: 0,
      fill: null,
      border: RED,
      events: true,
    },
    {
      kind: "polygon",
      key: "e",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
      ],
      fill: { visible: false, color: paletteColor("#00ff00") },
      border: null,
      events: true,
    },
    {
      kind: "text",
      key: "f",
      at: { x: 0, y: 0 },
      text: "",
      style: {
        color: paletteColor("#ffffff"),
        size: 12,
        bold: false,
        italic: false,
      },
      align: "left",
      baseline: "top",
      background: null,
      border: null,
      padding: 0,
      events: true,
    },
    {
      kind: "image",
      key: "g",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      source: "",
      opacity: 1,
      events: true,
    },
    // This one is drawn.
    {
      kind: "arc",
      key: "h",
      center: { x: 5, y: 5 },
      radius: 4,
      startAngle: 0,
      endAngle: Math.PI,
      stroke: RED,
      events: true,
    },
  ];
  assert.deepEqual(
    drawingFigures(primitives, OKLCH_THEME).map(({ key }) => key),
    ["h"]
  );
});

test("texts, circles and images carry their attributes", () => {
  const text = drawingFigure(
    {
      kind: "text",
      key: "label",
      at: { x: 4, y: 8 },
      text: "Entry",
      style: {
        color: paletteColor("#ffffff"),
        size: 13,
        bold: true,
        italic: false,
      },
      align: "right",
      baseline: "middle",
      background: { visible: true, color: paletteColor("#000000") },
      border: null,
      padding: 2,
      events: false,
    },
    THEME
  );
  assert.deepEqual(text?.attrs, {
    x: 4,
    y: 8,
    text: "Entry",
    align: "right",
    baseline: "middle",
  });
  assert.deepEqual(text?.styles, {
    color: "#ffffff",
    size: 13,
    family: THEME.fontFamily,
    weight: "bold",
    style: "fill",
    backgroundColor: "#000000",
    paddingLeft: 2,
    paddingRight: 2,
    paddingTop: 2,
    paddingBottom: 2,
  });
  assert.equal(text?.ignoreEvent, true);

  const circle = drawingFigure(
    {
      kind: "circle",
      key: "ring",
      center: { x: 1, y: 2 },
      radius: 3,
      fill: null,
      border: RED,
      events: true,
    },
    THEME
  );
  assert.deepEqual(circle?.attrs, { x: 1, y: 2, r: 3 });
  assert.deepEqual(circle?.styles, {
    style: "stroke",
    borderColor: "#ff0000",
    borderSize: 2,
    borderStyle: "dashed",
    borderDashedValue: [4, 4],
  });

  const image = drawingFigure(
    {
      kind: "image",
      key: "picture",
      x: 1,
      y: 2,
      width: 30,
      height: 20,
      source: "data:image/png;base64,AA==",
      opacity: 0.5,
      events: true,
    },
    THEME
  );
  assert.equal(image?.type, IMAGE_FIGURE_TYPE);
  assert.deepEqual(image?.attrs, {
    x: 1,
    y: 2,
    width: 30,
    height: 20,
    source: "data:image/png;base64,AA==",
    opacity: 0.5,
  });
});

test("derived handles are pressable halos with a dot; selection marks ignore the pointer", () => {
  const handles = handleFigures(
    [{ name: "width", at: { x: 10, y: 20 } }],
    THEME
  );
  assert.deepEqual(
    handles.map(({ key, ignoreEvent, attrs }) => ({ key, ignoreEvent, attrs })),
    [
      {
        key: "handle:width",
        ignoreEvent: undefined,
        attrs: { x: 10, y: 20, r: 8 },
      },
      {
        key: "handle:width:dot",
        ignoreEvent: true,
        attrs: { x: 10, y: 20, r: 5 },
      },
    ]
  );
  const marks = selectionPointFigures(
    [
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ],
    THEME
  );
  assert.deepEqual(
    marks.map(({ key, ignoreEvent }) => ({ key, ignoreEvent })),
    [
      { key: "selection:0", ignoreEvent: true },
      { key: "selection:1", ignoreEvent: true },
    ]
  );
});

test("overlay styles follow the drawing's properties, and a new drawing's tool defaults", () => {
  const ray = newDrawing(
    newDrawingBase({ id: "r", zIndex: 0, updatedAt: 0 }),
    "ray",
    [
      { timestamp: 0, value: 1 },
      { timestamp: 1, value: 2 },
    ]
  );
  assert.ok(ray && ray.tool === "ray");
  const styled = drawingOverlayStyle(
    { ...ray, properties: { ...ray.properties, stroke: RED } },
    THEME
  );
  assert.deepEqual(styled.line, {
    style: "dashed",
    size: 2,
    color: "#ff0000",
    dashedValue: [4, 4],
  });
  assert.equal(styled.text?.family, THEME.fontFamily);

  // A new trend line is drawn in its default stroke: the theme's primary colour.
  assert.equal(
    newDrawingOverlayStyle("trendLine", THEME).line?.color,
    THEME.primary
  );
  // A template that draws its own figures gets the point and line base only.
  const brush = newDrawingOverlayStyle("brush", THEME);
  assert.equal(brush.line?.color, THEME.primary);
  assert.ok(brush.point !== undefined);
});
