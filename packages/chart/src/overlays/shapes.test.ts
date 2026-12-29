import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import {
  DRAWING_TOOL_DEFINITIONS,
  RECTANGLE_OVERLAY_NAME,
} from "../drawings/drawingTools";
import type { ArrowSectionTool } from "../drawings/geometry/arrows";
import type { ShapeSectionTool } from "../drawings/geometry/shapes";
import {
  decodeDrawingsDocument,
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import { ARROW_FIELD_TABLES } from "../drawings/settings/arrowsFields";
import { BRUSH_FIELD_TABLES } from "../drawings/settings/brushesFields";
import { SHAPE_FIELD_TABLES } from "../drawings/settings/shapesFields";
import type {
  BrushTool,
  ChartDrawingPoint,
  Drawing,
  DrawingTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import type {
  DrawingFigureChart,
  DrawingFigureOverlay,
  DrawingFigureParams,
} from "./lines";
import {
  pathFigures,
  SHAPE_OVERLAY_NAMES,
  shapeFigures,
  shapeTotalStep,
} from "./shapes";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };
const FINISHED = -1;

const SHAPE_SECTION: readonly ShapeSectionTool[] = [
  "rectangle",
  "rotatedRectangle",
  "path",
  "circle",
  "ellipse",
  "polyline",
  "triangle",
  "arc",
  "curve",
  "doubleCurve",
];

const BRUSH_TOOLS: readonly BrushTool[] = ["brush", "highlighter"];

const ARROW_SECTION: readonly ArrowSectionTool[] = [
  "arrowMarker",
  "arrow",
  "arrowMarkUp",
  "arrowMarkDown",
];

function fakeChart(): DrawingFigureChart {
  return {
    getDom: () => null,
    getSymbol: () => ({
      ticker: "EXCHANGE#BASE-QUOTE#SWAP",
      pricePrecision: 2,
      volumePrecision: 0,
    }),
    getThousandsSeparator: () => ({
      sign: ",",
      format: (value) => String(value),
    }),
    getDecimalFold: () => ({ threshold: 3, format: (value) => String(value) }),
    getFormatter: () => ({
      formatDate: ({ timestamp }) => String(timestamp),
      formatBigNumber: (value) => String(value),
      formatExtendText: () => "",
    }),
    getTimezone: () => "UTC",
    getPeriod: () => ({ type: "minute", span: 1 }),
    getDataList: () => [],
  };
}

function figureParams(
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[]
): DrawingFigureParams {
  return {
    chart: fakeChart(),
    overlay,
    coordinates,
    bounding: BOX,
    xAxis: null,
    yAxis: null,
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
  };
}

const POINTS: ChartDrawingPoint[] = [
  { timestamp: T0 + MINUTE, value: 3 },
  { timestamp: T0 + 4 * MINUTE, value: 4 },
  { timestamp: T0 + 2 * MINUTE, value: 1 },
  { timestamp: T0 + 3 * MINUTE, value: 2 },
];

const PIXELS: Coordinate[] = [
  { x: 100, y: 200 },
  { x: 300, y: 100 },
  { x: 200, y: 250 },
  { x: 250, y: 150 },
];

function pointCount(tool: DrawingTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count : 3;
}

function drawingOf(
  tool: DrawingTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    POINTS.slice(0, pointCount(tool))
  );
  assert.ok(created, `a ${tool} is created`);
  if (properties === null) {
    return created;
  }
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "the properties decode");
  return edited;
}

function savedOverlay(
  drawing: Drawing,
  selected = false
): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function keysOf(figures: readonly OverlayFigure[]): (string | undefined)[] {
  return figures.map(({ key }) => key);
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

test("every SHAPES template is registered under the name the tool table gives", () => {
  const overlays = getSupportedOverlays();
  SHAPE_SECTION.forEach((tool) => {
    assert.equal(
      SHAPE_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(SHAPE_OVERLAY_NAMES[tool]), tool);
  });
  // The rectangle keeps its stored template name.
  assert.equal(SHAPE_OVERLAY_NAMES.rectangle, RECTANGLE_OVERLAY_NAME);
});

test("a shape finishes after its clicks; a path and a polyline only on the double-click", () => {
  assert.equal(shapeTotalStep("rectangle"), 3);
  assert.equal(shapeTotalStep("doubleCurve"), 5);
  // An open tool takes any number of clicks.
  assert.ok(shapeTotalStep("path") > 10_000);
  assert.ok(shapeTotalStep("polyline") > 10_000);
});

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

test("a rectangle being drawn has the defaults; selected it shows its four edge handles", () => {
  const drawing = figureParams(
    { points: POINTS.slice(0, 2), currentStep: 2, extendData: undefined },
    PIXELS.slice(0, 2)
  );
  assert.deepEqual(keysOf(shapeFigures("rectangle", drawing)), [
    "fill",
    "border",
  ]);
  const selected = shapeFigures(
    "rectangle",
    figureParams(savedOverlay(drawingOf("rectangle"), true), PIXELS.slice(0, 2))
  );
  assert.deepEqual(keysOf(selected).slice(2), [
    "handle:left",
    "handle:left:dot",
    "handle:right",
    "handle:right:dot",
    "handle:top",
    "handle:top:dot",
    "handle:bottom",
    "handle:bottom:dot",
    "selection:0",
    "selection:1",
  ]);
  const top = selected.find(({ key }) => key === "handle:top");
  assert.deepEqual(top?.attrs, { x: 200, y: 100, r: 8 });
  // Not selected: no handles.
  assert.deepEqual(
    keysOf(
      shapeFigures(
        "rectangle",
        figureParams(savedOverlay(drawingOf("rectangle")), PIXELS.slice(0, 2))
      )
    ),
    ["fill", "border"]
  );
});

test("a version 1 rectangle keeps today's look: primary border of width 1, fill at 0.25", () => {
  const [legacy] = decodeDrawingsDocument(
    JSON.stringify({
      schemaVersion: 1,
      drawings: [
        {
          id: "rect_1",
          tool: "rectangle",
          locked: false,
          updatedAt: 1,
          points: POINTS.slice(0, 2),
        },
      ],
    })
  );
  assert.ok(legacy);
  const figures = shapeFigures(
    "rectangle",
    figureParams(savedOverlay(legacy), PIXELS.slice(0, 2))
  );
  const border = figures.find(({ key }) => key === "border");
  assert.equal(border?.type, "line");
  assert.equal(JSON.stringify(border?.styles).includes('"size":1'), true);
  const fill = figures.find(({ key }) => key === "fill");
  assert.equal(fill?.type, "polygon");
});

test("a saved rectangle draws its stored fill and text", () => {
  const defaults = DRAWING_DEFAULTS.shape("rectangle");
  const drawing = drawingOf("rectangle", {
    ...defaults,
    fill: { ...defaults.fill, visible: false },
    text: { ...defaults.text, content: "Range" },
  });
  const figures = shapeFigures(
    "rectangle",
    figureParams(savedOverlay(drawing), PIXELS.slice(0, 2))
  );
  assert.deepEqual(keysOf(figures), ["border", "text"]);
  assert.equal(figures[1]?.ignoreEvent, true);
});

test("a selected rotated rectangle shows a width handle on each long side", () => {
  const selected = shapeFigures(
    "rotatedRectangle",
    figureParams(
      savedOverlay(drawingOf("rotatedRectangle"), true),
      PIXELS.slice(0, 3)
    )
  );
  const handles = selected.filter(({ key }) => key === "handle:width");
  assert.equal(handles.length, 2);
  // A drawn circle has no derived handles, only its point marks.
  const circle = shapeFigures(
    "circle",
    figureParams(savedOverlay(drawingOf("circle"), true), PIXELS.slice(0, 2))
  );
  assert.deepEqual(keysOf(circle), [
    "fill",
    "border",
    "selection:0",
    "selection:1",
  ]);
});

test("a polyline draws its closed polygon; a path its line and arrow end", () => {
  const polyline = pathFigures(
    "polyline",
    figureParams(savedOverlay(drawingOf("polyline")), PIXELS.slice(0, 3))
  );
  assert.deepEqual(keysOf(polyline), ["fill", "border"]);
  const path = pathFigures(
    "path",
    figureParams(savedOverlay(drawingOf("path")), PIXELS.slice(0, 3))
  );
  assert.deepEqual(keysOf(path), ["path", "end:right"]);
});

// ---------------------------------------------------------------------------------------------
// Settings fields
// ---------------------------------------------------------------------------------------------

/**
 * Every field and toolbar control of `table` reads a value of the tool's drawing, and the
 * toggles, choices and numbers it writes are kept by the decoder.
 */
function checkFieldTable(drawing: Drawing, table: DrawingFieldTable): void {
  const values = drawingFieldValues(drawing);
  [...table.inputs, ...table.style, ...table.text].forEach((field) => {
    const value = fieldValue(values, field.path);
    const where = `${drawing.tool}: ${field.path.join(".")}`;
    assert.notEqual(value, undefined, where);
    let next: JsonValue | null = null;
    switch (field.kind) {
      case "toggle":
        next = value !== true;
        break;
      case "number":
        next = (fieldNumber(values, field.path) ?? 0) + 1;
        break;
      case "choice":
        next =
          field.options.find((option) => option.value !== value)?.value ?? null;
        break;
      case "multiline_text":
        next = "Edited";
        break;
      default:
        break;
    }
    if (next !== null) {
      const edited = drawingWithValue(drawing, field.path, next);
      assert.ok(edited, `${where} decodes`);
      assert.deepEqual(
        fieldValue(drawingFieldValues(edited), field.path),
        next,
        `${where} is kept`
      );
    }
  });
  table.toolbar.forEach((item) => {
    switch (item.kind) {
      case "line_color":
      case "text_color":
        assert.ok(fieldColor(values, item.path), `${drawing.tool}: colour`);
        break;
      case "line_width":
      case "font_size":
        assert.ok(fieldNumber(values, item.path), `${drawing.tool}: number`);
        break;
      case "line_style":
        assert.ok(fieldLineStyle(values, item.path), `${drawing.tool}: style`);
        break;
      case "fill":
      case "color":
        assert.notEqual(fieldValue(values, item.path), undefined);
        break;
      case "template":
      case "field":
        break;
    }
  });
}

test("the Geometric shapes settings fields edit the tools' properties", () => {
  SHAPE_SECTION.forEach((tool) =>
    checkFieldTable(drawingOf(tool), SHAPE_FIELD_TABLES[tool])
  );
  BRUSH_TOOLS.forEach((tool) =>
    checkFieldTable(drawingOf(tool), BRUSH_FIELD_TABLES[tool])
  );
  ARROW_SECTION.forEach((tool) =>
    checkFieldTable(drawingOf(tool), ARROW_FIELD_TABLES[tool])
  );
});

test("a path's Left end field set to Arrow draws an arrow at its start too", () => {
  const arrowAtStart = drawingWithValue(
    drawingOf("path"),
    ["leftEnd"],
    "arrow"
  );
  assert.ok(arrowAtStart);
  const figures = pathFigures(
    "path",
    figureParams(savedOverlay(arrowAtStart), PIXELS.slice(0, 3))
  );
  assert.deepEqual(keysOf(figures), ["path", "end:left", "end:right"]);
});

test("a rectangle's Extend right field makes the drawn box reach the pane's edge", () => {
  const drawing = drawingWithValue(
    drawingOf("rectangle"),
    ["extendRight"],
    true
  );
  assert.ok(drawing);
  const figures = shapeFigures(
    "rectangle",
    figureParams(savedOverlay(drawing), PIXELS.slice(0, 2))
  );
  const top = figures.find(({ key }) => key === "border:top");
  assert.ok(JSON.stringify(top?.attrs).includes(`"x":${BOX.width}`));
  assert.equal(
    figures.some(({ key }) => key === "border:right"),
    false
  );
});
